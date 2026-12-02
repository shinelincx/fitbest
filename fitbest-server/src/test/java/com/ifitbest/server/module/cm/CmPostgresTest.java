package com.ifitbest.server.module.cm;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.ifitbest.server.common.auth.JwtCodec;
import com.ifitbest.server.module.auth.TokenService;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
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
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@EnabledIfEnvironmentVariable(named = "FITBEST_SYNC_PG_URL", matches = ".+")
@EnabledIfEnvironmentVariable(named = "FITBEST_FEEDBACK_REDIS_URL", matches = ".+")
class CmPostgresTest {
    private static final String AUTH = "/api/v1/auth";
    private static final String SCAN = AUTH + "/device-login";
    private static final String BIND = "/api/v1/integrations/lefu-cm/member-binding";
    private static final String USER_REPORTS = "/api/v1/me/body-measurements";
    private static final String ADMIN_REPORTS = "/api/v1/admin/body-measurements";
    private static final long ENCODED_IMPEDANCE = 9_007_199_254_740_993L;

    @DynamicPropertySource
    static void infrastructure(DynamicPropertyRegistry config) {
        config.add("spring.datasource.url", () -> System.getenv("FITBEST_SYNC_PG_URL"));
        config.add("spring.datasource.username", () -> System.getenv("FITBEST_SYNC_PG_USER"));
        config.add("spring.datasource.password", () -> System.getenv("FITBEST_SYNC_PG_PASSWORD"));
        config.add("spring.data.redis.url", () -> System.getenv("FITBEST_FEEDBACK_REDIS_URL"));
    }

    @Autowired JdbcTemplate db;
    @Autowired JwtCodec jwt;
    @Autowired TokenService tokens;
    @Autowired TestRestTemplate http;

    private final UUID alice = UUID.randomUUID();
    private final UUID bob = UUID.randomUUID();
    private final UUID org = UUID.randomUUID();
    private final String serial = "CM-QA-" + UUID.randomUUID();
    private final String secondSerial = "CM-QA-" + UUID.randomUUID();
    private String platform;
    private String viewer;

    @BeforeEach
    void seed() {
        http.getRestTemplate().setRequestFactory(new JdkClientHttpRequestFactory());
        db.update("INSERT INTO users (id,nickname,gender,birth_year,height_cm,updated_at) VALUES "
            + "(?, '同昵称', 'male', 1995, 174.5, now()), (?, '同昵称', 'other', 1995, 175, now())", alice, bob);
        db.update("INSERT INTO orgs (id, name, code) VALUES (?, '体测 QA', ?)", org, org.toString());
        platform = admin("super");
        viewer = admin("viewer");
    }

    @AfterEach
    void cleanup() {
        db.update("DELETE FROM device_login_requests WHERE cm_device_sn IN (?, ?)", serial, secondSerial);
        db.update("DELETE FROM cm_body_measurements WHERE device_sn IN (?, ?)", serial, secondSerial);
        db.update("DELETE FROM cm_members WHERE device_sn IN (?, ?)", serial, secondSerial);
        db.update("DELETE FROM user_sessions WHERE user_id IN (?, ?)", alice, bob);
        db.update("DELETE FROM cm_devices WHERE serial_no IN (?, ?)", serial, secondSerial);
        db.update("DELETE FROM users WHERE id IN (?, ?)", alice, bob);
        db.update("DELETE FROM audit_logs WHERE org_id = ?", org);
        db.update("DELETE FROM admin_users WHERE org_id = ?", org);
        db.update("DELETE FROM orgs WHERE id = ?", org);
    }

