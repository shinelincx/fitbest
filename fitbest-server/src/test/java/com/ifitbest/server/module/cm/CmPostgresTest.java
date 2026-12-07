package com.ifitbest.server.module.cm;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.ifitbest.server.common.auth.JwtCodec;
import com.ifitbest.server.common.util.Times;
import com.ifitbest.server.module.auth.TokenService;
import com.ifitbest.server.module.user.UsersService;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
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
import org.springframework.transaction.support.TransactionTemplate;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@EnabledIfEnvironmentVariable(named = "FITBEST_SYNC_PG_URL", matches = ".+")
@EnabledIfEnvironmentVariable(named = "FITBEST_FEEDBACK_REDIS_URL", matches = ".+")
class CmPostgresTest {
    private static final String AUTH = "/api/v1/auth";
    private static final String SCAN = AUTH + "/device-login";
    private static final String BIND = "/api/v1/integrations/lefu-cm/member-binding";
    private static final String PROFILE = "/api/v1/integrations/lefu-cm/member-profile";
    private static final String USER_REPORTS = "/api/v1/me/body-measurements";
    private static final String IMPORT = USER_REPORTS + "/import";
    private static final String ADMIN_REPORTS = "/api/v1/admin/body-measurements";
    private static final String REPORT_ORIGIN = "https://cm-qa.example.test:8443";
    private static final long ENCODED_IMPEDANCE = 9_007_199_254_740_993L;

    @DynamicPropertySource
    static void infrastructure(DynamicPropertyRegistry config) {
        config.add("spring.datasource.url", () -> System.getenv("FITBEST_SYNC_PG_URL"));
        config.add("spring.datasource.username", () -> System.getenv("FITBEST_SYNC_PG_USER"));
        config.add("spring.datasource.password", () -> System.getenv("FITBEST_SYNC_PG_PASSWORD"));
        config.add("spring.data.redis.url", () -> System.getenv("FITBEST_FEEDBACK_REDIS_URL"));
        config.add("fitbest.public-base-url", () -> "HTTPS://CM-QA.EXAMPLE.TEST:8443/fitbest/");
    }

    @Autowired JdbcTemplate db;
    @Autowired JwtCodec jwt;
    @Autowired TokenService tokens;
    @Autowired TestRestTemplate http;
    @Autowired ObjectMapper json;
    @Autowired UsersService users;
    @Autowired TransactionTemplate transactions;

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
        var retried = cm(HttpMethod.POST, "/cm/bodyData", replay, serial, key);
        var uploaded = concurrent.get(10, TimeUnit.SECONDS);
        code(retried, 200);
        code(uploaded, 200);
        String reportId = uploaded.getBody().path("data").path("reportId").asText();
        assertThat(UUID.fromString(reportId)).isNotNull();
        assertThat(retried.getBody()).isEqualTo(uploaded.getBody());
        replay.put("weightKg", 61.0);
        var conflictingUpload = cm(HttpMethod.POST, "/cm/bodyData", replay, serial, key);
        code(conflictingUpload, 409);
        assertThat(conflictingUpload.getBody().path("data").isNull()).isTrue();
        replay.put("weightKg", 68.4);
        replay.put("uid", bobUid);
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
        assertThat(row.path("id").asText()).isEqualTo(reportId);
        assertThat(row.path("measurementLocalDate").isNull()).isTrue();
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
        code(cm(HttpMethod.POST, "/cm/bodyData", delayed, serial, key), 410);
        code(cm(HttpMethod.POST, "/cm/bodyData", measurement(serial, bobUid, "never-uploaded", 75.2), serial, key), 410);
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

    @Test
    void profileFillReturnsTheSameMemberAndAllowsPartialAndLostResponseRetries() {
        clearProfile(alice);
        String mobile = jwt.signAccess(alice.toString());
        String key = provisionRegistered(serial);
        Session session = signIn(serial, key, mobile);
        JsonNode binding = ok(bind(serial, key, session.scanId(), session.access()));
        String uid = binding.path("cmUid").asText();
        assertThat(binding.path("fillableFields").toString()).isEqualTo("[\"sex\",\"birthDate\",\"heightCm\"]");

        db.update("UPDATE device_login_requests SET expires_at = now() - interval '1 minute' WHERE scan_id = ?", session.scanId());
        // Discard the first response to simulate a client retry after losing it.
        fill(session, key, Map.of("heightCm", 174.5));
        LocalDateTime savedAt = db.queryForObject("SELECT updated_at FROM users WHERE id = ?", LocalDateTime.class, alice);
        var retry = fill(session, key, Map.of("heightCm", 174.50));
        JsonNode partial = ok(retry);
        assertThat(retry.getHeaders().getCacheControl()).contains("no-store");
        assertThat(retry.getHeaders().getFirst("X-Request-Id")).isNotBlank();
        assertThat(partial.path("cmUid").asText()).isEqualTo(uid);
        assertThat(partial.path("missingFields").toString()).isEqualTo("[\"sex\",\"birthDate\"]");
        assertThat(partial.path("fillableFields")).isEqualTo(partial.path("missingFields"));
        assertThat(db.queryForObject("SELECT updated_at FROM users WHERE id = ?", LocalDateTime.class, alice)).isEqualTo(savedAt);

        assertThat(ok(fill(session, key, Map.of("sex", 1))).path("fillableFields").toString()).isEqualTo("[\"birthDate\"]");
        JsonNode complete = ok(fill(session, key, Map.of("birthDate", "1996-06-15")));
        assertThat(complete.path("fitbestUserId").asText()).isEqualTo(alice.toString());
        assertThat(complete.path("cmUid").asText()).isEqualTo(uid);
        assertThat(complete.path("missingFields").isEmpty()).isTrue();
        assertThat(complete.path("fillableFields").isEmpty()).isTrue();
        assertThat(ok(bind(serial, key, session.scanId(), session.access()))).isEqualTo(complete);
        assertThat(ok(fill(session, key, Map.of("birthDate", "1996-06-15", "sex", 1)))).isEqualTo(complete);
        nativeError(fill(session, key, Map.of("birthDate", "1996-06-16")), 409);
        JsonNode me = ok(get("/api/v1/me", mobile));
        assertThat(me.path("gender").asText()).isEqualTo("male");
        assertThat(me.path("birthDate").asText()).isEqualTo("1996-06-15");
        assertThat(me.path("birthYear").asInt()).isEqualTo(1996);
        assertThat(me.path("heightCm").asDouble()).isEqualTo(174.5);
        var measured = measurement(serial, uid, "profile-filled", 66.5);
        measured.putAll(Map.of("fat", 18.1, "sex", 1, "age", 30, "height", 174.5));
        code(cm(HttpMethod.POST, "/cm/bodyData", measured, serial, key), 200);
        assertThat(ok(get(USER_REPORTS, mobile)).path("items").get(0).path("resultType").asText()).isEqualTo("composition");

        ok(call(HttpMethod.PATCH, "/api/v1/me", Map.of("clear", List.of("heightCm")), mobile, null, null));
        assertThat(ok(bind(serial, key, session.scanId(), session.access())).path("fillableFields").toString())
            .isEqualTo("[\"heightCm\"]");
        assertThat(ok(fill(session, key, Map.of("heightCm", 174.5)))).isEqualTo(complete);
    }

