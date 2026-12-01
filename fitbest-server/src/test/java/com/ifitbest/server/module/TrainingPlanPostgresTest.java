package com.ifitbest.server.module;

import static org.assertj.core.api.Assertions.assertThat;

import java.security.MessageDigest;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import com.fasterxml.jackson.databind.JsonNode;
import com.ifitbest.server.module.auth.TokenService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@EnabledIfEnvironmentVariable(named = "FITBEST_SYNC_PG_URL", matches = ".+")
@EnabledIfEnvironmentVariable(named = "FITBEST_FEEDBACK_REDIS_URL", matches = ".+")
class TrainingPlanPostgresTest {
    private static final String ROOT = "/api/v1/training-plan";

    @DynamicPropertySource
    static void infrastructure(DynamicPropertyRegistry config) {
        config.add("spring.datasource.url", () -> System.getenv("FITBEST_SYNC_PG_URL"));
        config.add("spring.datasource.username", () -> System.getenv("FITBEST_SYNC_PG_USER"));
        config.add("spring.datasource.password", () -> System.getenv("FITBEST_SYNC_PG_PASSWORD"));
        config.add("spring.data.redis.url", () -> System.getenv("FITBEST_FEEDBACK_REDIS_URL"));
    }

    @Autowired JdbcTemplate jdbc;
    @Autowired TestRestTemplate http;
    @Autowired TokenService tokens;
    private final UUID user = UUID.randomUUID();
    private final UUID otherUser = UUID.randomUUID();
    private String token;
    private String otherToken;

    @BeforeEach
    void seed() {
        for (UUID id : List.of(user, otherUser)) {
            jdbc.update("INSERT INTO users (id, nickname, updated_at) VALUES (?, 'Plan QA', now())", id);
        }
        token = tokens.issue(user, "Plan QA", "127.0.0.1").accessToken();
        otherToken = tokens.issue(otherUser, "Plan QA", "127.0.0.1").accessToken();
    }

    @AfterEach
    void removeUsers() {
        jdbc.update("DELETE FROM users WHERE id IN (?, ?)", user, otherUser);
    }

    @Test
    void versionsDoNotOverwriteAConcurrentWriteAndActiveStaysOnDevice() throws Exception {
        assertThat(call(HttpMethod.GET, ROOT, null, null).getStatusCode().value()).isEqualTo(401);
        var first = CompletableFuture.supplyAsync(() -> call(HttpMethod.PUT, ROOT, edit(0, "a"), token));
        var second = CompletableFuture.supplyAsync(() -> call(HttpMethod.PUT, ROOT, edit(0, "b"), token));
        var replies = List.of(first.get(15, TimeUnit.SECONDS), second.get(15, TimeUnit.SECONDS));
        assertThat(replies).extracting(reply -> reply.getStatusCode().value()).containsExactlyInAnyOrder(200, 409);
        assertThat(replies).allSatisfy(reply -> {
            assertThat(reply.getBody().path("rev").asLong()).isEqualTo(1);
            assertThat(reply.getBody().path("state").has("active")).isFalse();
        });
        assertThat(call(HttpMethod.GET, ROOT, null, otherToken).getBody().path("rev").asLong()).isZero();
        assertThat(call(HttpMethod.PUT, ROOT, edit(1, "merged"), token).getBody().path("rev").asLong()).isEqualTo(2);
    }

    @Test
    void customMediaIsPrivateAndRetrievableOnlyAfterHashVerification() throws Exception {
        byte[] bytes = Base64.getDecoder().decode("R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==");
        String hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        String path = ROOT + "/media/" + hash;
        assertThat(call(HttpMethod.PUT, path, Map.of("mime", "image/gif", "size", bytes.length), token)
            .getStatusCode().value()).isEqualTo(200);
        assertThat(call(HttpMethod.GET, path, null, token).getStatusCode().value()).isEqualTo(404);
        assertThat(call(HttpMethod.PUT, path + "/0", Map.of("data", Base64.getEncoder().encodeToString(bytes)), token)
            .getStatusCode().value()).isEqualTo(204);
        assertThat(call(HttpMethod.POST, path + "/complete", null, token).getStatusCode().value()).isEqualTo(200);
        var part = call(HttpMethod.GET, path + "/0", null, token).getBody();
        assertThat(Base64.getDecoder().decode(part.path("data").asText())).isEqualTo(bytes);
        assertThat(call(HttpMethod.GET, path + "/0", null, otherToken).getStatusCode().value()).isEqualTo(404);
    }

    private static Map<String, Object> edit(long rev, String id) {
        return Map.of("baseRev", rev, "state", Map.of("routines", List.of(Map.of("id", id)),
            "workouts", List.of(), "customEx", List.of(), "active", Map.of("id", "device-only")));
    }

    private ResponseEntity<JsonNode> call(HttpMethod method, String path, Object body, String bearer) {
        HttpHeaders headers = new HttpHeaders();
        if (bearer != null) headers.setBearerAuth(bearer);
        return http.exchange(path, method, new HttpEntity<>(body, headers), JsonNode.class);
    }
}