    @Test
    void recordsKeepTheMeasurementOwnerThroughSwitchesRetriesAndDeletes() throws Exception {
        String aliceMobile = jwt.signAccess(alice.toString());
        String bobMobile = jwt.signAccess(bob.toString());
        String key = provision(serial);
        String secondKey = provision(secondSerial);
        assertThat(call(HttpMethod.POST, SCAN + "/start", Map.of("serialNo", serial), null, null, null)
            .getStatusCode().value()).isEqualTo(403);
        code(cm(HttpMethod.POST, "/cm/register", Map.of("accountId", serial), serial, secondKey), 403);
        code(cm(HttpMethod.POST, "/cm/register", Map.of("accountId", serial), serial, key), 200);
        code(cm(HttpMethod.POST, "/cm/register", Map.of("accountId", secondSerial), secondSerial, secondKey), 200);

        JsonNode profile = ok(call(HttpMethod.PATCH, "/api/v1/me", Map.of("birthDate", "1996-02-29"),
            aliceMobile, null, null));
        assertThat(profile.path("birthYear").asInt()).isEqualTo(1996);
        assertThat(profile.path("birthDate").asText()).isEqualTo("1996-02-29");
        assertThat(call(HttpMethod.PATCH, "/api/v1/me", Map.of("birthDate", "1995-02-29"),
            aliceMobile, null, null).getStatusCode().value()).isEqualTo(400);
        Session first = signIn(serial, key, aliceMobile);
        JsonNode aliceBinding = ok(bind(serial, key, first.scanId(), first.access()));
        String aliceUid = aliceBinding.path("cmUid").asText();
        assertThat(aliceBinding.path("fitbestUserId").asText()).isEqualTo(alice.toString());
        assertThat(aliceBinding.path("sex").asInt()).isEqualTo(1);
        assertThat(aliceBinding.path("birthDate").asText()).isEqualTo("1996-02-29");
        assertThat(aliceBinding.path("missingFields").isEmpty()).isTrue();
        assertThat(bind(serial, key, first.scanId(), aliceMobile).getStatusCode().value()).isEqualTo(403);
        assertThat(bind(secondSerial, secondKey, first.scanId(), first.access()).getStatusCode().value()).isEqualTo(403);
        code(cm(HttpMethod.POST, "/cm/user/upsert", Map.of("accountId", serial, "uid", aliceUid, "userName",
            "设备侧名字", "sex", 1, "birthdayTime", 825552000000L, "height", 174.5, "userType", 1, "userMode", 2),
            serial, key), 200);
        assertThat(ok(get("/api/v1/me", aliceMobile)).path("nickname").asText()).isEqualTo("同昵称");

        Session second = signIn(serial, key, bobMobile);
        JsonNode bobBinding = ok(bind(serial, key, second.scanId(), second.access()));
        String bobUid = bobBinding.path("cmUid").asText();
        assertThat(bobUid).isNotEqualTo(aliceUid);
        assertThat(bobBinding.path("fitbestUserId").asText()).isEqualTo(bob.toString());
        assertThat(bobBinding.path("missingFields").toString()).isEqualTo("[\"sex\",\"birthDate\"]");
        assertThat(ok(bind(serial, key, first.scanId(), first.access())).path("cmUid").asText()).isEqualTo(aliceUid);

        var weightOnly = measurement(serial, bobUid, "weight-only", 75.2);
        weightOnly.put("dataType", 1);
        weightOnly.put("fat", 0);
        code(cm(HttpMethod.POST, "/cm/bodyData", weightOnly, serial, key), 200);
        var delayed = measurement(serial, aliceUid, "delayed", 68.4);
        delayed.putAll(Map.of("timestamp", 1796083200000L, "fat", 18.2, "height", 174.5, "age", 30, "sex", 1,
            "bodyFatKgLeftArm", 0.8, "impedance100EnCode", ENCODED_IMPEDANCE, "errorType", 0, "flag", 0));
        var replay = new LinkedHashMap<>(delayed);
        replay.put("flag", 1);
        replay.put("tlogTraceId", "retry");
        var concurrent = CompletableFuture.supplyAsync(() -> cm(HttpMethod.POST, "/cm/bodyData", delayed, serial, key));
        code(cm(HttpMethod.POST, "/cm/bodyData", replay, serial, key), 200);
        code(concurrent.get(10, TimeUnit.SECONDS), 200);
        replay.put("weightKg", 61.0);
        code(cm(HttpMethod.POST, "/cm/bodyData", replay, serial, key), 409);

        var failed = measurement(serial, aliceUid, "failed", 68.4);
        failed.put("errorType", 2);
        code(cm(HttpMethod.POST, "/cm/bodyData", failed, serial, key), 200);
        var otherScope = measurement(secondSerial, aliceUid, "delayed", 68.4);
        code(cm(HttpMethod.POST, "/cm/bodyData", otherScope, secondSerial, secondKey), 404);
        code(cm(HttpMethod.POST, "/cm/bodyData", delayed, secondSerial, secondKey), 403);

        JsonNode rows = ok(get(USER_REPORTS, aliceMobile));
        assertThat(rows.path("total").asInt()).isEqualTo(2);
        assertThat(rows.path("items").get(0).path("resultType").asText()).isEqualTo("failed");
        JsonNode row = rows.path("items").get(1);
        assertThat(row.path("resultType").asText()).isEqualTo("composition");
        assertThat(row.path("heartRate").isNull()).isTrue();
        String path = USER_REPORTS + "/" + row.path("id").asText();
        JsonNode report = ok(get(path, aliceMobile));
        assertThat(report.path("heightCm").asDouble()).isEqualTo(174.5);
        assertThat(report.path("groups").toString()).contains("bodyFatKgLeftArm");
        assertThat(report.has("deviceData")).isFalse();
        assertThat(get(path, bobMobile).getStatusCode().value()).isEqualTo(404);
        assertThat(get(path, first.access()).getStatusCode().value()).isEqualTo(403);
        assertThat(ok(get(USER_REPORTS, bobMobile)).path("items").get(0).path("resultType").asText()).isEqualTo("weight_only");

        String filter = ADMIN_REPORTS + "?deviceSn=" + serial + "&infoId=delayed&userId=" + alice;
        assertThat(ok(get(filter, platform)).path("total").asInt()).isEqualTo(1);
        assertThat(get(filter, viewer).getStatusCode().value()).isEqualTo(403);
        String adminDetail = ADMIN_REPORTS + "/" + row.path("id").asText();
        assertThat(ok(get(adminDetail, platform)).path("deviceData").asText())
            .contains(Long.toString(ENCODED_IMPEDANCE)).doesNotContain("flag", "tlogTraceId");
        assertThat(get(adminDetail, viewer).getStatusCode().value()).isEqualTo(403);

        code(cm(HttpMethod.DELETE, "/cm/user/" + aliceUid, null, serial, key), 200);
        assertThat(ok(get(path, aliceMobile)).path("summary").path("id").asText()).isEqualTo(row.path("id").asText());
        code(cm(HttpMethod.DELETE, "/cm/bodyData/delayed,never-uploaded", null, serial, key), 200);
        code(cm(HttpMethod.POST, "/cm/bodyData", delayed, serial, key), 200);
        code(cm(HttpMethod.POST, "/cm/bodyData", measurement(serial, bobUid, "never-uploaded", 75.2), serial, key), 200);
        assertThat(get(path, aliceMobile).getStatusCode().value()).isEqualTo(404);
        JsonNode deleted = ok(get(adminDetail, platform));
        assertThat(deleted.path("record").path("deletedAt").isTextual()).isTrue();
        assertThat(deleted.path("record").path("userId").asText()).isEqualTo(alice.toString());
        assertThat(deleted.path("record").path("summary").path("weightKg").isNull()).isTrue();
        assertThat(deleted.path("deviceData").isNull()).isTrue();
        assertThat(ok(get(ADMIN_REPORTS + "?deviceSn=" + serial + "&infoId=never-uploaded", platform))
            .path("items").get(0).path("userId").isNull()).isTrue();

        assertThat(cm(HttpMethod.HEAD, "/cm/logOff/" + serial, null, serial, key).getStatusCode().value()).isEqualTo(405);
        var loggedOff = cm(HttpMethod.GET, "/cm/logOff/" + serial, null, serial, key);
        code(loggedOff, 200);
        assertThat(loggedOff.getHeaders().getCacheControl()).contains("no-store");
        code(cm(HttpMethod.GET, "/cm/logOff/" + serial, null, serial, key), 200);
        code(cm(HttpMethod.POST, "/cm/bodyData", weightOnly, serial, key), 403);
        assertThat(ok(get(USER_REPORTS, bobMobile)).path("total").asInt()).isEqualTo(1);
        assertThat(get("/api/v1/me", second.access()).getStatusCode().value()).isEqualTo(401);
        code(cm(HttpMethod.POST, "/cm/register", Map.of("accountId", secondSerial), secondSerial, secondKey), 200);
    }