    @Test
    void profileFillValidatesStrictJsonAndInclusiveMeasurementRanges() {
        clearProfile(alice);
        clearProfile(bob);
        String key = provisionRegistered(serial);
        Session first = signIn(serial, key, jwt.signAccess(alice.toString()));
        ok(bind(serial, key, first.scanId(), first.access()));
        LocalDate today = LocalDate.now(Times.SHANGHAI);
        String prefix = "{\"deviceSn\":\"" + serial + "\",\"scanId\":\"" + first.scanId() + "\"";
        for (String suffix : List.of("}", ",\"gender\":\"male\"}", ",\"fitbestUserId\":\"x\",\"sex\":0}",
            ",\"sex\":null}", ",\"sex\":true}", ",\"sex\":1.0}", ",\"sex\":\"1\"}", ",\"sex\":2}", ",\"sex\":-1}",
            ",\"birthDate\":null}", ",\"birthDate\":\"\"}", ",\"birthDate\":19960615}",
            ",\"birthDate\":\"1996-6-15\"}", ",\"birthDate\":\"1995-02-29\"}",
            ",\"birthDate\":\"" + today.plusDays(1) + "\"}", ",\"birthDate\":\"" + today.minusYears(100) + "\"}",
            ",\"birthDate\":\"" + today.minusYears(10).plusDays(1) + "\"}",
            ",\"heightCm\":null}", ",\"heightCm\":89.9}", ",\"heightCm\":220.1}", ",\"heightCm\":174.55}",
            ",\"heightCm\":\"174.5\"}", ",\"heightCm\":1e9999}", ",\"sex\":0,\"sex\":1}", ",\"sex\":0}{}")) {
            nativeError(call(HttpMethod.PATCH, PROFILE, prefix + suffix, first.access(), null, key), 400);
        }
        for (var invalid : List.of(Map.of("deviceSn", serial, "sex", 0), Map.of("scanId", first.scanId(), "sex", 0),
            Map.of("deviceSn", serial, "scanId", "ABC", "sex", 0), Map.of("deviceSn", "", "scanId", first.scanId(), "sex", 0),
            Map.of("deviceSn", 123, "scanId", first.scanId(), "sex", 0))) {
            nativeError(call(HttpMethod.PATCH, PROFILE, invalid, first.access(), null, key), 400);
        }
        assertThat(ok(fill(first, key, Map.of("birthDate", today.minusYears(10).toString(), "heightCm", 90, "sex", 0)))
            .path("fillableFields").isEmpty()).isTrue();

        Session second = signIn(serial, key, jwt.signAccess(bob.toString()));
        ok(bind(serial, key, second.scanId(), second.access()));
        assertThat(ok(fill(second, key, Map.of("birthDate", today.minusYears(99).toString(), "heightCm", 220, "sex", 1)))
            .path("fillableFields").isEmpty()).isTrue();
    }

    @Test
    void profileFillPreservesOtherGenderLegacyBirthYearAndOutOfRangeHeight() {
        db.update("UPDATE users SET height_cm = 225 WHERE id = ?", bob);
        String mobile = jwt.signAccess(bob.toString());
        String key = provisionRegistered(serial);
        Session session = signIn(serial, key, mobile);
        JsonNode binding = ok(bind(serial, key, session.scanId(), session.access()));
        assertThat(binding.path("missingFields").toString()).isEqualTo("[\"sex\",\"birthDate\"]");
        assertThat(binding.path("fillableFields").toString()).isEqualTo("[\"birthDate\"]");
        assertThat(binding.path("heightCm").asInt()).isEqualTo(225);
        nativeError(fill(session, key, Map.of("sex", 0, "birthDate", "1995-06-15")), 409);
        nativeError(fill(session, key, Map.of("heightCm", 175, "birthDate", "1995-06-15")), 409);
        nativeError(fill(session, key, Map.of("birthDate", "1996-06-15")), 409);
        assertThat(ok(get("/api/v1/me", mobile)).path("birthDate").isNull()).isTrue();
        JsonNode updated = ok(fill(session, key, Map.of("birthDate", "1995-06-15")));
        assertThat(updated.path("birthDate").asText()).isEqualTo("1995-06-15");
        assertThat(updated.path("fillableFields").isEmpty()).isTrue();
        assertThat(updated.path("missingFields").toString()).isEqualTo("[\"sex\"]");
        JsonNode me = ok(get("/api/v1/me", mobile));
        assertThat(me.path("gender").asText()).isEqualTo("other");
        assertThat(me.path("birthYear").asInt()).isEqualTo(1995);
        assertThat(me.path("heightCm").asInt()).isEqualTo(225);

        db.update("UPDATE users SET height_cm = 40 WHERE id = ?", bob);
        JsonNode oldHeight = ok(bind(serial, key, session.scanId(), session.access()));
        assertThat(oldHeight.path("heightCm").isNull()).isTrue();
        assertThat(oldHeight.path("missingFields").toString()).isEqualTo("[\"sex\",\"heightCm\"]");
        assertThat(oldHeight.path("fillableFields").isEmpty()).isTrue();
    }

    @Test
    void profileFillRequiresTheExactAuthorizedSessionAndAnActiveBinding() {
        clearProfile(alice);
        clearProfile(bob);
        String mobile = jwt.signAccess(alice.toString());
        String key = provisionRegistered(serial);
        String otherKey = provision(secondSerial);
        Session session = signIn(serial, key, mobile);
        var body = Map.of("deviceSn", serial, "scanId", session.scanId(), "sex", 0);
        nativeError(call(HttpMethod.PATCH, PROFILE, body, null, null, key), 401);
        nativeError(call(HttpMethod.PATCH, PROFILE, body, mobile, null, key), 403);
        nativeError(fill(session, key, Map.of("sex", 0)), 403);
        String uid = ok(bind(serial, key, session.scanId(), session.access())).path("cmUid").asText();
        nativeError(call(HttpMethod.PATCH, "/api/v1/me", Map.of("gender", "female"), session.access(), null, null), 403);
        nativeError(fill(session, null, Map.of("sex", 0)), 403);
        nativeError(fill(session, otherKey, Map.of("sex", 0)), 403);
        nativeError(call(HttpMethod.PATCH, PROFILE, Map.of("deviceSn", secondSerial, "scanId", session.scanId(), "sex", 0),
            session.access(), null, otherKey), 402);
        code(cm(HttpMethod.POST, "/cm/register", Map.of("accountId", secondSerial), secondSerial, otherKey), 200);
        nativeError(call(HttpMethod.PATCH, PROFILE, Map.of("deviceSn", secondSerial, "scanId", session.scanId(), "sex", 0),
            session.access(), null, otherKey), 403);
        Session anotherScan = signIn(serial, key, mobile);
        nativeError(call(HttpMethod.PATCH, PROFILE, body, anotherScan.access(), null, key), 403);
        Session otherUser = signIn(serial, key, jwt.signAccess(bob.toString()));
        nativeError(call(HttpMethod.PATCH, PROFILE, body, otherUser.access(), null, key), 403);
        nativeError(fill(otherUser, key, Map.of("sex", 0)), 403);

        db.update("UPDATE cm_devices SET disabled_at = now() WHERE serial_no = ?", serial);
        nativeError(fill(session, key, Map.of("sex", 0)), 403);
        db.update("UPDATE cm_devices SET disabled_at = NULL WHERE serial_no = ?", serial);
        code(cm(HttpMethod.DELETE, "/cm/user/" + uid, null, serial, key), 200);
        nativeError(fill(session, key, Map.of("sex", 0)), 403);
        ok(bind(serial, key, session.scanId(), session.access()));
        db.update("UPDATE user_sessions SET expires_at = now() AT TIME ZONE 'UTC' - interval '1 second' WHERE cm_scan_id = ?",
            session.scanId());
        nativeError(fill(session, key, Map.of("sex", 0)), 401);
        ok(call(HttpMethod.POST, AUTH + "/logout", Map.of("refreshToken", anotherScan.refresh()), anotherScan.access(), null, null));
        nativeError(fill(anotherScan, key, Map.of("sex", 0)), 401);
        db.update("UPDATE users SET status = 'deleted' WHERE id = ?", bob);
        nativeError(fill(otherUser, key, Map.of("sex", 0)), 401);
        assertThat(ok(get("/api/v1/me", mobile)).path("gender").isNull()).isTrue();
    }

