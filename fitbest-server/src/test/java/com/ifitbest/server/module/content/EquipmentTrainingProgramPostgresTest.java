package com.ifitbest.server.module.content;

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

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = "FITBEST_OSS_BUCKET=")
@EnabledIfEnvironmentVariable(named = "FITBEST_SYNC_PG_URL", matches = ".+")
@EnabledIfEnvironmentVariable(named = "FITBEST_FEEDBACK_REDIS_URL", matches = ".+")
class EquipmentTrainingProgramPostgresTest {
    private static final String DIRECTORY = "/api/v1/equipment-content";
    private static final String ADMIN = "/api/v1/admin/system/equipment-content";
    private final UUID org = UUID.randomUUID(), ops = UUID.randomUUID(), program = UUID.randomUUID(), retired = UUID.randomUUID();
    private String token;

    @Autowired JdbcTemplate db;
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
        var phone = "199%08d".formatted(Integer.toUnsignedLong(ops.hashCode()) % 100_000_000);
        var password = "fitbest-issue13-fixture";
        db.update("insert into orgs (id,name,code) values (?, 'Program QA', ?)", org, org.toString());
        db.update("""
            insert into admin_users (id,org_id,name,phone,password_hash,role)
            values (?,?,'Program QA',?,?,'super')
            """, ops, org, phone, new BCryptPasswordEncoder().encode(password));
        var signedIn = http.postForEntity("/api/v1/admin/auth/login", Map.of("phone", phone, "password", password), JsonNode.class);
        assertThat(signedIn.getStatusCode().value()).isEqualTo(200);
        token = signedIn.getBody().path("token").asText();
        db.update("""
            insert into equipment_course_archive(id,entry)
            values (?,jsonb_build_object('id',cast(? as text),'kind','COURSE'))
            """, retired, retired);
    }

    @AfterEach
    void clean() {
        db.update("""
            update equipment_catalog set entries = coalesce(
              (select jsonb_agg(item order by position)
                 from jsonb_array_elements(entries) with ordinality as e(item,position)
                 where item ->> 'id' <> ?), '[]'::jsonb) where id = 1
            """, program.toString());
        db.update("delete from equipment_course_archive where id = ?", retired);
        db.update("delete from admin_users where id = ?", ops);
        db.update("delete from orgs where id = ?", org);
    }

    @Test
    void publishesOnlyValidProgramsWithoutStorageAndKeepsThePublishedSnapshot() {
        assertThat(admin(HttpMethod.GET, "", null).getBody().path("mediaConfigured").asBoolean()).isFalse();
        String route = "/entries/" + program;
        assertThat(http.exchange(ADMIN + route, HttpMethod.PUT,
            new HttpEntity<>(write(0, List.of())), JsonNode.class).getStatusCode().value()).isEqualTo(401);
        assertThat(admin(HttpMethod.PUT, route, write(0, List.of())).getStatusCode().value()).isEqualTo(200);
        assertThat(admin(HttpMethod.POST, route + "/publication", publish(1, true)).getStatusCode().value()).isEqualTo(400);
        assertThat(admin(HttpMethod.PUT, route, write(1, List.of(segment("第一段", 21600), segment("第二段", 1))))
            .getStatusCode().value()).isEqualTo(400);
        assertThat(admin(HttpMethod.PUT, route, write(1, List.of(Map.of("title", "错误目标", "seconds", 10,
            "targets", Map.of("cadenceRpm", 75))))).getStatusCode().value()).isEqualTo(400);
        assertThat(admin(HttpMethod.PUT, route, write(1, List.of(segment("热身", 2), segment("加速", 3))))
            .getStatusCode().value()).isEqualTo(200);
        assertThat(publicEntry("treadmill")).isNull();
        assertThat(admin(HttpMethod.POST, route + "/publication", publish(2, true)).getStatusCode().value()).isEqualTo(200);
        JsonNode card = publicEntry("treadmill");
        assertThat(card.path("kind").asText()).isEqualTo("PROGRAM");
        assertThat(card.path("durationSeconds").asInt()).isEqualTo(5);
        assertThat(card.path("segments").get(1).path("title").asText()).isEqualTo("加速");
        assertThat(card.hasNonNull("videoUrl") || card.hasNonNull("imageUrl")).isFalse();
        assertThat(publicEntry("rower")).isNull();
        assertThat(http.getForEntity(DIRECTORY + "/" + program + "/video", JsonNode.class).getStatusCode().value()).isEqualTo(404);
        assertThat(http.getForEntity(DIRECTORY + "/" + program + "/image", JsonNode.class).getStatusCode().value()).isEqualTo(404);
        assertThat(admin(HttpMethod.PUT, route, write(3, List.of(segment("新草稿", 10)))).getStatusCode().value()).isEqualTo(200);
        assertThat(admin(HttpMethod.PUT, route, write(3, List.of(segment("冲突", 1)))).getStatusCode().value()).isEqualTo(409);
        assertThat(publicEntry("treadmill").path("durationSeconds").asInt()).isEqualTo(5);
        assertThat(admin(HttpMethod.POST, route + "/publication", publish(4, false)).getStatusCode().value()).isEqualTo(200);
        assertThat(publicEntry("treadmill")).isNull();
    }

    @Test
    void retiredCoursesAreUnreachableAndOldImportReceivesExplicitFeedback() {
        assertThat(http.getForEntity(DIRECTORY + "/" + retired + "/video", JsonNode.class).getStatusCode().value()).isEqualTo(404);
        assertThat(admin(HttpMethod.PUT, "/entries/" + retired, write(0, List.of())).getStatusCode().value()).isEqualTo(409);
        var old = Map.of("id", retired, "kind", "COURSE", "sourceKey", "thinkfit:100:course:42");
        var imported = admin(HttpMethod.POST, "/legacy-import", Map.of("rows", List.of(old), "preview", true));
        assertThat(imported.getStatusCode().value()).isEqualTo(200);
        assertThat(imported.getBody().get(0).path("message").asText()).contains("已退役");
    }

    private ResponseEntity<JsonNode> admin(HttpMethod method, String route, Object body) {
        var headers = new HttpHeaders();
        headers.setBearerAuth(token);
        return http.exchange(ADMIN + route, method, new HttpEntity<>(body, headers), JsonNode.class);
    }

    private JsonNode publicEntry(String machine) {
        var cards = http.getForEntity(DIRECTORY + "?machineType=" + machine, JsonNode.class);
        assertThat(cards.getStatusCode().value()).isEqualTo(200);
        return StreamSupport.stream(cards.getBody().spliterator(), false)
            .filter(item -> program.toString().equals(item.path("id").asText())).findFirst().orElse(null);
    }

    private static Map<String, Object> write(int revision, List<Map<String, Object>> segments) {
        return Map.of("revision", revision, "kind", "PROGRAM",
            "content", Map.of("title", "跑步训练程序", "machineType", "treadmill", "segments", segments));
    }

    private static Map<String, Object> segment(String title, int seconds) {
        return Map.of("title", title, "seconds", seconds, "speedKph", 5, "inclinePercent", 0);
    }

    private static Map<String, Object> publish(int revision, boolean active) {
        return Map.of("revision", revision, "published", active);
    }
}
