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
class ModeTemplatePostgresTest {
    private static final String DIRECTORY = "/api/v1/equipment-content";
    private static final String ADMIN = "/api/v1/admin/system/equipment-content";
    private final UUID org = UUID.randomUUID(), ops = UUID.randomUUID(), template = UUID.randomUUID(), retired = UUID.randomUUID();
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
        db.update("delete from mode_template_revision where id=?",template);
        db.update("delete from mode_template where id=?",template);
        db.update("delete from equipment_course_archive where id = ?", retired);
        db.update("delete from admin_users where id = ?", ops);
        db.update("delete from orgs where id = ?", org);
    }

    @Test
    void publishedVersionRemainsWhileEditing() {
        var entries = admin(HttpMethod.GET, "/modes", null).getBody();
        assertThat(entries.size()).isGreaterThanOrEqualTo(49);
        var sample = StreamSupport.stream(entries.spliterator(),false)
            .map(e -> e.path("payload")).filter(e -> "running".equals(e.path("sport").asText()))
            .findFirst().orElseThrow();
        String route = "/modes/" + template;
        apply(route,"save",0,sample,200);
        apply(route,"publish",1,sample,200);
        apply(route,"save",1,sample,200);
        apply(route,"publish",1,sample,409);
        assertThat(db.queryForObject("select published_revision from mode_template where id=?",Long.class,template)).isEqualTo(1L);
        apply(route,"offline",2,sample,200);
    }

    private void apply(String path,String action,int revision,JsonNode payload,int expected) {
        var response=admin(HttpMethod.PUT,path,Map.of("action",action,"revision",revision,"payload",payload));
        assertThat(response.getStatusCode().value()).as(response.toString()).isEqualTo(expected);
    }

    private ResponseEntity<JsonNode> admin(HttpMethod method, String route, Object body) {
        var headers = new HttpHeaders();
        headers.setBearerAuth(token);
        return http.exchange(ADMIN + route, method, new HttpEntity<>(body, headers), JsonNode.class);
    }

}