    @Test
    void profileFillChecksTheLatestMobileWriteAndRollsBackEveryFieldOnConflict() throws Exception {
        clearProfile(alice);
        String mobile = jwt.signAccess(alice.toString());
        String key = provisionRegistered(serial);
        Session session = signIn(serial, key, mobile);
        ok(bind(serial, key, session.scanId(), session.access()));
        var pending = transactions.execute(status -> {
            users.updateMe(alice, null, null, null, null, null, new BigDecimal("176.5"), null, Set.of());
            var attempt = CompletableFuture.supplyAsync(() -> fill(session, key,
                Map.of("heightCm", 175.5, "sex", 0, "birthDate", "1995-06-15")));
            assertCmRequestWaitsForAccountLock();
            return attempt;
        });
        nativeError(pending.get(10, TimeUnit.SECONDS), 409);
        JsonNode me = ok(get("/api/v1/me", mobile));
        assertThat(me.path("heightCm").asDouble()).isEqualTo(176.5);
        assertThat(me.path("birthDate").isNull()).isTrue();
        assertThat(me.path("gender").isNull()).isTrue();
        assertThat(ok(bind(serial, key, session.scanId(), session.access())).path("fillableFields").toString())
            .isEqualTo("[\"sex\",\"birthDate\"]");
        ok(call(HttpMethod.PATCH, "/api/v1/me", Map.of("birthDate", "1995-06-15"), mobile, null, null));
        assertThat(ok(bind(serial, key, session.scanId(), session.access())).path("fillableFields").toString()).isEqualTo("[\"sex\"]");
        assertThat(ok(fill(session, key, Map.of("heightCm", 176.5, "sex", 0))).path("fillableFields").isEmpty()).isTrue();
    }

    @Test
    void latestBodyMetricsFollowEachMeasurementDateAndSurvivePartialReportsAndDeletion() {
        String mobile = jwt.signAccess(alice.toString());
        String key = provisionRegistered(serial);
        Session session = signIn(serial, key, mobile);
        String uid = ok(bind(serial, key, session.scanId(), session.access())).path("cmUid").asText();
        var monday = measurement(serial, uid, "monday", 70);
        monday.putAll(Map.of("timestamp", 1733097600000L, "fat", 20, "height", 180, "sex", 0, "age", 60));
        var wednesday = measurement(serial, uid, "wednesday", 69);
        wednesday.put("timestamp", 1733270400000L);
        var tuesday = measurement(serial, uid, "tuesday", 71);
        tuesday.putAll(Map.of("timestamp", 1733184000000L, "muscleKg", 30));
        for (var report : List.of(monday, wednesday, tuesday, tuesday)) {
            code(cm(HttpMethod.POST, "/cm/bodyData", report, serial, key), 200);
        }
        String url = "/api/v1/me/body-summary";
        JsonNode current = ok(get(url, mobile));
        assertThat(current.path("heightCm").asDouble()).isEqualTo(180);
        var me = ok(get("/api/v1/me", mobile));
        assertThat(me.path("heightCm").asDouble()).isEqualTo(180);
        assertThat(me.path("gender").asText()).isEqualTo("male");
        assertThat(me.path("birthYear").asInt()).isEqualTo(1995);
        assertThat(me.has("muscleKg")).isFalse();
        assertThat(me.has("fatPercentage")).isFalse();
        assertThat(current.path("weightKg").asDouble()).isEqualTo(69);
        assertThat(current.path("fatPercentage").asDouble()).isEqualTo(20);
        assertThat(current.path("muscleKg").asDouble()).isEqualTo(30);
        code(cm(HttpMethod.DELETE, "/cm/bodyData/wednesday", null, serial, key), 200);
        code(cm(HttpMethod.POST, "/cm/bodyData", wednesday, serial, key), 410);
        assertThat(ok(get(url, mobile))).isEqualTo(current);
        assertThat(ok(get(url, jwt.signAccess(bob.toString()))).path("weightKg").isNull()).isTrue();
    }

    @Test
    void boundUploadCompetingWithManualEditsRespectsEachFieldTimeAndManualTies() throws Exception {
        String mobile = jwt.signAccess(alice.toString());
        String key = provisionRegistered(serial);
        Session session = signIn(serial, key, mobile);
        String uid = ok(bind(serial, key, session.scanId(), session.access())).path("cmUid").asText();
        String url = "/api/v1/me/body-summary";

        var delayed = measurement(serial, uid, "competing-upload", 69);
        delayed.putAll(Map.of("timestamp", Instant.now().minusSeconds(30).toEpochMilli(),
            "height", 179, "fat", 21.5, "muscleKg", 31.5));
        var pending = transactions.execute(status -> {
            users.updateMe(alice, null, null, null, null, null, new BigDecimal("175"), new BigDecimal("70"), Set.of());
            var upload = CompletableFuture.supplyAsync(() -> cm(HttpMethod.POST, "/cm/bodyData", delayed, serial, key));
            assertCmRequestWaitsForAccountLock();
            return upload;
        });
        code(pending.get(10, TimeUnit.SECONDS), 200);
        var current = ok(get(url, mobile));
        assertThat(current.path("heightCm").asDouble()).isEqualTo(175);
        assertThat(current.path("weightKg").asDouble()).isEqualTo(70);
        assertThat(current.path("fatPercentage").asDouble()).isEqualTo(21.5);
        assertThat(current.path("muscleKg").asDouble()).isEqualTo(31.5);

        // Align the manual fixture to the CM wire format's millisecond precision.
        long saved = db.queryForObject("""
            UPDATE users SET weight_entered_at=date_trunc('milliseconds',weight_entered_at)
            WHERE id=? RETURNING (extract(epoch FROM weight_entered_at)*1000)::bigint
            """, Long.class, alice);
        var tie = measurement(serial, uid, "equal-time", 68);
        tie.put("timestamp", saved);
        code(cm(HttpMethod.POST, "/cm/bodyData", tie, serial, key), 200);
        assertThat(ok(get(url, mobile))).isEqualTo(current);

        var newer = measurement(serial, uid, "newer-weight", 69.25);
        newer.put("timestamp", Instant.now().toEpochMilli());
        code(cm(HttpMethod.POST, "/cm/bodyData", newer, serial, key), 200);
        assertThat(ok(get(url, mobile)).path("weightKg").asDouble()).isEqualTo(69.3);
        ok(call(HttpMethod.PATCH, "/api/v1/me", Map.of("clear", List.of("weightKg")), mobile, null, null));
        var late = measurement(serial, uid, "late-after-clear", 68);
        late.put("timestamp", saved);
        code(cm(HttpMethod.POST, "/cm/bodyData", late, serial, key), 200);
        assertThat(ok(get(url, mobile)).path("weightKg").isNull()).isTrue();
    }

