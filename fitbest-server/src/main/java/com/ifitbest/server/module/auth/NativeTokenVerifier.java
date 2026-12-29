package com.ifitbest.server.module.auth;

import java.io.IOException;
import java.security.GeneralSecurityException;
import java.time.Instant;
import java.util.List;
import java.util.Set;

import com.google.api.client.googleapis.auth.oauth2.GoogleIdToken;
import com.google.api.client.googleapis.auth.oauth2.GoogleIdTokenVerifier;
import com.google.api.client.http.javanet.NetHttpTransport;
import com.google.api.client.json.gson.GsonFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.oauth2.jwt.BadJwtException;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.stereotype.Component;

import com.ifitbest.server.common.error.BizException;
import com.ifitbest.server.infra.persistence.IdentityType;

@Component
class NativeTokenVerifier {
    private static final Set<String> APPLE_APPS = Set.of("com.fitbest.www", "com.testnow.www");
    private final JwtDecoder apple;
    private final GoogleIdTokenVerifier google;

    @org.springframework.beans.factory.annotation.Autowired
    NativeTokenVerifier(@Value("${GOOGLE_WEB_CLIENT_ID:}") String clientId) {
        this(NimbusJwtDecoder.withJwkSetUri("https://appleid.apple.com/auth/keys").build(),
            clientId.isBlank() ? null : new GoogleIdTokenVerifier.Builder(new NetHttpTransport(), GsonFactory.getDefaultInstance())
                .setAudience(List.of(clientId.trim())).setAcceptableTimeSkewSeconds(0).build());
    }

    NativeTokenVerifier(JwtDecoder apple, GoogleIdTokenVerifier google) {
        this.apple = apple;
        this.google = google;
    }

    record Subject(String id, String email) {}

    void requireEnabled(IdentityType provider) {
        if (provider == IdentityType.google && google == null) throw error(provider, 503, "LOGIN_UNAVAILABLE");
    }

    Subject verify(IdentityType provider, String raw, String nonce) {
        requireEnabled(provider);
        try {
            if (provider == IdentityType.apple) {
                Jwt token = apple.decode(raw);
                if (!"https://appleid.apple.com".equals(token.getClaimAsString("iss"))
                    || token.getAudience() == null || token.getAudience().size() != 1
                    || !APPLE_APPS.contains(token.getAudience().get(0))
                    || token.getExpiresAt() == null || !token.getExpiresAt().isAfter(Instant.now())
                    || !nonce.equals(token.getClaims().get("nonce"))) throw invalid(provider);
                return subject(provider, token.getSubject(), token.getClaimAsString("email"));
            }
            GoogleIdToken token;
            try {
                token = GoogleIdToken.parse(google.getJsonFactory(), raw);
            } catch (IOException | RuntimeException malformed) {
                throw invalid(provider);
            }
            var claims = token.getPayload();
            if (!"RS256".equals(token.getHeader().getAlgorithm()) || claims.getIssuer() == null
                || !(claims.getAudience() instanceof String) || claims.getExpirationTimeSeconds() == null
                || claims.getIssuedAtTimeSeconds() == null || claims.getExpirationTimeSeconds() <= Instant.now().getEpochSecond()
                || !nonce.equals(claims.get("nonce")) || !google.verify(token)) throw invalid(provider);
            return subject(provider, claims.getSubject(), claims.getEmail());
        } catch (BadJwtException | GeneralSecurityException | IllegalArgumentException invalid) {
            throw invalid(provider);
        } catch (JwtException | IOException unavailable) {
            throw error(provider, 503, "LOGIN_UNAVAILABLE");
        }
    }

    private Subject subject(IdentityType provider, String id, String email) {
        if (id == null || id.isBlank() || id.length() > 255) throw invalid(provider);
        return new Subject(id, email);
    }

    private BizException invalid(IdentityType provider) {
        return error(provider, 401, "TOKEN_INVALID");
    }

    static BizException error(IdentityType provider, int status, String suffix) {
        return new BizException(status, provider.name().toUpperCase(java.util.Locale.ROOT) + "_" + suffix);
    }
}