    @Test
    void scanExpiryAndIndependentLogoutEnforceTheExactDeviceSession() {
        var phone = tokens.issue(alice, "phone", "127.0.0.1");
        String key = provision(serial);
        code(cm(HttpMethod.POST, "/cm/register", Map.of("accountId", serial), serial, key), 200);
        JsonNode expired = start(serial, key);
        db.update("UPDATE device_login_requests SET expires_at = now() - interval '1 second' WHERE scan_id = ?",
            expired.path("scanId").asText());
        assertThat(ok(scanStep("poll", expired, key)).path("status").asText()).isEqualTo("expired");
        JsonNode cancelled = start(serial, key);
        assertThat(ok(scanStep("cancel", cancelled, key)).path("status").asText()).isEqualTo("cancelled");
        assertThat(ok(scanStep("poll", cancelled, key)).path("status").asText()).isEqualTo("cancelled");

        Session session = signIn(serial, key, phone.accessToken());
        JsonNode refreshed = ok(call(HttpMethod.POST, AUTH + "/refresh", Map.of("refreshToken", session.refresh()), null, null, null));
        String access = refreshed.path("accessToken").asText();
        String refresh = refreshed.path("refreshToken").asText();
        assertThat(refresh).isNotEqualTo(session.refresh());
        assertThat(ok(bind(serial, key, session.scanId(), access)).path("cmUid").isTextual()).isTrue();
        assertThat(call(HttpMethod.POST, AUTH + "/logout", Map.of(), access, null, null).getStatusCode().value()).isEqualTo(400);
        assertThat(call(HttpMethod.POST, AUTH + "/logout", Map.of("refreshToken", phone.refreshToken()), access, null, null)
            .getStatusCode().value()).isEqualTo(401);
        assertThat(ok(call(HttpMethod.POST, AUTH + "/logout", Map.of("refreshToken", refresh), access, null, null))
            .path("ok").asBoolean()).isTrue();
        assertThat(get("/api/v1/me", access).getStatusCode().value()).isEqualTo(401);
        assertThat(ok(call(HttpMethod.POST, AUTH + "/refresh", Map.of("refreshToken", phone.refreshToken()), null, null, null))
            .path("accessToken").isTextual()).isTrue();

        var headers = new HttpHeaders();
        headers.setContentType(MediaType.TEXT_PLAIN);
        headers.set("accountId", serial);
        headers.set(CmDevices.KEY_HEADER, key);
        var unsupported = http.exchange("/cm/register", HttpMethod.POST, new HttpEntity<>("{}", headers), JsonNode.class);
        assertThat(unsupported.getStatusCode().value()).isEqualTo(415);
        assertThat(unsupported.getBody().path("code").asInt()).isEqualTo(415);
        code(cm(HttpMethod.POST, "/cm/bodyData", "{\"weightKg\":1,\"weightKg\":2}", serial, key), 400);
        assertThat(call(HttpMethod.DELETE, "/api/v1/admin/cm-devices/" + serial, null, platform, null, null)
            .getStatusCode().value()).isEqualTo(204);
        code(cm(HttpMethod.GET, "/cm/logOff/" + serial, null, serial, key), 200);
        assertThat(db.queryForObject("SELECT active FROM cm_members WHERE device_sn = ?", Boolean.class, serial)).isFalse();
    }