    @Test
    void aDeviceClockAheadOfTheServerDoesNotBlockManualChanges() {
        clearProfile(alice);
        String mobile = jwt.signAccess(alice.toString());
        String key = provisionRegistered(serial);
        Session session = signIn(serial, key, mobile);
        String uid = ok(bind(serial, key, session.scanId(), session.access())).path("cmUid").asText();
        String summary = "/api/v1/me/body-summary";
        var ahead = measurement(serial, uid, "one-minute-ahead", 75);
        ahead.putAll(Map.of("timestamp", Instant.now().plusSeconds(60).toEpochMilli(), "height", 171, "fat", 23));
        code(cm(HttpMethod.POST, "/cm/bodyData", ahead, serial, key), 200);

        var updated = ok(call(HttpMethod.PATCH, "/api/v1/me", Map.of("heightCm", 175.5, "weightKg", 69.2),
            mobile, null, null));
        assertThat(updated.path("heightCm").asDouble()).isEqualTo(175.5);
        assertThat(updated.path("weightKg").asDouble()).isEqualTo(69.2);
        var current = ok(get(summary, mobile));
        assertThat(current.path("fatPercentage").isNull()).isTrue();
        assertThat(ok(get("/api/v1/me/body-measurements", mobile)).path("items").size()).isEqualTo(1);
    }

    @Test
    void onlyValidFieldsOfTimedBoundReportsUpdateTheProfile() {
        clearProfile(alice);
        String mobile = jwt.signAccess(alice.toString());
        String key = provisionRegistered(serial);
        Session session = signIn(serial, key, mobile);
        String uid = ok(bind(serial, key, session.scanId(), session.access())).path("cmUid").asText();
        String url = "/api/v1/me/body-summary";
        var before = ok(get(url, mobile));
        var untimed = measurement(serial, uid, "no-measurement-time", 70);
        untimed.putAll(Map.of("sex", 1, "fat", 23, "height", 169));
        var failed = measurement(serial, uid, "failed-measurement", 0);
        failed.putAll(Map.of("timestamp", 1733097600000L, "sex", 1, "fat", 23, "height", 169));
        var future = measurement(serial, uid, "incorrect-device-clock", 75);
        future.putAll(Map.of("timestamp", Instant.now().plusSeconds(600).toEpochMilli(), "sex", 1, "fat", 23));
        for (var report : List.of(untimed, failed, future)) code(cm(HttpMethod.POST, "/cm/bodyData", report, serial, key), 200);
        assertThat(ok(get(url, mobile))).isEqualTo(before);

        var weightOnly = measurement(serial, uid, "scale-only", 72);
        weightOnly.putAll(Map.of("timestamp", 1733097600000L, "sex", 1, "height", 183));
        code(cm(HttpMethod.POST, "/cm/bodyData", weightOnly, serial, key), 200);
        assertThat(ok(get(url, mobile)).path("weightKg").asDouble()).isEqualTo(72);
        assertThat(ok(get("/api/v1/me", mobile)).path("gender").isNull()).isTrue();
        assertThat(ok(get(url, mobile)).path("heightCm").isNull()).isTrue();

        var partial = measurement(serial, uid, "unsupported-values", 123456);
        partial.putAll(Map.of("timestamp", 1733184000000L, "sex", 8, "age", 27,
            "height", 9999, "fat", 21, "muscleKg", "unavailable"));
        code(cm(HttpMethod.POST, "/cm/bodyData", partial, serial, key), 200);
        var current = ok(get(url, mobile));
        assertThat(current.path("weightKg").asDouble()).isEqualTo(72);
        assertThat(current.path("fatPercentage").asDouble()).isEqualTo(21);
        assertThat(current.path("heightCm").isNull()).isTrue();
        assertThat(current.path("muscleKg").isNull()).isTrue();
        assertThat(ok(get("/api/v1/me", mobile)).path("gender").isNull()).isTrue();

        var complete = measurement(serial, uid, "verified-owner", 72.5);
        complete.putAll(Map.of("timestamp", 1733270400000L, "sex", 0, "age", 27,
            "height", 179.5, "fat", 20, "muscleKg", 31.2));
        code(cm(HttpMethod.POST, "/cm/bodyData", complete, serial, key), 200);
        var me = ok(get("/api/v1/me", mobile));
        assertThat(me.path("gender").asText()).isEqualTo("female");
        assertThat(me.path("birthDate").isNull()).isTrue();
        assertThat(me.path("birthYear").isNull()).isTrue();
        assertThat(ok(get(url, mobile)).path("muscleKg").asDouble()).isEqualTo(31.2);
        ok(call(HttpMethod.PATCH, "/api/v1/me", Map.of("clear", List.of("gender")), mobile, null, null));
        code(cm(HttpMethod.POST, "/cm/bodyData", complete, serial, key), 200);
        assertThat(ok(get("/api/v1/me", mobile)).path("gender").isNull()).isTrue();
        assertThat(ok(get(USER_REPORTS, mobile)).path("total").asInt()).isEqualTo(6);
    }

    @Test
    void registrationPreferencesPersistAcrossSessionsAndRemainEditableAfterSkipping() {
        String first = jwt.signAccess(alice.toString());
        String next = tokens.issue(alice, "phone", "127.0.0.1").accessToken();
        assertThat(ok(get("/api/v1/me", first)).path("fitnessSetup").asText()).isEqualTo("pending");
        ok(call(HttpMethod.PATCH, "/api/v1/me", Map.of("fitnessSetup", "skipped"), first, null, null));
        assertThat(ok(get("/api/v1/me", next)).path("fitnessSetup").asText()).isEqualTo("skipped");
        ok(call(HttpMethod.PATCH, "/api/v1/me", Map.of("sportPreferences", List.of("跑步", "游泳"),
            "habitSessions", 3, "habitMinutes", 45, "weightKg", 68.5), next, null, null));
        var edited = ok(get("/api/v1/me", first));
        assertThat(edited.path("sportPreferences").toString()).isEqualTo("[\"跑步\",\"游泳\"]");
        assertThat(edited.path("habitMinutes").asInt()).isEqualTo(45);
        assertThat(edited.path("habitSessions").asInt()).isEqualTo(3);
        assertThat(edited.path("fitnessSetup").asText()).isEqualTo("skipped");
        String other = jwt.signAccess(bob.toString());
        ok(call(HttpMethod.PATCH, "/api/v1/me", Map.of("heightCm", 178, "fitnessSetup", "saved"), other, null, null));
        assertThat(ok(get("/api/v1/me", other)).path("fitnessSetup").asText()).isEqualTo("saved");
        assertThat(ok(get("/api/v1/me", other)).path("habitSessions").isNull()).isTrue();
    }

