package com.ifitbest.server.module.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.interfaces.RSAPublicKey;
import java.time.Instant;
import java.util.Date;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;

import com.google.api.client.googleapis.auth.oauth2.GoogleIdTokenVerifier;
import com.google.api.client.googleapis.auth.oauth2.GooglePublicKeysManager;
import com.google.api.client.http.javanet.NetHttpTransport;
import com.google.api.client.json.gson.GsonFactory;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.RSASSASigner;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
    "spring.datasource.url=${FITBEST_SYNC_PG_URL}", "spring.datasource.username=${FITBEST_SYNC_PG_USER}",
    "spring.datasource.password=${FITBEST_SYNC_PG_PASSWORD}", "spring.data.redis.url=${FITBEST_FEEDBACK_REDIS_URL}",
    "server.address=127.0.0.1", "fitbest.env=development"
})
@EnabledIfEnvironmentVariable(named = "FITBEST_SYNC_PG_URL", matches = ".+")
@EnabledIfEnvironmentVariable(named = "FITBEST_FEEDBACK_REDIS_URL", matches = ".+")
class NativeLoginPostgresTest {
    @Autowired TestRestTemplate http;
    @Autowired JdbcTemplate jdbc;
    @Autowired KeyPair keys;
    private static final String WEB = "test-web-client";
    private static final String APP = "com.fitbest.www";

    @TestConfiguration
    static class Keys {
        @Bean KeyPair keys() throws Exception {
            return KeyPairGenerator.getInstance("RSA").generateKeyPair();
        }

        @Bean @Primary NativeTokenVerifier localVerifier(KeyPair keys) throws Exception {
            var manager = spy(new GooglePublicKeysManager(new NetHttpTransport(), GsonFactory.getDefaultInstance()));
            doReturn(List.of(keys.getPublic())).when(manager).getPublicKeys();
            return new NativeTokenVerifier(NimbusJwtDecoder.withPublicKey((RSAPublicKey) keys.getPublic()).build(),
                new GoogleIdTokenVerifier.Builder(manager).setAudience(List.of(WEB)).setAcceptableTimeSkewSeconds(0).build());
        }
    }

    private Map call(String path, Map body, String access, int status) {
        var headers = new HttpHeaders();
        if (access != null) headers.setBearerAuth(access);
        var response = http.postForEntity("/api/v1/auth/" + path, new HttpEntity<>(body, headers), Map.class);
        assertThat(response.getStatusCode().value()).as(path).isEqualTo(status);
        if (status != 200) assertThat(response.getBody()).doesNotContainKeys("accessToken", "refreshToken");
        return response.getBody();
    }

    private Map request(String provider, String audience, String sub, String email, String fault) throws Exception {
        return request(provider, audience, sub, email, fault, null);
    }

    private Map request(String provider, String audience, String sub, String email, String fault, String owner) throws Exception {
        var challenge = call(provider + (owner == null ? "/challenge" : "/deletion-challenge"), Map.of(), owner, 200);
        boolean apple = provider.equals("apple");
        var now = Instant.now();
        var claims = new JWTClaimsSet.Builder().subject(sub).audience(audience)
            .issuer(fault.equals("issuer") ? "invalid" : apple ? "https://appleid.apple.com" : "https://accounts.google.com")
            .issueTime(Date.from(now.minusSeconds(120)))
            .expirationTime(Date.from(now.plusSeconds(fault.equals("expired") ? -30 : 240)))
            .claim("nonce", fault.equals("nonce") ? "other" : challenge.get("nonce"));
        if (email != null) claims.claim("email", email);
        var jwt = new SignedJWT(new JWSHeader(JWSAlgorithm.RS256), claims.build());
        jwt.sign(new RSASSASigner((fault.equals("signature") ? KeyPairGenerator.getInstance("RSA").generateKeyPair() : keys).getPrivate()));
        return Map.of("challengeId", challenge.get("challengeId"), apple ? "identityToken" : "idToken", jwt.serialize());
    }

    private String user(Map login) {
        return (String) ((Map) login.get("user")).get("id");
    }

    @Test void exposesNativeContract() {
        var spec = http.getForObject("/v3/api-docs", com.fasterxml.jackson.databind.JsonNode.class);
        for (String provider : List.of("apple", "google")) {
            var prefix = "/api/v1/auth/" + provider + "/";
            for (String endpoint : List.of("challenge", "login", "bind", "deletion-challenge", "account")) {
                var method = endpoint.equals("account") ? "delete" : "post";
                var responses = spec.path("paths").path(prefix + endpoint).path(method).path("responses");
                assertThat(responses.has("200")).as(prefix + endpoint).isTrue();
                if (endpoint.equals("login")) assertThat(responses.has("409")).isTrue();
            }
        }
    }