    private record Session(String scanId, String access, String refresh) {}

    private Session signIn(String device, String key, String phoneAccess) {
        JsonNode challenge = start(device, key);
        String scanId = challenge.path("scanId").asText();
        assertThat(challenge.path("qrPayload").asText()).doesNotContain(challenge.path("deviceSecret").asText(), key);
        assertThat(ok(call(HttpMethod.POST, SCAN + "/confirm", Map.of("scanId", scanId), phoneAccess, null, null))
            .path("ok").asBoolean()).isTrue();
        JsonNode pair = ok(scanStep("poll", challenge, key));
        assertThat(pair.path("status").asText()).isEqualTo("signed_in");
        return new Session(scanId, pair.path("accessToken").asText(), pair.path("refreshToken").asText());
    }

    private JsonNode start(String device, String key) {
        return ok(call(HttpMethod.POST, SCAN + "/start", Map.of("serialNo", device), null, null, key));
    }

    private ResponseEntity<JsonNode> scanStep(String step, JsonNode challenge, String key) {
        return call(HttpMethod.POST, SCAN + "/" + step, Map.of("scanId", challenge.path("scanId").asText(),
            "deviceSecret", challenge.path("deviceSecret").asText()), null, null, key);
    }

    private ResponseEntity<JsonNode> bind(String device, String key, String scanId, String access) {
        return call(HttpMethod.POST, BIND, Map.of("deviceSn", device, "scanId", scanId), access, null, key);
    }