    @Test
    void summaryPermissionReachesOtherGymsWithoutOpeningFullReports() {
        UUID firstGym = UUID.randomUUID(), secondGym = UUID.randomUUID(), member = UUID.randomUUID();
        db.update("INSERT INTO gyms(id,org_id,name,code) VALUES(?,?,'甲店',?),(?,?,'乙店',?)",
            firstGym, org, firstGym.toString(), secondGym, org, secondGym.toString());
        db.update("INSERT INTO door_member_profiles(id,org_id,gym_id,user_id,name) VALUES(?,?,?,?,'体测会员')",
            member, org, secondGym, alice);
        String endpoint = "/api/v1/admin/users/body-and-fitness?keyword=" + alice;
        try {
            String mobile = jwt.signAccess(alice.toString());
            String key = provisionRegistered(serial);
            Session session = signIn(serial, key, mobile);
            String uid = ok(bind(serial, key, session.scanId(), session.access())).path("cmUid").asText();
            var measured = measurement(serial, uid, "shared-current-values", 72.5);
            measured.putAll(Map.of("timestamp", Instant.now().toEpochMilli(), "fat", 20.4, "muscleKg", 31.2));
            code(cm(HttpMethod.POST, "/cm/bodyData", measured, serial, key), 200);
            ok(call(HttpMethod.PATCH, "/api/v1/me", Map.of("habitSessions", 3, "habitMinutes", 45), mobile, null, null));
            var current = ok(get("/api/v1/me/body-summary", mobile));
            var scaleProfile = ok(get("/api/v1/me", session.access()));
            assertThat(scaleProfile.has("fatPercentage")).isFalse();
            assertThat(scaleProfile.has("muscleKg")).isFalse();
            assertThat(get("/api/v1/me/body-summary", session.access()).getStatusCode().value()).isEqualTo(403);
            assertThat(get(endpoint, viewer).getStatusCode().value()).isEqualTo(403);
            var actorId = db.queryForObject("SELECT id FROM admin_users WHERE org_id=? AND role='viewer'", UUID.class, org);
            var settings = Map.of("name","分析员","phone","139" + String.format("%08d", Math.floorMod(actorId.hashCode(), 100000000)),
                "role","viewer","orgId",org,"gymId",firstGym,"bodySummaryViewer",true);
            ok(call(HttpMethod.PUT,"/api/v1/admin/system/accounts/" + actorId,settings,platform,null,null));
            var version = db.queryForObject("SELECT session_version FROM admin_users WHERE id=?", Long.class, actorId);
            var reader = jwt.signAdmin(new JwtCodec.AdminPayload(actorId.toString(),"viewer",org.toString(),firstGym.toString(),version));
            var summary = ok(get(endpoint, reader)).get(0);
            assertThat(summary.path("nickname").asText()).isEqualTo("同昵称");
            assertThat(summary.path("id").asText()).isEqualTo(alice.toString());
            for (String field : List.of("heightCm", "weightKg", "fatPercentage", "muscleKg")) {
                assertThat(summary.path(field).decimalValue()).isEqualByComparingTo(current.path(field).decimalValue());
            }
            assertThat(summary.path("habitSessions").asInt()).isEqualTo(3);
            assertThat(summary.path("habitMinutes").asInt()).isEqualTo(45);
            assertThat(get(ADMIN_REPORTS, reader).getStatusCode().value()).isEqualTo(403);
            var revoked = new LinkedHashMap<String,Object>(settings);
            revoked.put("bodySummaryViewer",false);
            ok(call(HttpMethod.PUT,"/api/v1/admin/system/accounts/" + actorId,revoked,platform,null,null));
            assertThat(get(endpoint, reader).getStatusCode().is4xxClientError()).isTrue();
            var newVersion = db.queryForObject("SELECT session_version FROM admin_users WHERE id=?", Long.class, actorId);
            var fresh = jwt.signAdmin(new JwtCodec.AdminPayload(actorId.toString(), "viewer", org.toString(),
                firstGym.toString(), newVersion));
            assertThat(get(endpoint, fresh).getStatusCode().value()).isEqualTo(403);
        } finally {
            db.update("UPDATE admin_users SET gym_id=NULL WHERE org_id=?", org);
            db.update("DELETE FROM door_member_profiles WHERE id=?", member);
            db.update("DELETE FROM gyms WHERE id IN (?,?)", firstGym, secondGym);
        }
    }

    @Test
    void enrollsReportKeysIndependentlyOfOrdinaryDeviceLogin() throws Exception {
        String deviceKey = provision(serial);
        String otherDeviceKey = provision(secondSerial);
        var keys = KeyPairGenerator.getInstance("Ed25519");
        var signingKey = keys.generateKeyPair();
        var replacement = keys.generateKeyPair();
        ObjectNode request = enrollment(serial, REPORT_ORIGIN, signingKey);
        String keyId = request.path("keyId").asText();
        String mobile = jwt.signAccess(alice.toString());

        var ordinary = cm(HttpMethod.POST, "/cm/register", Map.of("accountId", serial), serial, deviceKey);
        code(ordinary, 200);
        assertThat(ordinary.getBody().path("data")).isEqualTo(json.valueToTree(
            Map.of("accountId", serial, "userName", "main", "userType", 0, "userMode", 2)));
        signIn(serial, deviceKey, mobile);

        String qr = sign(report(serial, "enrolled").put("keyId", keyId), signingKey);
        UUID requestId = UUID.randomUUID();
        var unenrolled = call(HttpMethod.POST, IMPORT, Map.of("qrPayload", qr, "saveMode", "SAVE_WEIGHT_ONLY",
            "requestId", requestId), mobile, null, null);
        importError(unenrolled, 403, "REPORT_UNAVAILABLE");
        assertThat(unenrolled.getHeaders().getFirst("X-Request-Id")).isEqualTo(requestId.toString());
        assertThat(unenrolled.getBody().toString()).doesNotContain("KEY_NOT_ENROLLED", serial, keyId);
        assertThat(register(serial, deviceKey, request.deepCopy().put("qrVersion", 2))).isEqualTo(json.valueToTree(
            Map.of("state", "UNSUPPORTED_QR_VERSION", "qrVersion", 2)));
        assertThat(register(serial, deviceKey, request.deepCopy().put("qrVersion", 1.0)).path("state").asText())
            .isEqualTo("UNSUPPORTED_QR_VERSION");
        assertThat(register(serial, deviceKey, request.deepCopy().put("keyId", keyId.toUpperCase())).path("state").asText())
            .isEqualTo("INVALID_KEY");
        assertThat(register(serial, deviceKey, enrollment(serial, "https://other.example.test", signingKey)).path("state").asText())
            .isEqualTo("INVALID_PROOF");
        assertThat(register(serial, deviceKey, enrollment(secondSerial, REPORT_ORIGIN, signingKey)).path("state").asText())
            .isEqualTo("INVALID_PROOF");
        assertThat(register(serial, deviceKey, request.deepCopy().put("proof", request.path("proof").asText() + "="))
            .path("state").asText()).isEqualTo("INVALID_PROOF");
        signIn(serial, deviceKey, mobile);

        // A key that was already provisioned by an administrator can transition without losing its alias.
        assertThat(configureSigningKey(serial, "factory-qa", signingKey, platform).getStatusCode().value()).isEqualTo(204);
        JsonNode active = json.valueToTree(Map.of("state", "ACTIVE", "qrVersion", 1, "keyId", keyId));
        assertThat(register(serial, deviceKey, request)).isEqualTo(active);
        assertThat(register(serial, deviceKey, request)).isEqualTo(active);
        assertThat(register(secondSerial, otherDeviceKey, enrollment(secondSerial, REPORT_ORIGIN, signingKey))
            .path("state").asText()).isEqualTo("KEY_CONFLICT");
        assertThat(register(serial, deviceKey, enrollment(serial, REPORT_ORIGIN, replacement)).path("state").asText())
            .isEqualTo("KEY_CONFLICT");
        assertThat(ok(importReport(qr, "SAVE_WEIGHT_ONLY", mobile)).path("resultType").asText()).isEqualTo("weight_only");
        assertThat(ok(importReport(sign(report(serial, "alias").put("keyId", "factory-qa"), signingKey),
            "SAVE_WEIGHT_ONLY", mobile)).path("resultType").asText()).isEqualTo("weight_only");

        assertThat(call(HttpMethod.DELETE, signingKeyPath(serial), null, platform, null, null).getStatusCode().value()).isEqualTo(204);
        assertThat(register(serial, deviceKey, request).path("state").asText()).isEqualTo("REVOKED");
        importError(importReport(qr, "SAVE_WEIGHT_ONLY", mobile), 403, "REPORT_UNAVAILABLE");
        signIn(serial, deviceKey, mobile);
        var revokedAt = db.queryForObject("SELECT report_signing_revoked_at FROM cm_devices WHERE serial_no = ?",
            java.time.OffsetDateTime.class, serial);
        assertThat(revokedAt).isNotNull();
        assertThat(configureSigningKey(serial, "recovered", replacement, viewer).getStatusCode().value()).isEqualTo(403);
        assertThat(configureSigningKey(serial, "recovered", replacement, platform).getStatusCode().value()).isEqualTo(204);
        assertThat(register(serial, deviceKey, enrollment(serial, REPORT_ORIGIN, replacement)).path("state").asText())
            .isEqualTo("ACTIVE");
        importError(importReport(qr, "SAVE_WEIGHT_ONLY", mobile), 403, "REPORT_UNAVAILABLE");
    }

