package com.ifitbest.server.module.cm;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.ifitbest.server.common.auth.JwtCodec;
import com.ifitbest.server.common.util.Times;
import com.ifitbest.server.module.auth.TokenService;
import com.ifitbest.server.module.user.UsersService;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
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
        monday.putAll(Map.of("timestamp", 1733097600000L, "fat", 20, "height", 180));
        var wednesday = measurement(serial, uid, "wednesday", 69);
        wednesday.put("timestamp", 1733270400000L);
        var tuesday = measurement(serial, uid, "tuesday", 71);
        tuesday.putAll(Map.of("timestamp", 1733184000000L, "muscleKg", 30));
        for (var report : List.of(monday, wednesday, tuesday, tuesday)) {
            code(cm(HttpMethod.POST, "/cm/bodyData", report, serial, key), 200);
        }
        String url = "/api/v1/me/body-summary";
        JsonNode current = ok(get(url, mobile));
        assertThat(current.path("heightCm").asDouble()).isEqualTo(174.5);
        assertThat(current.path("weightKg").asDouble()).isEqualTo(69);
        assertThat(current.path("fatPercentage").asDouble()).isEqualTo(20);
        assertThat(current.path("muscleKg").asDouble()).isEqualTo(30);
        code(cm(HttpMethod.DELETE, "/cm/bodyData/wednesday", null, serial, key), 200);
        code(cm(HttpMethod.POST, "/cm/bodyData", wednesday, serial, key), 200);
        assertThat(ok(get(url, mobile)).path("weightKg").asDouble()).isEqualTo(71);
        assertThat(ok(get(url, jwt.signAccess(bob.toString()))).path("weightKg").isNull()).isTrue();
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
        String endpoint = "/api/v1/admin/member-body-summaries?keyword=" + member;
        try {
            assertThat(get(endpoint, viewer).getStatusCode().value()).isEqualTo(403);
            var actorId = db.queryForObject("SELECT id FROM admin_users WHERE org_id=? AND role='viewer'", UUID.class, org);
            var settings = Map.of("name","分析员","phone","139" + String.format("%08d", Math.floorMod(actorId.hashCode(), 100000000)),
                "role","viewer","orgId",org,"gymId",firstGym,"bodySummaryViewer",true);
            ok(call(HttpMethod.PUT,"/api/v1/admin/system/accounts/" + actorId,settings,platform,null,null));
            var version = db.queryForObject("SELECT session_version FROM admin_users WHERE id=?", Long.class, actorId);
            var reader = jwt.signAdmin(new JwtCodec.AdminPayload(actorId.toString(),"viewer",org.toString(),firstGym.toString(),version));
            var summary = ok(get(endpoint, reader)).get(0);
            assertThat(summary.path("name").asText()).isEqualTo("体测会员");
            assertThat(summary.path("heightCm").asDouble()).isEqualTo(174.5);
            assertThat(get(ADMIN_REPORTS, reader).getStatusCode().value()).isEqualTo(403);
            var revoked = new LinkedHashMap<String,Object>(settings);
            revoked.put("bodySummaryViewer",false);
            ok(call(HttpMethod.PUT,"/api/v1/admin/system/accounts/" + actorId,revoked,platform,null,null));
            assertThat(get(endpoint, reader).getStatusCode().is4xxClientError()).isTrue();
        } finally {
            db.update("UPDATE admin_users SET gym_id=NULL WHERE org_id=?", org);
            db.update("DELETE FROM door_member_profiles WHERE id=?", member);
            db.update("DELETE FROM gyms WHERE id IN (?,?)", firstGym, secondGym);
        }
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