    @Test void crossPackageLoginAndReplay() throws Exception {
        var sub = UUID.randomUUID().toString();
        var body = request("apple", APP, sub, "hidden@privaterelay.appleid.com", "");
        var login = call("apple/login", body, null, 200);
        try {
            assertThat(login.toString()).doesNotContain(sub);
            assertThat(((Map) login.get("user")).get("appleBound")).isEqualTo(true);
            call("apple/login", body, null, 401);
            var again = call("apple/login", request("apple", "com.testnow.www", sub, null, ""), null, 200);
            assertThat(user(again)).isEqualTo(user(login));
            var pair = call("refresh", Map.of("refreshToken", again.get("refreshToken")), null, 200);
            var logout = Map.of("refreshToken", pair.get("refreshToken"));
            call("logout", logout, (String) pair.get("accessToken"), 200);
            call("refresh", logout, null, 401);
        } finally {
            jdbc.update("delete from users where id=?", UUID.fromString(user(login)));
        }
    }

    @Test void deletionRequiresFreshOwnerProofAndBlocksRepeatLogin() throws Exception {
        String subject = UUID.randomUUID().toString();
        var login = call("google/login", request("google", WEB, subject, null, ""), null, 200);
        try {
            String access = (String) login.get("accessToken");
            HttpHeaders headers = new HttpHeaders();
            headers.setBearerAuth(access);
            String path = "/api/v1/auth/google/account";
            for (var invalid : List.of(request("google", WEB, subject, null, ""),
                                       request("google", WEB, "wrong", null, "", access))) {
                assertThat(http.exchange(path, HttpMethod.DELETE, new HttpEntity<>(invalid, headers), Map.class)
                    .getStatusCode().value()).isEqualTo(401);
            }
            var proof = request("google", WEB, subject, null, "", access);
            call("google/login", proof, null, 401);
            assertThat(http.exchange(path, HttpMethod.DELETE, new HttpEntity<>(proof, headers), Map.class)
                .getStatusCode().value()).isEqualTo(200);
            call("google/login", request("google", WEB, subject, null, ""), null, 401);
            call("refresh", Map.of("refreshToken", login.get("refreshToken")), null, 401);
        } finally {
            jdbc.update("delete from users where id=?", UUID.fromString(user(login)));
        }
    }

    @Test void rejectsInvalidTokens() throws Exception {
        for (String provider : List.of("apple", "google")) {
            for (String fault : List.of("signature", "audience", "issuer", "expired", "nonce")) {
                String aud = fault.equals("audience") ? "unknown" : provider.equals("apple") ? APP : WEB;
                call(provider + "/login", request(provider, aud, "invalid", null, fault), null, 401);
            }
        }
    }

    @Test void concurrentGoogleRegistrationAndConflict() throws Exception {
        String sub = UUID.randomUUID().toString();
        var one = request("google", WEB, sub, null, "");
        var two = request("google", WEB, sub, null, "");
        var first = CompletableFuture.supplyAsync(() -> call("google/login", one, null, 200));
        var second = call("google/login", two, null, 200);
        UUID owner = UUID.fromString(user(second));
        try {
            assertThat(user(first.join())).isEqualTo(owner.toString());
            assertThat(((Map) second.get("user")).get("googleBound")).isEqualTo(true);
            String email = sub + "@example.test";
            jdbc.update("insert into user_identities(id,user_id,type,identifier) values(?,?,'email',?)", UUID.randomUUID(), owner, email);
            call("apple/login", request("apple", APP, sub, email, ""), null, 409);
            var conflict = call("apple/login", request("apple", APP, sub, null, ""), null, 409);
            var ticket = Map.of("bindTicket", conflict.get("bindTicket"));
            String access = (String) second.get("accessToken");
            call("apple/bind", ticket, null, 401);
            call("google/bind", ticket, access, 401);
            call("apple/bind", ticket, access, 200);
            call("apple/bind", ticket, access, 401);
            assertThat(user(call("apple/login", request("apple", APP, sub, null, ""), null, 200))).isEqualTo(owner.toString());
        } finally {
            jdbc.update("delete from users where id=?", owner);
        }
    }
}