    @Test
    void concurrentFirstEnrollmentOfTheSameKeyKeepsBothDevicesRegistered() throws Exception {
        String firstKey = provision(serial);
        String secondKey = provision(secondSerial);
        var key = KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
        var firstRequest = enrollment(serial, REPORT_ORIGIN, key);
        var secondRequest = enrollment(secondSerial, REPORT_ORIGIN, key);
        var pending = CompletableFuture.supplyAsync(() -> register(serial, firstKey, firstRequest));
        var other = register(secondSerial, secondKey, secondRequest);
        assertThat(List.of(pending.get(10, TimeUnit.SECONDS).path("state").asText(), other.path("state").asText()))
            .containsExactlyInAnyOrder("ACTIVE", "KEY_CONFLICT");
        String mobile = jwt.signAccess(alice.toString());
        signIn(serial, firstKey, mobile);
        signIn(secondSerial, secondKey, mobile);
    }

    private ObjectNode enrollment(String sn, String origin, KeyPair key) throws Exception {
        byte[] der = key.getPublic().getEncoded();
        String keyId = CmReportSigning.keyId(der);
        String input = "FB-CM-KEY:v1." + base64(origin.getBytes(StandardCharsets.UTF_8)) + "."
            + base64(sn.getBytes(StandardCharsets.UTF_8)) + "." + keyId;
        Signature signer = Signature.getInstance("Ed25519");
        signer.initSign(key.getPrivate());
        signer.update(input.getBytes(StandardCharsets.US_ASCII));
        return json.createObjectNode().put("qrVersion", 1).put("keyId", keyId).put("publicKey", base64(der))
            .put("proof", base64(signer.sign()));
    }

    private JsonNode register(String device, String auth, ObjectNode reportSigning) {
        var reply = cm(HttpMethod.POST, "/cm/register", Map.of("accountId", device, "reportSigning", reportSigning), device, auth);
        code(reply, 200);
        return reply.getBody().path("data").path("reportSigning");
    }

    @Test
    void importsSignedCompositionAndReusesTheArchivedResultAfterProfileOrKeyChanges() throws Exception {
        JsonNode operation = ok(get("/v3/api-docs", null)).path("paths").path(IMPORT).path("post");
        assertThat(operation.path("security").get(0).has("userBearer")).isTrue();
        assertThat(operation.path("requestBody").path("required").asBoolean()).isTrue();
        assertThat(operation.path("responses").has("409")).isTrue();
        assertThat(operation.path("responses").has("422")).isTrue();
        String deviceKey = provisionRegistered(serial);
        var signingKey = KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
        assertThat(configureSigningKey(serial, "qa-1", signingKey, viewer).getStatusCode().value()).isEqualTo(403);
        assertThat(configureSigningKey(serial, "qa-1", signingKey, platform).getStatusCode().value()).isEqualTo(204);
        String mobile = jwt.signAccess(alice.toString());
        ok(call(HttpMethod.PATCH, "/api/v1/me", Map.of("birthDate", "1995-06-15"), mobile, null, null));
        ObjectNode payload = report(serial, "import-full");
        // This instant is June 14 UTC and June 15 in Shanghai, the user's birthday.
        String qr = sign(payload, signingKey);
        var result = importReport(qr, "SAVE_FULL", mobile);
        JsonNode imported = ok(result);
        assertThat(result.getHeaders().getCacheControl()).contains("private", "no-store");
        assertThat(imported.path("alreadyImported").asBoolean()).isFalse();
        assertThat(imported.path("resultType").asText()).isEqualTo("composition");
        String id = imported.path("reportId").asText();
        JsonNode detail = ok(get(USER_REPORTS + "/" + id, mobile));
        assertThat(detail.path("age").asInt()).isEqualTo(30);
        assertThat(detail.path("heightCm").asInt()).isEqualTo(174);
        assertThat(detail.path("summary").path("measurementLocalDate").asText()).isEqualTo("2025-06-15");
        assertThat(detail.path("groups").toString()).contains("bodyFatKgLeftArm");
        var history = ok(get(USER_REPORTS, mobile));
        assertThat(history.path("total").asInt()).isOne();
        assertThat(history.path("items").get(0).path("measurementLocalDate").asText()).isEqualTo("2025-06-15");
        assertThat(get(USER_REPORTS + "/" + id, jwt.signAccess(bob.toString())).getStatusCode().value()).isEqualTo(404);
        JsonNode adminResult = ok(get(ADMIN_REPORTS + "?source=MOBILE_QR_IMPORT&deviceSn=" + serial, platform));
        assertThat(adminResult.path("total").asInt()).isOne();
        assertThat(adminResult.path("items").get(0).path("source").asText()).isEqualTo("MOBILE_QR_IMPORT");
        assertThat(ok(get(ADMIN_REPORTS + "?source=DEVICE_UPLOAD&deviceSn=" + serial, platform)).path("items").isEmpty()).isTrue();
        JsonNode adminDetail = ok(get(ADMIN_REPORTS + "/" + id, platform));
        assertThat(adminDetail.path("cmUid").isNull()).isTrue();
        assertThat(adminDetail.path("deviceData").asText()).doesNotContain("ageAtMeasurement", "measurementLocalDate", "keyId");

        db.update("UPDATE cm_body_measurements SET measurement_local_date = NULL WHERE id = ?", UUID.fromString(id));
        ok(call(HttpMethod.PATCH, "/api/v1/me", Map.of("heightCm", 180), mobile, null, null));
        JsonNode replay = ok(importReport(qr, "SAVE_WEIGHT_ONLY", mobile));
        assertThat(replay.path("reportId").asText()).isEqualTo(id);
        assertThat(replay.path("alreadyImported").asBoolean()).isTrue();
        assertThat(replay.path("resultType").asText()).isEqualTo("composition");
        assertThat(ok(get(USER_REPORTS + "/" + id, mobile)).path("summary").path("measurementLocalDate").asText())
            .isEqualTo("2025-06-15");
        Session deviceSession = signIn(serial, deviceKey, mobile);
        String uid = ok(bind(serial, deviceKey, deviceSession.scanId(), deviceSession.access())).path("cmUid").asText();
        code(cm(HttpMethod.POST, "/cm/bodyData", measurement(serial, uid, "import-full", 68.4), serial, deviceKey), 409);

        var rotated = KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
        assertThat(configureSigningKey(serial, "qa-2", rotated, platform).getStatusCode().value()).isEqualTo(204);
        importError(importReport(qr, "SAVE_FULL", mobile), 403, "REPORT_UNAVAILABLE");
        payload.put("keyId", "qa-2").put("expiresAt", payload.path("expiresAt").asLong() - 1000)
            .put("weightKg", new BigDecimal("68.400"));
        assertThat(ok(importReport(sign(payload, rotated), "SAVE_FULL", mobile)).path("reportId").asText()).isEqualTo(id);
        payload.putObject("metrics").put("fat", 19.1);
        importError(importReport(sign(payload, rotated), "SAVE_FULL", mobile), 409, "REPORT_CONTENT_CONFLICT");
        assertThat(ok(get(USER_REPORTS, mobile)).path("total").asInt()).isOne();
    }