    private String admin(String role) {
        UUID id = UUID.randomUUID();
        db.update("INSERT INTO admin_users (id,org_id,name,phone,password_hash,role) VALUES (?,?,'QA',?,'test',?::\"AdminRole\")",
            id, org, id.toString(), role);
        return jwt.signAdmin(new JwtCodec.AdminPayload(id.toString(), role, org.toString(), null));
    }

    private String provision(String device) {
        return ok(call(HttpMethod.POST, "/api/v1/admin/cm-devices", Map.of("deviceSn", device, "name", "CM QA"),
            platform, null, null)).path("deviceKey").asText();
    }

    private static Map<String, Object> measurement(String device, String uid, String infoId, double weight) {
        return new LinkedHashMap<>(Map.of("accountId", device, "uid", uid, "infoId", infoId, "weightKg", weight));
    }

    private ResponseEntity<JsonNode> get(String path, String access) {
        return call(HttpMethod.GET, path, null, access, null, null);
    }

    private ResponseEntity<JsonNode> cm(HttpMethod method, String path, Object body, String account, String key) {
        return call(method, path, body, null, account, key);
    }

    private ResponseEntity<JsonNode> call(HttpMethod method, String path, Object body, String access, String account, String key) {
        var headers = new HttpHeaders();
        if (body != null) headers.setContentType(MediaType.APPLICATION_JSON);
        if (access != null) headers.setBearerAuth(access);
        if (account != null) headers.set("accountId", account);
        if (key != null) headers.set(CmDevices.KEY_HEADER, key);
        return http.exchange(path, method, new HttpEntity<>(body, headers), JsonNode.class);
    }

    private static void code(ResponseEntity<JsonNode> response, int code) {
        JsonNode body = ok(response);
        assertThat(body.path("code").asInt()).as(body.toString()).isEqualTo(code);
        assertThat(body.has("data")).isTrue();
    }

    private static JsonNode ok(ResponseEntity<JsonNode> response) {
        assertThat(response.getStatusCode().value()).as(String.valueOf(response.getBody())).isEqualTo(200);
        assertThat(response.getBody()).isNotNull();
        return response.getBody();
    }
}
