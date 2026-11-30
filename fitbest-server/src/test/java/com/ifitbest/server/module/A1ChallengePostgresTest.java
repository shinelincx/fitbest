package com.ifitbest.server.module;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import com.fasterxml.jackson.databind.JsonNode;
import com.ifitbest.server.common.auth.JwtCodec;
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

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
    "FITBEST_A1_ACCEPTANCE_ENABLED=true",
    "FITBEST_A1_ACCEPTANCE_USERS=761cfe9a-2860-4e11-9d26-19102c1ebeb0,761cfe9a-2860-4e11-9d26-19102c1ebeb1"
})
@EnabledIfEnvironmentVariable(named = "FITBEST_SYNC_PG_URL", matches = ".+")
@EnabledIfEnvironmentVariable(named = "FITBEST_FEEDBACK_REDIS_URL", matches = ".+")
class A1ChallengePostgresTest {
    private static final String ROOT = "/api/v1";
    private static final String CHALLENGES = ROOT + "/challenges";
    private static final String SAVE = ROOT + "/a1-acceptance/sessions";
    private static final UUID LEADER = UUID.fromString("761cfe9a-2860-4e11-9d26-19102c1ebeb0");
    private static final UUID MEMBER = UUID.fromString("761cfe9a-2860-4e11-9d26-19102c1ebeb1");
    private static final UUID OUTSIDER = UUID.fromString("761cfe9a-2860-4e11-9d26-19102c1ebeb2");

    @DynamicPropertySource
    static void infrastructure(DynamicPropertyRegistry config) {
        config.add("spring.datasource.url", () -> System.getenv("FITBEST_SYNC_PG_URL"));
        config.add("spring.datasource.username", () -> System.getenv("FITBEST_SYNC_PG_USER"));
        config.add("spring.datasource.password", () -> System.getenv("FITBEST_SYNC_PG_PASSWORD"));
        config.add("spring.data.redis.url", () -> System.getenv("FITBEST_FEEDBACK_REDIS_URL"));
    }

    @Autowired JdbcTemplate db;
    @Autowired TestRestTemplate http;
    @Autowired TokenService tokens;
    @Autowired JwtCodec jwt;
    private final UUID org = UUID.randomUUID();
    private final UUID model = UUID.randomUUID();
    private final UUID machine = UUID.randomUUID();
    private final UUID gym = UUID.randomUUID();
    private final UUID otherGym = UUID.randomUUID();
    private String leader, member, outsider;

    @BeforeEach
    void seed() {
        for (UUID user : List.of(LEADER, MEMBER, OUTSIDER)) {
            db.update("insert into users (id,nickname,updated_at) values (?, ?, now())", user, user.toString());
        }
        leader = bearer(LEADER);
        member = bearer(MEMBER);
        outsider = bearer(OUTSIDER);
        db.update("insert into orgs (id,name,code) values (?, 'Issue 12 QA', ?)", org, org.toString());
        db.update("insert into machine_models (id,org_id,type,model) values (?,?,'treadmill','Treadmill A1')", model, org);
        for (UUID gymId : List.of(gym, otherGym)) {
            db.update("insert into gyms (id,org_id,name,code) values (?,?,'Issue 12 QA',?)", gymId, org, gymId.toString());
        }
        db.update("insert into machines (id,org_id,gym_id,model_id,serial_no) values (?,?,?,?,'FB-TM-001')",
            machine, org, gym, model);
    }

    @AfterEach
    void cleanUp() {
        db.update("delete from sessions where user_id in (?, ?, ?)", LEADER, MEMBER, OUTSIDER);
        db.update("delete from users where id in (?, ?, ?)", LEADER, MEMBER, OUTSIDER);
        db.update("delete from machines where id=?", machine);
        db.update("delete from machine_models where id=?", model);
        db.update("delete from admin_users where org_id=?", org);
        db.update("delete from gyms where org_id=?", org);
        db.update("delete from orgs where id=?", org);
    }