    @Test
    void returnsAllProfileDifferencesAndRedactsTheExplicitWeightOnlyArchive() throws Exception {
        provisionRegistered(serial);
        var key = KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
        assertThat(configureSigningKey(serial, "qa-1", key, platform).getStatusCode().value()).isEqualTo(204);
        String mobile = jwt.signAccess(bob.toString());
        ObjectNode payload = report(serial, "conflict").put("heightCm", 165).put("sourceRole", "LOCAL_PROFILE");
        String qr = sign(payload, key);
        var conflict = importReport(qr, "SAVE_FULL", mobile);
        importError(conflict, 409, "PROFILE_REVIEW_REQUIRED");
        assertThat(conflict.getHeaders().getCacheControl()).contains("no-store");
        JsonNode fields = conflict.getBody().path("conflicts");
        assertThat(fields).hasSize(3);
        assertThat(fields.get(0).path("reason").asText()).isEqualTo("PROFILE_MISSING");
        assertThat(fields.get(1).path("field").asText()).isEqualTo("ageAtMeasurement");
        assertThat(fields.get(2).path("measurementValue").asInt()).isEqualTo(165);
        assertThat(fields.get(2).path("profileValue").asInt()).isEqualTo(175);
        assertThat(fields.get(2).path("reason").asText()).isEqualTo("VALUE_MISMATCH");
        assertThat(ok(get(USER_REPORTS, mobile)).path("total").asInt()).isZero();

        // The day before the birthday must compare as 29, even though both reports are imported later.
        ObjectNode corrected = payload.deepCopy().put("infoId", "birthday-eve").put("heightCm", 175)
            .put("measurementLocalDate", "2025-06-14").put("ageAtMeasurement", 29)
            .put("measuredAt", Instant.parse("2025-06-14T12:30:00Z").toEpochMilli()).put("weightKg", 70);
        ((ObjectNode) corrected.path("metrics")).put("fat", 20.1).put("muscleKg", 31.5);
        ok(call(HttpMethod.PATCH, "/api/v1/me", Map.of("gender", "male", "birthDate", "1995-06-15"), mobile, null, null));
        var beforeImport = ok(get("/api/v1/me/body-summary", mobile));
        assertThat(ok(importReport(sign(corrected, key), "SAVE_FULL", mobile)).path("resultType").asText()).isEqualTo("composition");
        importError(importReport(qr, "SAVE_FULL", mobile), 409, "PROFILE_REVIEW_REQUIRED");
        JsonNode weight = ok(importReport(qr, "SAVE_WEIGHT_ONLY", mobile));
        assertThat(weight.path("resultType").asText()).isEqualTo("weight_only");
        var current = ok(get("/api/v1/me/body-summary", mobile));
        assertThat(current).isEqualTo(beforeImport);
        String id = weight.path("reportId").asText();
        JsonNode detail = ok(get(USER_REPORTS + "/" + id, mobile));
        assertThat(detail.path("summary").path("weightKg").asDouble()).isEqualTo(68.4);
        assertThat(detail.path("summary").path("measurementLocalDate").asText()).isEqualTo("2025-06-15");
        assertThat(detail.path("summary").path("fatPercentage").isNull()).isTrue();
        assertThat(detail.path("heightCm").isNull()).isTrue();
        assertThat(detail.path("sex").isNull()).isTrue();
        assertThat(detail.path("age").isNull()).isTrue();
        assertThat(detail.path("groups").isEmpty()).isTrue();
        JsonNode raw = json.readTree(ok(get(ADMIN_REPORTS + "/" + id, platform)).path("deviceData").asText());
        assertThat(raw.size()).isOne();
        assertThat(raw.path("weightKg").asDouble()).isEqualTo(68.4);
        assertThat(ok(get("/api/v1/me", mobile)).path("heightCm").asInt()).isEqualTo(175);

        payload.put("infoId", "incomplete").remove("metrics");
        importError(importReport(sign(payload, key), "SAVE_FULL", mobile), 422, "REPORT_DATA_INCOMPLETE");
        payload.put("resultType", "weight_only").remove(List.of("ageAtMeasurement", "sex", "heightCm"));
        assertThat(ok(importReport(sign(payload, key), "SAVE_WEIGHT_ONLY", mobile)).path("resultType").asText())
            .isEqualTo("weight_only");
    }

    @Test
    void rejectsUnauthenticatedUnavailableAlteredAndExpiredReports() throws Exception {
        String deviceKey = provisionRegistered(serial);
        var key = KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
        assertThat(configureSigningKey(serial, "qa-1", key, platform).getStatusCode().value()).isEqualTo(204);
        String mobile = jwt.signAccess(alice.toString());
        ObjectNode body = report(serial, "reject");
        String qr = sign(body, key);
        importError(importReport(qr, "SAVE_WEIGHT_ONLY", null), 401, "LOGIN_REQUIRED");
        importError(importReport(qr, "SAVE_WEIGHT_ONLY", signIn(serial, deviceKey, mobile).access()), 403, "REPORT_UNAVAILABLE");
        importError(importReport(qr, "OTHER_MODE", mobile), 400, "INVALID_REPORT_PAYLOAD");
        importError(importReport(qr.replace("v1.", "v2."), "SAVE_WEIGHT_ONLY", mobile), 400, "INVALID_REPORT_PAYLOAD");
        importError(importReport(qr + "A".repeat(CmSignedReport.QR_LIMIT), "SAVE_WEIGHT_ONLY", mobile), 400, "INVALID_REPORT_PAYLOAD");
        importError(importReport(qrPrefix(body.deepCopy().put("weightKg", 70)) + qr.substring(qr.lastIndexOf('.')),
            "SAVE_WEIGHT_ONLY", mobile), 403, "REPORT_UNAVAILABLE");
        importError(importReport(sign(body.deepCopy().put("sourceRole", "FITBEST_MEMBER"), key),
            "SAVE_WEIGHT_ONLY", mobile), 403, "REPORT_UNAVAILABLE");
        importError(importReport(sign(body.deepCopy().put("deviceSn", secondSerial), key),
            "SAVE_WEIGHT_ONLY", mobile), 403, "REPORT_UNAVAILABLE");
        provision(secondSerial);
        assertThat(configureSigningKey(secondSerial, "qa-1", key, platform).getStatusCode().value()).isEqualTo(409);
        importError(importReport(sign(body.deepCopy().put("heightCm", 220.1), key), "SAVE_WEIGHT_ONLY", mobile),
            400, "INVALID_REPORT_PAYLOAD");
        importError(importReport(sign(body.deepCopy().put("measurementLocalDate", "2025-06-16"), key),
            "SAVE_WEIGHT_ONLY", mobile), 400, "INVALID_REPORT_PAYLOAD");
        ObjectNode expired = body.deepCopy().put("issuedAt", Instant.now().minusSeconds(3600).toEpochMilli())
            .put("expiresAt", Instant.now().minusSeconds(1).toEpochMilli());
        importError(importReport(sign(expired, key), "SAVE_WEIGHT_ONLY", mobile), 410, "REPORT_CODE_EXPIRED");
        assertThat(call(HttpMethod.DELETE, signingKeyPath(serial), null, platform, null, null).getStatusCode().value()).isEqualTo(204);
        importError(importReport(qr, "SAVE_WEIGHT_ONLY", mobile), 403, "REPORT_UNAVAILABLE");
        assertThat(configureSigningKey(serial, "qa-1", key, platform).getStatusCode().value()).isEqualTo(204);
        assertThat(call(HttpMethod.DELETE, "/api/v1/admin/cm-devices/" + serial, null, platform, null, null)
            .getStatusCode().value()).isEqualTo(204);
        importError(importReport(qr, "SAVE_WEIGHT_ONLY", mobile), 403, "REPORT_UNAVAILABLE");
        assertThat(ok(get(USER_REPORTS, mobile)).path("total").asInt()).isZero();
    }

