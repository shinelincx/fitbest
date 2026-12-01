package com.ifitbest.server.module;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.StreamSupport;

import com.fasterxml.jackson.databind.JsonNode;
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
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@EnabledIfEnvironmentVariable(named = "FITBEST_SYNC_PG_URL", matches = ".+")
@EnabledIfEnvironmentVariable(named = "FITBEST_FEEDBACK_REDIS_URL", matches = ".+")
class PlatformTrainingContentPostgresTest {
    private static final String PUBLIC = "/api/v1/training-content";
    private static final String ADMIN = "/api/v1/admin/system/training-content";
    private final UUID org = UUID.randomUUID(), admin = UUID.randomUUID(), viewer = UUID.randomUUID();
    private final String action = "official-" + UUID.randomUUID(), plan = UUID.randomUUID().toString();
    private String adminToken;
    private String viewerToken;

    @Autowired JdbcTemplate jdbc;
    @Autowired TestRestTemplate http;

    @DynamicPropertySource
    static void infrastructure(DynamicPropertyRegistry config) {
        config.add("spring.datasource.url", () -> System.getenv("FITBEST_SYNC_PG_URL"));
        config.add("spring.datasource.username", () -> System.getenv("FITBEST_SYNC_PG_USER"));
        config.add("spring.datasource.password", () -> System.getenv("FITBEST_SYNC_PG_PASSWORD"));
        config.add("spring.data.redis.url", () -> System.getenv("FITBEST_FEEDBACK_REDIS_URL"));
    }

    @BeforeEach
    void seed() {
        jdbc.update("INSERT INTO orgs (id,name,code) VALUES (?, 'Training Admin QA', ?)", org, org.toString());
        adminToken = login(admin, "super", "197");
        viewerToken = login(viewer, "viewer", "196");
    }

    private String login(UUID id, String role, String prefix) {
        String phone = prefix + "%08d".formatted(Integer.toUnsignedLong(id.hashCode()) % 100_000_000);
        String password = "fitbest-training-catalog-fixture";
        jdbc.update("""
            INSERT INTO admin_users (id,org_id,name,phone,password_hash,role)
            VALUES (?,?,'Training Catalog QA',?,?,?)
            """, id, org, phone, new BCryptPasswordEncoder().encode(password), role);
        var response = http.postForEntity("/api/v1/admin/auth/login", Map.of("phone", phone, "password", password), JsonNode.class);
        assertThat(response.getStatusCode().value()).isEqualTo(200);
        return response.getBody().path("token").asText();
    }

    @AfterEach
    void clean() {
        jdbc.update("DELETE FROM platform_training_content WHERE id IN (?, ?)", action, plan);
        jdbc.update("DELETE FROM audit_logs WHERE admin_id IN (?, ?)", admin, viewer);
        jdbc.update("DELETE FROM admin_users WHERE id IN (?, ?)", admin, viewer);
        jdbc.update("DELETE FROM orgs WHERE id = ?", org);
    }

    @Test
    void separatesDraftsFromPublicCatalogAndRetainsArchivedExerciseReferences() {
        String exercisePath = ADMIN + "/exercise/" + action;
        String planPath = ADMIN + "/plan/" + plan;
        assertCode(HttpMethod.GET, ADMIN + "/exercise", null, null, 401);
        assertCode(HttpMethod.GET, ADMIN + "/exercise", null, viewerToken, 403);
        assertCode(HttpMethod.PUT, exercisePath, payload(0, exercise("侧举草稿", "shoulders")), viewerToken, 403);
        assertCode(HttpMethod.PUT, exercisePath, payload(0, exercise("侧举草稿", "shoulders")), adminToken, 200);
        assertThat(publicEntry("exercises", action)).isNull();
        assertCode(HttpMethod.PUT, planPath, payload(0, plan("有未知动作的计划", "99999")), adminToken, 400);
        assertCode(HttpMethod.PUT, planPath, payload(0, plan("我的平台计划", action)), adminToken, 200);
        assertCode(HttpMethod.POST, planPath + "/publication", status(1, true), adminToken, 400);
        assertThat(publicEntry("plans", plan)).isNull();
        assertCode(HttpMethod.POST, exercisePath + "/publication", status(1, true), adminToken, 200);
        assertCode(HttpMethod.PUT, exercisePath, payload(2, exercise("修改分类", "chest")), adminToken, 400);
        assertCode(HttpMethod.POST, planPath + "/publication", status(1, true), adminToken, 200);
        assertThat(publicEntry("plans", plan).path("data").path("blocks").path(0).path("exercises").size()).isEqualTo(2);
        assertCode(HttpMethod.PUT, exercisePath, payload(2, exercise("侧举新草稿", "shoulders")), adminToken, 200);
        assertThat(publicEntry("exercises", action).path("data").path("name").asText()).isEqualTo("侧举草稿");
        assertCode(HttpMethod.PUT, exercisePath, payload(2, exercise("过期草稿", "shoulders")), adminToken, 409);
        assertCode(HttpMethod.POST, exercisePath + "/publication", status(3, true), adminToken, 200);
        assertThat(publicEntry("exercises", action).path("data").path("name").asText()).isEqualTo("侧举新草稿");
        assertCode(HttpMethod.POST, exercisePath + "/publication", status(4, false), adminToken, 200);
        assertThat(publicEntry("exercises", action).path("active").asBoolean()).isFalse();
        assertThat(publicEntry("plans", plan).path("data").path("blocks").path(0).path("exercises").path(1).path("id").asText()).isEqualTo(action);
        assertCode(HttpMethod.POST, planPath + "/publication", status(2, false), adminToken, 200);
        assertThat(publicEntry("plans", plan)).isNull();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM audit_logs WHERE admin_id = ? AND action LIKE 'platform_training_%'",
            Integer.class, admin)).isEqualTo(8);
    }

    private JsonNode publicEntry(String kind, String id) {
        ResponseEntity<JsonNode> response = call(HttpMethod.GET, PUBLIC, null, null);
        assertThat(response.getStatusCode().value()).isEqualTo(200);
        assertThat(response.getHeaders().getCacheControl()).contains("no-store");
        return StreamSupport.stream(response.getBody().path(kind).spliterator(), false)
            .filter(row -> row.path("id").asText().equals(id)).findFirst().orElse(null);
    }

    private static Object exercise(String name, String bodyPart) {
        return Map.of("name", name, "bodyPart", bodyPart, "equipment", "body weight", "primaryMuscle", "deltoids");
    }

    private static Object plan(String name, String exercise) {
        return Map.of("name", name, "blocks", List.of(Map.of("name", "胸肩", "days", List.of(1, 3), "exercises",
            List.of(Map.of("id", "0025", "sets", 2, "reps", 5, "kg", 60), Map.of("id", exercise, "sets", 3, "seconds", 30)))));
    }

    private static Object payload(int revision, Object draft) {
        return Map.of("revision", revision, "data", draft);
    }

    private static Object status(int revision, boolean active) {
        return Map.of("revision", revision, "active", active);
    }

    private void assertCode(HttpMethod method, String path, Object body, String bearer, int code) {
        var response = call(method, path, body, bearer);
        assertThat(response.getStatusCode().value()).as("%s %s: %s", method, path, response.getBody()).isEqualTo(code);
    }

    private ResponseEntity<JsonNode> call(HttpMethod method, String path, Object body, String bearer) {
        HttpHeaders headers = new HttpHeaders();
        if (bearer != null) headers.setBearerAuth(bearer);
        return http.exchange(path, method, new HttpEntity<>(body, headers), JsonNode.class);
    }
}