    @Test
    void aLateReplayStoresOneRecordAndScoresOnceUntilDeleted() throws Exception {
        JsonNode test = ok(post(CHALLENGES, draft(true, false, "distance"), leader));
        JsonNode formal = ok(post(CHALLENGES, draft(false, false, "count"), leader));
        String id = test.path("id").asText();
        String formalId = formal.path("id").asText();
        String base = CHALLENGES + "/" + id;
        var joining = CompletableFuture.supplyAsync(() -> post(base + "/membership", null, member));
        ok(post(base + "/membership", null, member));
        ok(joining.get(15, TimeUnit.SECONDS));
        db.update("""
            update challenges set starts_at=(now() at time zone 'UTC') - interval '1 hour',
            ends_at=(now() at time zone 'UTC') - interval '1 minute'
            where id in (cast(? as uuid),cast(? as uuid))
            """, id, formalId);
        db.update("""
            update challenge_members set joined_at=(now() at time zone 'UTC') - interval '30 minutes'
            where challenge_id in (cast(? as uuid),cast(? as uuid))
            """, id, formalId);
        UUID key = UUID.randomUUID();
        Instant startedAt = Instant.now().minusSeconds(300);
        var payload = Map.of("trainingId", key, "startedAt", startedAt.minusSeconds(90).toString(), "endedAt", startedAt.toString(),
            "durationSec", 60, "distanceM", 100, "calories", 5);

        assertThat(post(SAVE, payload, outsider).getStatusCode().value()).isEqualTo(403);
        var first = CompletableFuture.supplyAsync(() -> post(SAVE, payload, leader));
        var replay = CompletableFuture.supplyAsync(() -> post(SAVE, payload, leader));
        JsonNode saved = ok(first.get(15, TimeUnit.SECONDS));
        assertThat(ok(replay.get(15, TimeUnit.SECONDS)).path("id")).isEqualTo(saved.path("id"));
        assertThat(post(SAVE, payload, member).getStatusCode().value()).isEqualTo(409);
        assertThat(saved.path("machineId").asText()).isEqualTo(machine.toString());
        assertThat(saved.path("a1Acceptance").asBoolean()).isTrue();
        assertThat(saved.path("source").asText()).isEqualTo("sim");
        assertThat(ok(get(base, member)).path("standings").get(0).path("score").asInt()).isEqualTo(100);
        assertThat(ok(get(base + "/members/" + LEADER + "/workouts", member)).path("items").size()).isEqualTo(1);
        assertThat(ok(get(CHALLENGES + "/" + formalId, leader)).path("standings").get(0).path("score").asInt()).isZero();
        assertThat(ok(get(CHALLENGES + "?tab=mine", leader)).path("items").size()).isEqualTo(1);
        assertThat(get(base, outsider).getStatusCode().value()).isEqualTo(404);
        JsonNode history = ok(get(ROOT + "/sessions?range=all", leader));
        assertThat(history.path("items").size()).isEqualTo(1);
        assertThat(history.path("items").get(0).path("id")).isEqualTo(saved.path("id"));
        assertThat(ok(get(ROOT + "/sessions?range=all", member)).path("items").size()).isZero();

        ok(exchange(HttpMethod.DELETE, ROOT + "/sessions?ref=" + key, null, leader));
        assertThat(post(SAVE, payload, leader).getStatusCode().value()).isEqualTo(410);
        assertThat(ok(get(base, member)).path("standings").get(0).path("score").asInt()).isZero();
    }

    @Test
    void privateChallengesProtectMembershipAndLeaderOperations() {
        JsonNode item = ok(post(CHALLENGES, draft(true, true, "count"), leader));
        String base = CHALLENGES + "/" + item.path("id").asText();
        String code = item.path("code").asText();
        assertThat(code).matches("[0-9]{6}");
        assertThat(get(base, member).getStatusCode().value()).isEqualTo(404);
        assertThat(post(CHALLENGES + "/join-by-code", Map.of("code", code), outsider).getStatusCode().value()).isEqualTo(404);
        assertThat(post(base + "/membership", null, member).getStatusCode().value()).isEqualTo(404);
        ok(post(CHALLENGES + "/join-by-code", Map.of("code", code), member));
        assertThat(ok(get(base, member)).path("standings").size()).isEqualTo(2);
        assertThat(exchange(HttpMethod.PUT, base, draft(true, true, "count"), member).getStatusCode().value()).isEqualTo(403);
        assertThat(exchange(HttpMethod.DELETE, base + "/membership", null, leader).getStatusCode().value()).isEqualTo(409);
        ok(exchange(HttpMethod.PUT, base, draft(true, true, "distance"), leader));
        db.update("update challenges set starts_at=(now() at time zone 'UTC') - interval '1 minute' where id=?",
            UUID.fromString(item.path("id").asText()));
        assertThat(exchange(HttpMethod.PUT, base, draft(true, true, "distance"), leader).getStatusCode().value()).isEqualTo(409);
        assertThat(exchange(HttpMethod.DELETE, base, null, leader).getStatusCode().value()).isEqualTo(409);
        ok(exchange(HttpMethod.DELETE, base + "/members/" + MEMBER, null, leader));
        assertThat(get(base, member).getStatusCode().value()).isEqualTo(404);
        ok(exchange(HttpMethod.DELETE, base, null, leader));
        assertThat(get(base, leader).getStatusCode().value()).isEqualTo(404);
    }

