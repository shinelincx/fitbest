package com.ifitbest.server.module.auth;

import static com.ifitbest.server.module.auth.NativeTokenVerifier.error;

import java.time.Duration;
import java.util.Map;
import java.util.UUID;

import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import com.ifitbest.server.infra.persistence.IdentityType;
import com.ifitbest.server.infra.persistence.UserIdentityRepo;
import com.ifitbest.server.infra.persistence.UserRepo;
import com.ifitbest.server.infra.persistence.WriteLocks;
import lombok.RequiredArgsConstructor;

@Service
@RequiredArgsConstructor
class NativeLoginService {
    private static final Duration TTL = Duration.ofMinutes(5);
    private final NativeTokenVerifier verifier;
    private final StringRedisTemplate redis;
    private final TransactionTemplate transactions;
    private final JdbcTemplate jdbc;
    private final WriteLocks locks;
    private final UserIdentityRepo identities;
    private final UserRepo users;
    private final AuthService auth;

    record Challenge(UUID challengeId, String nonce, long expiresIn) {}
    record Result(int status, Map<String, Object> body) {}

    Challenge challenge(IdentityType provider, String ip, UUID deletionOwner) {
        verifier.requireEnabled(provider);
        String bucket = "native:rate:" + provider + ":" + ip + ":" + System.currentTimeMillis() / 60000;
        Long count = redis.opsForValue().increment(bucket);
        if (Long.valueOf(1).equals(count)) redis.expire(bucket, Duration.ofMinutes(2));
        if (count == null || count > 30) throw error(provider, 429, "RATE_LIMITED");
        var challenge = new Challenge(UUID.randomUUID(), UUID.randomUUID().toString(), TTL.toSeconds());
        redis.opsForValue().set(key(provider, challenge.challengeId(), deletionOwner), challenge.nonce(), TTL);
        return challenge;
    }

    private String key(IdentityType provider, UUID challenge, UUID deletionOwner) {
        String purpose = deletionOwner == null ? "login" : "delete:" + deletionOwner;
        return "native:challenge:" + purpose + ":" + provider + ":" + challenge;
    }

    NativeTokenVerifier.Subject verify(IdentityType provider, UUID challenge, String raw, UUID deletionOwner) {
        String key = key(provider, challenge, deletionOwner);
        String nonce = redis.opsForValue().get(key);
        if (nonce == null) throw error(provider, 401, "CHALLENGE_INVALID");
        var subject = verifier.verify(provider, raw, nonce);
        if (!nonce.equals(redis.opsForValue().getAndDelete(key))) throw error(provider, 401, "CHALLENGE_INVALID");
        return subject;
    }

    Result login(IdentityType provider, UUID challenge, String raw, String device, String ip) {
        var subject = verify(provider, challenge, raw, null);
        return transactions.execute(status -> resolve(provider, subject, device, ip));
    }

    private Result resolve(IdentityType provider, NativeTokenVerifier.Subject subject, String device, String ip) {
        String id = subject.id();
        locks.acquire("native:" + provider, id);
        var linked = identities.findByTypeAndIdentifier(provider, id);
        UUID owner;
        if (linked.isPresent()) {
            owner = linked.get().getUserId();
            requireActive(provider, owner);
        } else {
            var pending = jdbc.queryForList("select owner_id from pending_native_links where provider=? and subject=?",
                UUID.class, provider.name(), id);
            if (pending.isEmpty() && subject.email() != null && !subject.email().isBlank()) {
                pending = jdbc.queryForList("""
                    select distinct user_id from user_identities where type='email' and lower(identifier)=lower(?)
                    """, UUID.class, subject.email().trim());
                if (pending.size() > 1) throw error(provider, 409, "ACCOUNT_CONFLICT");
                if (!pending.isEmpty()) jdbc.update("insert into pending_native_links(provider,subject,owner_id) values (?,?,?)",
                    provider.name(), id, pending.get(0));
            }
            if (!pending.isEmpty()) {
                UUID ticket = UUID.randomUUID();
                redis.opsForValue().set(ticketKey(provider, pending.get(0), ticket), id, TTL);
                return new Result(409, Map.of("code", 409, "message", error(provider, 409, "ACCOUNT_CONFLICT").getMessage(),
                    "bindTicket", ticket, "expiresIn", TTL.toSeconds()));
            }
            owner = auth.createNativeUser(provider, id);
        }
        return new Result(200, auth.finishLogin(owner, device, ip));
    }

    private String ticketKey(IdentityType provider, UUID owner, UUID ticket) {
        return "native:bind:" + provider + ":" + owner + ":" + ticket;
    }

    private void requireActive(IdentityType provider, UUID owner) {
        users.findForUpdate(owner).filter(user -> "active".equals(user.getStatus()))
            .orElseThrow(() -> error(provider, 401, "ACCOUNT_INACTIVE"));
    }

    Map<String, Object> bind(IdentityType provider, UUID owner, UUID ticket) {
        String id = redis.opsForValue().getAndDelete(ticketKey(provider, owner, ticket));
        if (id == null) throw error(provider, 401, "TICKET_INVALID");
        return transactions.execute(status -> {
            locks.acquire("native:" + provider, id);
            requireActive(provider, owner);
            if (identities.findByTypeAndIdentifier(provider, id).isPresent()
                || identities.findByUserIdOrderByCreatedAtAsc(owner).stream().anyMatch(i -> i.getType() == provider)
                || jdbc.update("delete from pending_native_links where provider=? and subject=? and owner_id=?",
                    provider.name(), id, owner) != 1) throw error(provider, 409, "ACCOUNT_CONFLICT");
            auth.attachNativeIdentity(owner, provider, id);
            return auth.me(owner);
        });
    }
}