    @Test
    void oneAccountWinsAConcurrentClaimAndDeletedReportsStayDeleted() throws Exception {
        String deviceKey = provisionRegistered(serial);
        var key = KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
        assertThat(configureSigningKey(serial, "qa-1", key, platform).getStatusCode().value()).isEqualTo(204);
        ObjectNode body = report(serial, "race");
        String qr = sign(body, key);
        String phoneA = jwt.signAccess(alice.toString());
        String phoneB = jwt.signAccess(bob.toString());
        var first = CompletableFuture.supplyAsync(() -> importReport(qr, "SAVE_WEIGHT_ONLY", phoneA));
        var second = importReport(qr, "SAVE_WEIGHT_ONLY", phoneB);
        var results = List.of(first.get(10, TimeUnit.SECONDS), second);
        assertThat(results.stream().map(result -> result.getStatusCode().value())).containsExactlyInAnyOrder(200, 409);
        boolean aliceWon = results.get(0).getStatusCode().is2xxSuccessful();
        String winner = aliceWon ? phoneA : phoneB;
        String loser = aliceWon ? phoneB : phoneA;
        var rejection = results.get(aliceWon ? 1 : 0);
        importError(rejection, 409, "REPORT_ALREADY_CLAIMED");
        assertThat(rejection.getBody().has("conflicts")).isFalse();
        assertThat(rejection.getBody().has("reportId")).isFalse();
        String id = ok(results.get(aliceWon ? 0 : 1)).path("reportId").asText();
        assertThat(get(USER_REPORTS + "/" + id, loser).getStatusCode().value()).isEqualTo(404);
        assertThat(get(USER_REPORTS + "/" + id, winner).getStatusCode().value()).isEqualTo(200);

        code(cm(HttpMethod.DELETE, "/cm/bodyData/race,before-import", null, serial, deviceKey), 200);
        importError(importReport(qr, "SAVE_WEIGHT_ONLY", winner), 410, "REPORT_DELETED");
        importError(importReport(sign(body.put("infoId", "before-import"), key), "SAVE_WEIGHT_ONLY", winner),
            410, "REPORT_DELETED");
        assertThat(get(USER_REPORTS + "/" + id, winner).getStatusCode().value()).isEqualTo(404);
    }

    private ObjectNode report(String device, String infoId) {
        Instant now = Instant.now();
        ObjectNode report = json.createObjectNode().put("kind", "CM_REPORT").put("version", 1).put("deviceSn", device)
            .put("infoId", infoId).put("keyId", "qa-1").put("sourceRole", "GUEST").put("resultType", "composition")
            .put("measuredAt", Instant.parse("2025-06-14T16:30:00Z").toEpochMilli()).put("measurementLocalDate", "2025-06-15")
            .put("issuedAt", now.minusSeconds(1).toEpochMilli()).put("expiresAt", now.plusSeconds(3600).toEpochMilli())
            .put("sex", 1).put("ageAtMeasurement", 30).put("heightCm", 174).put("weightKg", 68.4);
        report.putObject("metrics").put("fat", 18.2).put("bmi", 22.3).put("bodyFatKgLeftArm", 0.8).put("heartRate", 62);
        return report;
    }

    private String qrPrefix(ObjectNode report) throws Exception {
        return "FB-CM-REPORT:v1." + base64(json.writeValueAsBytes(report));
    }

    private String sign(ObjectNode report, KeyPair key) throws Exception {
        String signed = qrPrefix(report);
        Signature signer = Signature.getInstance("Ed25519");
        signer.initSign(key.getPrivate());
        signer.update(signed.getBytes(StandardCharsets.US_ASCII));
        return signed + "." + base64(signer.sign());
    }

    private static String base64(byte[] bytes) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private static String signingKeyPath(String device) {
        return "/api/v1/admin/cm-devices/" + device + "/report-signing-key";
    }

    private ResponseEntity<JsonNode> configureSigningKey(String device, String keyId, KeyPair key, String admin) {
        return call(HttpMethod.PUT, signingKeyPath(device), Map.of("keyId", keyId, "publicKey", base64(key.getPublic().getEncoded())),
            admin, null, null);
    }

    private ResponseEntity<JsonNode> importReport(String qr, String mode, String access) {
        return call(HttpMethod.POST, IMPORT, Map.of("qrPayload", qr, "saveMode", mode, "requestId", UUID.randomUUID()),
            access, null, null);
    }

    private static void importError(ResponseEntity<JsonNode> response, int status, String code) {
        assertThat(response.getStatusCode().value()).as(String.valueOf(response.getBody())).isEqualTo(status);
        assertThat(response.getBody().path("code").asText()).isEqualTo(code);
        assertThat(response.getBody().path("message").asText()).isNotBlank();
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

    private String provisionRegistered(String device) {
        String key = provision(device);
        code(cm(HttpMethod.POST, "/cm/register", Map.of("accountId", device), device, key), 200);
        return key;
    }

    private void clearProfile(UUID user) {
        db.update("UPDATE users SET gender = NULL, birth_year = NULL, birth_date = NULL, height_cm = NULL WHERE id = ?", user);
    }

    private ResponseEntity<JsonNode> fill(Session session, String key, Map<String, Object> fields) {
        var body = new LinkedHashMap<String, Object>(Map.of("deviceSn", serial, "scanId", session.scanId()));
        body.putAll(fields);
        return call(HttpMethod.PATCH, PROFILE, body, session.access(), null, key);
    }

    private void assertCmRequestWaitsForAccountLock() {
        int blocker = db.queryForObject("SELECT pg_backend_pid()", Integer.class);
        boolean waiting = CompletableFuture.supplyAsync(() -> {
            long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
            while (System.nanoTime() < deadline) {
                if (Boolean.TRUE.equals(db.queryForObject("""
                    SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE ? = ANY(pg_blocking_pids(pid)))
                    """, Boolean.class, blocker))) return true;
                java.util.concurrent.locks.LockSupport.parkNanos(TimeUnit.MILLISECONDS.toNanos(25));
            }
            return false;
        }).join();
        assertThat(waiting).as("CM request waits for the mobile profile transaction").isTrue();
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

    private static void nativeError(ResponseEntity<JsonNode> response, int code) {
        assertThat(response.getStatusCode().value()).as(String.valueOf(response.getBody())).isEqualTo(code);
        assertThat(response.getBody().path("code").asInt()).isEqualTo(code);
        assertThat(response.getBody().path("message").asText()).isNotBlank();
        assertThat(response.getBody().has("data")).isFalse();
    }

    private static JsonNode ok(ResponseEntity<JsonNode> response) {
        assertThat(response.getStatusCode().value()).as(String.valueOf(response.getBody())).isEqualTo(200);
        assertThat(response.getBody()).isNotNull();
        return response.getBody();
    }
}