    @Test
    void ordinaryBackupCannotRestoreDeletedAcceptanceByEitherReference() {
        Instant end = Instant.now().minusSeconds(5);
        UUID single = UUID.randomUUID();
        UUID bulk = UUID.randomUUID();
        JsonNode saved = ok(post(SAVE, workout(single, end), leader));
        JsonNode cleared = ok(post(SAVE, workout(bulk, end), leader));
        ok(exchange(HttpMethod.DELETE, ROOT + "/sessions?ref=" + saved.path("id").asText(), null, leader));
        ok(exchange(HttpMethod.DELETE, ROOT + "/sessions/all", null, leader));

        for (String key : List.of(single.toString(), saved.path("id").asText(), bulk.toString(), cleared.path("id").asText())) {
            HttpHeaders headers = new HttpHeaders();
            headers.setBearerAuth(leader);
            headers.set("Idempotency-Key", key);
            var backup = Map.of("machineType", "treadmill", "durationSec", 60, "distanceM", 100, "calories", 5);
            var response = http.postForEntity(ROOT + "/sessions/restore", new HttpEntity<>(backup, headers), JsonNode.class);
            assertThat(response.getStatusCode().value()).as("backup restore of %s", key).isEqualTo(410);
        }
        assertThat(ok(get(ROOT + "/sessions?range=all", leader)).path("items").size()).isZero();
    }

    @Test
    void gymOperatorsSeeOnlyAcceptanceRecordsFromTheirOwnGym() {
        JsonNode saved = ok(post(SAVE, workout(UUID.randomUUID(), Instant.now().minusSeconds(5)), leader));
        String sessions = ROOT + "/admin/sessions?userId=" + LEADER;
        String ownAdmin = gymAdmin(gym);
        assertThat(ok(get(sessions, ownAdmin)).path("items").size()).isZero();
        JsonNode lookup = ok(get(sessions + "&a1Acceptance=true&machineId=" + machine, ownAdmin)).path("items");
        assertThat(lookup.size()).isEqualTo(1);
        assertThat(lookup.get(0).path("id")).isEqualTo(saved.path("id"));
        assertThat(ok(get(sessions + "&a1Acceptance=true", gymAdmin(otherGym))).path("items").size()).isZero();
    }

    private static Map<String, Object> workout(UUID trainingId, Instant end) {
        return Map.of("trainingId", trainingId, "startedAt", end.minusSeconds(90).toString(),
            "endedAt", end.toString(), "durationSec", 60, "distanceM", 100, "calories", 5);
    }

    private String gymAdmin(UUID gymId) {
        UUID id = UUID.randomUUID();
        db.update("""
            insert into admin_users (id,org_id,gym_id,name,phone,password_hash,role)
            values (?,?,?,'Issue 12 QA',?,'fixture','gym_admin')
            """, id, org, gymId, id.toString());
        return jwt.signAdmin(new JwtCodec.AdminPayload(id.toString(), "gym_admin", org.toString(), gymId.toString()));
    }

    private String bearer(UUID user) {
        return tokens.issue(user, "Issue 12 QA", "127.0.0.1").accessToken();
    }

    private static Map<String, Object> draft(boolean acceptance, boolean privateGroup, String metric) {
        return Map.of("title", "Issue 12 QA", "kind", "goal", "metric", metric, "target", 100,
            "startsAt", Instant.now().plusSeconds(60).toString(), "endsAt", Instant.now().plusSeconds(3600).toString(),
            "machineType", "treadmill", "privateGroup", privateGroup, "acceptance", acceptance);
    }

    private ResponseEntity<JsonNode> get(String path, String token) {
        return exchange(HttpMethod.GET, path, null, token);
    }

    private ResponseEntity<JsonNode> post(String path, Object body, String token) {
        return exchange(HttpMethod.POST, path, body, token);
    }

    private ResponseEntity<JsonNode> exchange(HttpMethod method, String path, Object body, String token) {
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(token);
        return http.exchange(path, method, new HttpEntity<>(body, headers), JsonNode.class);
    }

    private static JsonNode ok(ResponseEntity<JsonNode> response) {
        assertThat(response.getStatusCode().is2xxSuccessful()).as("response %s", response).isTrue();
        return response.getBody();
    }
}
