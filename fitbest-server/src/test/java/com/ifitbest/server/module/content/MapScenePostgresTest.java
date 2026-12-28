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
class MapScenePostgresTest {
    private static final String DIRECTORY = "/api/v1/map-scenes";
    private static final String ADMIN = "/api/v1/admin/system/map-scenes";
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
    }

    @AfterEach
    void clean() {
        db.update("WITH old AS (DELETE FROM map_scene WHERE id=? RETURNING id) DELETE FROM map_scene_revision WHERE id IN (SELECT id FROM old)",template);
        db.update("delete from admin_users where id=?",ops);
        db.update("delete from orgs where id=?",org);
    }

    @Test
    void publishDraftConflictAndOffline() {
        var content = Map.of("name","测试场景","sport","running","goal","运动表现","difficulty","进阶",
            "scene_version",2,"segment_m",100,"points",List.of(
            Map.of("longitude",120,"latitude",32,"meters",0,"elevation",10),
            Map.of("longitude",120.01,"latitude",32,"meters",100,"elevation",13)),
            "markers",List.of(),"associations",List.of());
        var draft=Map.of("id",template,"expected_revision",0,"payload",content);
        assertThat(admin(HttpMethod.GET,"/dictionaries",null).getStatusCode().value()).isEqualTo(200);
        assertThat(admin(HttpMethod.GET,"/content/maps/options",null).getStatusCode().value()).isEqualTo(200);
        assertThat(admin(HttpMethod.POST,"/content",draft).getStatusCode().value()).isEqualTo(200);
        assertThat(admin(HttpMethod.POST,"/content",draft).getStatusCode().value()).isEqualTo(409);
        assertThat(admin(HttpMethod.GET,"/content/maps?q=测试场景",null).getBody().path("total").asInt()).isPositive();
        String path=DIRECTORY+"/"+template;
        assertThat(http.getForEntity(path,String.class).getStatusCode().value()).isEqualTo(404);
        String route="/content/"+template+"/state";
        assertThat(admin(HttpMethod.POST,route,Map.of("revision",1,"action","PUBLISH")).getStatusCode().value()).isEqualTo(200);
        assertThat(http.getForObject(path,JsonNode.class).at("/payload/grades/0/grade").asDouble()).isEqualTo(3);
        assertThat(admin(HttpMethod.POST,"/content",Map.of("id",template,"expected_revision",1,"payload",content))
            .getStatusCode().value()).isEqualTo(200);
        assertThat(http.getForObject(path,JsonNode.class).path("revision").asInt()).isEqualTo(1);
        assertThat(admin(HttpMethod.POST,route,Map.of("revision",2,"action","OFFLINE")).getStatusCode().value()).isEqualTo(200);
        assertThat(http.getForEntity(path,String.class).getStatusCode().value()).isEqualTo(404);
    }

    private ResponseEntity<JsonNode> admin(HttpMethod method, String route, Object body) {
        var headers = new HttpHeaders();
        headers.setBearerAuth(token);
        return http.exchange(ADMIN + route, method, new HttpEntity<>(body, headers), JsonNode.class);
    }

}
