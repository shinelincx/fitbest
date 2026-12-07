package com.ifitbest.server.module.dooraccess;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.doThrow;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import javax.imageio.ImageIO;
import javax.crypto.Cipher;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.ifitbest.server.common.auth.JwtCodec;
import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.util.LinkedMultiValueMap;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@EnabledIfEnvironmentVariable(named = "FITBEST_SYNC_PG_URL", matches = ".+")
@EnabledIfEnvironmentVariable(named = "FITBEST_FEEDBACK_REDIS_URL", matches = ".+")
class DoorAccessPostgresTest {
    private static final UUID ORG = UUID.randomUUID();
    private static final UUID GYM = UUID.randomUUID();
    private static final UUID OTHER_GYM = UUID.randomUUID();
    private static final String PHONE = "13900000887";
    private static final String APP_NO = "__UNI__TEST01";
    private static final FakeCloud FAKE = new FakeCloud();

    @DynamicPropertySource
    static void configuration(DynamicPropertyRegistry properties) {
        properties.add("spring.datasource.url", () -> System.getenv("FITBEST_SYNC_PG_URL"));
        properties.add("spring.datasource.username", () -> System.getenv("FITBEST_SYNC_PG_USER"));
        properties.add("spring.datasource.password", () -> System.getenv("FITBEST_SYNC_PG_PASSWORD"));
        properties.add("spring.data.redis.url", () -> System.getenv("FITBEST_FEEDBACK_REDIS_URL"));
        properties.add("server.address", () -> "127.0.0.1");
        properties.add("FITBEST_DOOR_ACCESS_ENABLED", () -> "true");
        properties.add("FITBEST_DOOR_ACCESS_SYNC_MS", () -> "3600000");
        properties.add("FITBEST_RESERVATION_MONITOR_MS", () -> "3600000");
        properties.add("FITBEST_HIKIOT_API_BASE", FAKE::baseUrl);
        properties.add("FITBEST_HIKIOT_ENCRYPTED", () -> "true");
        properties.add("FITBEST_HIKIOT_APP_KEY", () -> "test-key");
        properties.add("FITBEST_HIKIOT_APP_NO", () -> APP_NO);
        properties.add("FITBEST_HIKIOT_APP_SECRET", () -> Base64.getEncoder().encodeToString(FAKE.keys.getPrivate().getEncoded()));
        properties.add("FITBEST_HIKIOT_CONFIG_KEY", () -> Base64.getEncoder().encodeToString(new byte[32]));
        properties.add("FITBEST_HIKIOT_DEVELOPER_TOKEN", () -> "test-developer");
        properties.add("FITBEST_DOOR_ACCESS_PUBLIC_ORIGIN", () -> "https://door.example");
        properties.add("FITBEST_DOOR_ACCESS_PHOTO_KEY", () -> "local-test-key-not-for-production-00");
        properties.add("FITBEST_DOOR_ACCESS_SITES", () -> """
            {"%s":{"orgId":"%s","authTeamNo":"TEAM-TEST","departmentNo":"DEPT-TEST","deviceSerial":"PILOT-TEST","managed":true}}
            """.formatted(GYM, ORG));
    }

    @Autowired JdbcTemplate db;
    @Autowired TestRestTemplate http;
    @Autowired JwtCodec jwt;
    @Autowired DoorAccessSync sync;
    @Autowired DoorAccessSettings settings;
    @Autowired DoorAccessPhotos photos;
    @Autowired StoreReservationEvents events;
    @MockitoBean DoorAccessPhotoObjects objects;
    @MockitoSpyBean DoorFaceQuality faceQuality;

    @AfterAll
    static void stopFake() {
        FAKE.server.stop(0);
    }

    @Test
    void reservationMessageHistoryIsPrivateAndSearchable() throws Exception {
        UUID org = UUID.randomUUID();
        UUID operator = UUID.randomUUID();
        UUID scopedOperator = UUID.randomUUID();
        UUID user = UUID.randomUUID();
        UUID other = UUID.randomUUID();
        UUID reservation = UUID.randomUUID();
        UUID old = UUID.randomUUID();
        String phone = testPhone(user);
        String inbox = "/api/v1/me/notifications";
        String records = "/api/v1/admin/notifications";
        var json = new ObjectMapper();
        db.update("INSERT INTO orgs(id,name,code) VALUES (?,'消息验收',?)", org, org.toString());
        db.update("INSERT INTO users(id,nickname,updated_at) VALUES (?,'消息接收账号',now()), (?,'另一位接收账号',now())", user, other);
        try {
            String platform = admin(operator, org, "super", null, testPhone(operator));
            String scoped = admin(scopedOperator, org, "org_admin", null, testPhone(scopedOperator));
            String userToken = jwt.signAccess(user.toString());
            String otherToken = jwt.signAccess(other.toString());
            db.update("INSERT INTO user_identities(id,user_id,type,identifier,verified_at) VALUES (?,?,'phone',?,now())",
                UUID.randomUUID(), user, phone);
            db.update("""
                INSERT INTO notifications(id,user_id,type,title,body,created_at,read_at)
                VALUES (?,?,'store_reservation','历史通知','历史内容','2026-01-01 23:59:59','2026-01-02 00:00:00')
                """, old, user);
            Instant beforeSend = db.queryForObject("SELECT now()", java.sql.Timestamp.class).toInstant()
                .truncatedTo(java.time.temporal.ChronoUnit.MILLIS);
            StoreReservations.notifyUser(db, user, reservation, "预约已取消", "场地临时关闭");
            StoreReservations.notifyUser(db, other, reservation, "他人预约取消", "他人消息正文");

            var first = json.readTree(call(HttpMethod.GET, inbox + "?page=1&limit=1", userToken, null).getBody());
            var newest = first.path("items").get(0);
            String id = newest.path("id").asText();
            assertThat(Instant.parse(newest.path("createdAt").asText()))
                .isBetween(beforeSend, db.queryForObject("SELECT now()", java.sql.Timestamp.class).toInstant());
            assertThat(newest.path("link").asText()).endsWith("?reservation=" + reservation);
            assertThat(first.path("hasMore").asBoolean()).isTrue();
            var second = json.readTree(call(HttpMethod.GET, inbox + "?page=2&limit=1", userToken, null).getBody());
            assertThat(second.path("items").get(0).path("id").asText()).isEqualTo(old.toString());
            assertThat(second.path("items").get(0).path("readAt").asText()).startsWith("2026-01-02T00:00");
            assertThat(second.path("hasMore").asBoolean()).isFalse();
            assertThat(call(HttpMethod.GET, inbox + "/" + id, otherToken, null).getStatusCode().value()).isEqualTo(404);
            assertThat(call(HttpMethod.POST, inbox + "/" + id + "/read", otherToken, null).getStatusCode().value()).isEqualTo(404);
            assertThat(call(HttpMethod.GET, inbox + "/" + id, userToken, null).getHeaders().getCacheControl()).isEqualTo("no-store");
            assertThat(call(HttpMethod.GET, inbox + "/unread-count", userToken, null).getBody()).contains("\"unreadCount\":1");

            assertThat(call(HttpMethod.GET, records, scoped, null).getStatusCode().value()).isEqualTo(403);
            assertThat(call(HttpMethod.GET, records + "/" + id, scoped, null).getStatusCode().value()).isEqualTo(403);
            var query = records + "?keyword=临时关闭&recipient=" + phone + "&type=store_reservation&read=false";
            var search = json.readTree(call(HttpMethod.GET, query, platform, null).getBody());
            assertThat(search.path("total").asInt()).isEqualTo(1);
            assertThat(search.path("items").get(0).path("id").asText()).isEqualTo(id);
            var masked = call(HttpMethod.GET, records + "/" + id, platform, null);
            assertThat(masked.getBody()).contains("场地临时关闭", com.ifitbest.server.common.util.Masks.phone(phone)).doesNotContain(phone);
            assertThat(call(HttpMethod.GET, records + "?recipient=" + user + "&from=2026-01-01&to=2026-01-01&read=true",
                platform, null).getBody()).contains(old.toString()).doesNotContain(id);

            assertThat(call(HttpMethod.POST, inbox + "/" + id + "/read", userToken, null).getStatusCode().value()).isEqualTo(200);
            String readDetail = call(HttpMethod.GET, inbox + "/" + id, userToken, null).getBody();
            assertThat(json.readTree(readDetail).path("readAt").isTextual()).isTrue();
            assertThat(call(HttpMethod.POST, inbox + "/" + id + "/read", userToken, null).getStatusCode().value()).isEqualTo(200);
            assertThat(call(HttpMethod.GET, inbox + "/" + id, userToken, null).getBody()).isEqualTo(readDetail);
            assertThat(call(HttpMethod.GET, query, platform, null).getBody()).contains("\"total\":0");

            StoreReservations.notifyUser(db, user, reservation, "另一条待阅读的预约消息", "仍未阅读");
            assertThat(call(HttpMethod.POST, inbox + "/read-all", userToken, null).getStatusCode().value()).isEqualTo(200);
            assertThat(call(HttpMethod.GET, inbox + "/unread-count", userToken, null).getBody()).contains("\"unreadCount\":0");
            assertThat(call(HttpMethod.GET, inbox + "/unread-count", otherToken, null).getBody()).contains("\"unreadCount\":1");
            StoreReservations.notifyUser(db, user, reservation, "标记之后到达", "新消息");
            assertThat(call(HttpMethod.GET, inbox + "/unread-count", userToken, null).getBody()).contains("\"unreadCount\":1");
        } finally {
            db.update("DELETE FROM users WHERE id IN (?,?)", user, other);
            db.update("DELETE FROM admin_users WHERE org_id = ?", org);
            db.update("DELETE FROM orgs WHERE id = ?", org);
        }
    }

    @Test
    void staffCanRecordACardBeforeLinkingAVerifiedTrainingAccount() throws Exception {
        UUID org = UUID.randomUUID();
        UUID gym = UUID.randomUUID();
        UUID actor = UUID.randomUUID();
        UUID user = UUID.randomUUID();
        db.update("INSERT INTO orgs(id,name,code) VALUES (?, '会员验收', ?)", org, org.toString());
        db.update("INSERT INTO gyms(id,org_id,name,code) VALUES (?,?,'会员试点',?)", gym, org, gym.toString());
        db.update("INSERT INTO users(id,nickname,updated_at,sport_preferences,habit_sessions,habit_minutes) "
            + "VALUES (?, '训练昵称',now(),ARRAY['跑步','游泳'],3,45)", user);
        db.update("""
            INSERT INTO user_identities(id,user_id,type,identifier,verified_at) VALUES (?,?,'phone',?,now())
            """, UUID.randomUUID(), user, testPhone(user));
        String token = admin(actor, org, "org_admin", null, testPhone(actor));
        String path = "/api/v1/admin/door-access/gyms/" + gym + "/members";
        var response = call(HttpMethod.POST, path, token, Map.of("name", "会员姓名", "cardNo", "000042", "contactPhone", "021-12345678"));
        assertThat(response.getStatusCode().is2xxSuccessful()).isTrue();
        JsonNode profile = new ObjectMapper().readTree(response.getBody());
        assertThat(profile.path("card_no").asText()).isEqualTo("000042");
        assertThat(profile.path("user_id").isNull()).isTrue();

        String accountSearch = "/api/v1/admin/door-access/user-options";
        var nameFilter = Map.of("gymId", gym, "nickname", "训练昵");
        assertThat(call(HttpMethod.POST, accountSearch, token, nameFilter).getBody()).doesNotContain(user.toString());
        assertThat(call(HttpMethod.PUT, path + "/" + profile.path("id").asText(), token,
            Map.of("name", "会员姓名", "cardNo", "000042", "accountId", user)).getStatusCode().value()).isEqualTo(404);
        var exact = call(HttpMethod.POST, accountSearch, token, Map.of("gymId", gym, "phone", testPhone(user)));
        assertThat(exact.getStatusCode().value()).isEqualTo(200);
        assertThat(exact.getHeaders().getCacheControl()).isEqualTo("no-store");
        assertThat(exact.getBody()).contains(user.toString(), "训练昵称", "****").doesNotContain(testPhone(user));

        var linked = call(HttpMethod.PUT, path + "/" + profile.path("id").asText(), token,
            Map.of("name", "会员姓名", "cardNo", "000042", "phone", testPhone(user), "accountId", user));
        assertThat(linked.getStatusCode().is2xxSuccessful()).isTrue();
        JsonNode associated = new ObjectMapper().readTree(linked.getBody());
        assertThat(associated.path("user_id").asText()).isEqualTo(user.toString());
        assertThat(associated.path("name").asText()).isEqualTo("会员姓名");
        assertThat(associated.path("contact_phone").asText()).isEqualTo("021-12345678");
        assertThat(associated.path("sport_preferences").asText()).isEqualTo("跑步、游泳");
        assertThat(associated.path("habit_sessions").asInt()).isEqualTo(3);
        assertThat(associated.path("habit_minutes").asInt()).isEqualTo(45);
        assertThat(associated.has("weightKg")).isFalse();

        var visible = call(HttpMethod.POST, accountSearch, token, nameFilter);
        assertThat(visible.getStatusCode().value()).isEqualTo(200);
        assertThat(visible.getBody()).contains(user.toString()).doesNotContain(testPhone(user));

        var duplicate = call(HttpMethod.POST, path, token, Map.of("name", "另一会员", "cardNo", "000043", "phone", testPhone(user), "accountId", user));
        assertThat(duplicate.getStatusCode().value()).isEqualTo(409);

        var portrait = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(140, 140, BufferedImage.TYPE_INT_RGB), "png", portrait);
        byte[] original = portrait.toByteArray();
        doReturn(new DoorFaceQuality.Result(true, List.of())).when(faceQuality).assess(any(byte[].class));
        var form = new LinkedMultiValueMap<String, Object>();
        form.add("photo", new ByteArrayResource(original) {
            @Override public String getFilename() { return "staff-portrait.png"; }
        });
        form.add("consent", "true");
        HttpHeaders adminHeaders = headers(token);
        adminHeaders.setContentType(MediaType.MULTIPART_FORM_DATA);
        String profilePhoto = path + "/" + profile.path("id").asText() + "/face";
        var multipart = new HttpEntity<>(form, adminHeaders);
        String uploadedFace = receipt(http.exchange(profilePhoto, HttpMethod.POST, multipart, String.class));
        doReturn(original).when(objects).read(DoorAccessPhotoObjects.PREFIX + uploadedFace);
        var preview = http.exchange(profilePhoto, HttpMethod.GET, new HttpEntity<>(headers(token)), byte[].class);
        assertThat(preview.getStatusCode().value()).isEqualTo(200);
        assertThat(preview.getHeaders().getContentType()).isEqualTo(MediaType.IMAGE_JPEG);
        assertThat(call(HttpMethod.GET, "/api/v1/me/door-access", jwt.signAccess(user.toString()), null).getBody())
            .contains(uploadedFace);
        assertThat(db.queryForObject("SELECT count(*) FROM door_access_grants WHERE user_id=?", Integer.class, user)).isZero();

        UUID anotherOrg = UUID.randomUUID();
        db.update("INSERT INTO orgs(id,name,code) VALUES (?,'另一组织',?)", anotherOrg, anotherOrg.toString());
        db.update("INSERT INTO door_access_members(org_id,user_id) VALUES (?,?)", anotherOrg, user);
        assertThat(http.exchange(profilePhoto, HttpMethod.POST, multipart, String.class).getStatusCode().value()).isEqualTo(403);
        assertThat(call(HttpMethod.GET, "/api/v1/me/door-access", jwt.signAccess(user.toString()), null).getBody())
            .contains(uploadedFace);
    }

    @Test
    void currentPhotoIsPrivateAndFailedReplacementKeepsThePreviousOriginal() throws Exception {
        UUID user = UUID.randomUUID();
        UUID other = UUID.randomUUID();
        for (UUID identity : List.of(user, other)) {
            db.update("INSERT INTO users(id,nickname,updated_at) VALUES (?,'照片验收',now())", identity);
            db.update("INSERT INTO user_identities(id,user_id,type,identifier,verified_at) VALUES (?,?,'phone',?,now())",
                UUID.randomUUID(), identity, testPhone(identity));
        }
        var saved = new java.util.concurrent.ConcurrentHashMap<String, byte[]>();
        doReturn(new DoorFaceQuality.Result(true, List.of())).when(faceQuality).assess(any(byte[].class));
        doAnswer(call -> saved.put(call.getArgument(0), call.getArgument(1))).when(objects).put(anyString(), any(byte[].class));
        doAnswer(call -> saved.get(call.getArgument(0))).when(objects).read(anyString());
        doAnswer(call -> saved.remove(call.getArgument(0))).when(objects).delete(anyString());

        String token = jwt.signAccess(user.toString());
        var first = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(140, 140, BufferedImage.TYPE_INT_RGB), "png", first);
        byte[] original = first.toByteArray();
        String id = receipt(submit(token, "face", null, original, true));
        assertThat(saved.values()).anySatisfy(value -> assertThat(value).containsExactly(original));
        String path = "/api/v1/me/door-access/face/";
        assertThat(call(HttpMethod.GET, path + id, token, null).getBody()).contains("image");
        assertThat(call(HttpMethod.GET, path + id, jwt.signAccess(other.toString()), null).getStatusCode().value()).isEqualTo(404);

        doThrow(new IllegalStateException("模拟存储故障")).when(objects).put(anyString(), any(byte[].class));
        assertThat(submit(token, "face", null, original, true).getStatusCode().value()).isEqualTo(503);
        assertThat(call(HttpMethod.GET, path + id, token, null).getStatusCode().is2xxSuccessful()).isTrue();

        doAnswer(call -> saved.put(call.getArgument(0), call.getArgument(1))).when(objects).put(anyString(), any(byte[].class));
        String replacement = receipt(submit(token, "face", null, original, true));
        assertThat(replacement).isNotEqualTo(id);
        assertThat(call(HttpMethod.GET, path + id, token, null).getStatusCode().value()).isEqualTo(404);
        photos.cleanupOriginals();
        assertThat(saved.keySet()).containsExactly(DoorAccessPhotoObjects.PREFIX + replacement);

        assertThat(call(HttpMethod.DELETE, "/api/v1/me/door-access/face", token, null).getStatusCode().value()).isEqualTo(204);
        assertThat(call(HttpMethod.GET, path + replacement, token, null).getStatusCode().value()).isEqualTo(404);
        photos.cleanupOriginals();
        assertThat(saved).isEmpty();
    }

    @Test
    void aNewGymDefaultsClosedAndDoesNotAcceptUnverifiedDevices() throws Exception {
        UUID org = UUID.randomUUID();
        UUID gym = UUID.randomUUID();
        UUID actor = UUID.randomUUID();
        db.update("INSERT INTO orgs(id,name,code) VALUES (?, '预约测试', ?)", org, org.toString());
        db.update("INSERT INTO gyms(id,org_id,name,code) VALUES (?,?,'预约试点',?)", gym, org, gym.toString());
        String token = admin(actor, org, "super", null, testPhone(actor));
        String path = "/api/v1/admin/store-reservations/gyms/" + gym;

        var initial = call(HttpMethod.GET, path, token, null);
        assertThat(initial.getStatusCode().value()).isEqualTo(200);
        var config = new ObjectMapper().readTree(initial.getBody());
        assertThat(config.path("enabled").asBoolean()).isFalse();
        assertThat(config.path("daysAhead").asInt()).isEqualTo(7);
        assertThat(config.path("cutoffMinutes").isNull()).isTrue();

        var unsupported = call(HttpMethod.PUT, path, token, Map.of(
            "enabled", true, "deviceId", UUID.randomUUID(), "daysAhead", 7, "cutoffMinutes", 15,
            "earlyMinutes", 0, "weekly", List.of(Map.of("day", 1, "start", "18:00", "end", "19:00", "capacity", 2)),
            "exceptions", List.of()));
        assertThat(unsupported.getStatusCode().value()).isEqualTo(409);
    }

    @Test
    void independentlySavedReservationSectionsPreservePreviouslySavedValues() throws Exception {
        UUID org = UUID.randomUUID();
        UUID gym = UUID.randomUUID();
        UUID actor = UUID.randomUUID();
        db.update("INSERT INTO orgs(id,name,code) VALUES (?, '预约配置验收', ?)", org, org.toString());
        db.update("INSERT INTO gyms(id,org_id,name,code) VALUES (?,?,'预约配置门店',?)", gym, org, gym.toString());
        String token = admin(actor, org, "org_admin", null, testPhone(actor));
        String path = "/api/v1/admin/store-reservations/gyms/" + gym;
        var weekly = List.of(Map.of("day", 1, "start", "18:00", "end", "19:00", "capacity", 2));
        var exceptions = List.of(Map.of("date", "2026-12-24", "periods", List.of()));
        assertThat(call(HttpMethod.PUT, path + "?section=schedule", token, Map.of("weekly", weekly))
            .getStatusCode().value()).isEqualTo(200);
        assertThat(call(HttpMethod.PUT, path + "?section=exceptions", token, Map.of("exceptions", exceptions))
            .getStatusCode().value()).isEqualTo(200);
        var response = call(HttpMethod.PUT, path + "?section=rules", token,
            Map.of("enabled", false, "daysAhead", 14, "cutoffMinutes", 45, "earlyMinutes", 0, "weekly", List.of()));
        assertThat(response.getStatusCode().value()).withFailMessage(response.getBody()).isEqualTo(200);
        var rule = new ObjectMapper().readTree(response.getBody());
        assertThat(rule.path("cutoffMinutes").asInt()).isEqualTo(45);
        assertThat(rule.path("weekly").get(0).path("capacity").asInt()).isEqualTo(2);
        assertThat(rule.path("exceptions").get(0).path("date").asText()).isEqualTo("2026-12-24");
    }

    @Test
    void businessHoursHolidayCalendarAndDateOverridesShareTheSchedule() throws Exception {
        UUID org = UUID.randomUUID(), gym = UUID.randomUUID(), actor = UUID.randomUUID();
        db.update("INSERT INTO orgs(id,name,code) VALUES (?,'排班例外验收',?)", org, org.toString());
        db.update("INSERT INTO gyms(id,org_id,name,code,timezone) VALUES (?,?,'排班例外门店',?,'Asia/Shanghai')",
            gym, org, gym.toString());
        String token = admin(actor, org, "org_admin", null, testPhone(actor));
        String path = "/api/v1/admin/store-reservations/gyms/" + gym;
        String datePath = path + "/date-exception/";
        var mapper = new ObjectMapper();
        var regular = Map.of("day", 1, "start", "10:00", "end", "11:00", "capacity", 3);
        var early = Map.of("day", 1, "start", "07:00", "end", "08:00", "capacity", 2);
        assertThat(call(HttpMethod.PUT, path + "?section=schedule", token,
            Map.of("weekly", List.of(regular, early), "closedOnHolidays", true)).getStatusCode().value()).isEqualTo(200);
        var rule = call(HttpMethod.PUT, path + "?section=rules", token,
            Map.of("enabled", false, "daysAhead", 14, "cutoffMinutes", 0, "earlyMinutes", 0,
                "businessStart", "09:30", "businessEnd", "22:00"));
        assertThat(rule.getStatusCode().value()).as(rule.getBody()).isEqualTo(200);
        assertThat(mapper.readTree(rule.getBody()).path("closedOnHolidays").asBoolean()).isTrue();
        assertThat(mapper.readTree(rule.getBody()).path("weekly")).hasSize(2);
        var qingming = mapper.readTree(call(HttpMethod.GET, path + "/schedule?week=2027-04-05", token, null).getBody());
        assertThat(qingming.path("holidays").get(0).asText()).isEqualTo("2027-04-05");
        assertThat(qingming.path("slots")).hasSize(1);
        assertThat(qingming.path("slots").get(0).path("state").asText()).isEqualTo("closed");
        for (var date : List.of("2027-02-05", "2027-02-08", "2027-05-02", "2027-06-09", "2027-09-15")) {
            assertThat(mapper.readTree(call(HttpMethod.GET, datePath + date, token, null).getBody())
                .path("holiday").asBoolean()).as(date).isTrue();
        }
        var target = datePath + "2027-05-03";
        var baseline = mapper.readTree(call(HttpMethod.GET, target, token, null).getBody());
        assertThat(baseline.path("configured").asBoolean()).isFalse();
        assertThat(baseline.path("holiday").asBoolean()).isFalse();
        assertThat(baseline.path("periods")).hasSize(1);
        assertThat(baseline.path("periods").get(0).path("capacity").asInt()).isEqualTo(3);
        assertThat(call(HttpMethod.PUT, target, token, Map.of("periods", List.of(early)))
            .getStatusCode().value()).isEqualTo(400);
        var periods = List.of(Map.of("start", "10:15", "end", "11:15", "capacity", 5, "enabled", false),
            Map.of("start", "12:00", "end", "13:00", "capacity", 9, "enabled", true));
        assertThat(call(HttpMethod.PUT, target, token, Map.of("closed", false, "periods", periods))
            .getStatusCode().value()).isEqualTo(200);
        var edited = mapper.readTree(call(HttpMethod.GET, target, token, null).getBody());
        assertThat(edited.path("configured").asBoolean()).isTrue();
        assertThat(edited.path("periods").get(0).path("start").asText()).startsWith("10:15");
        assertThat(edited.path("periods").get(0).path("enabled").asBoolean()).isFalse();
        assertThat(edited.path("periods").get(1).path("capacity").asInt()).isEqualTo(9);
        assertThat(call(HttpMethod.PUT, target, token, Map.of("closed", true, "periods", periods))
            .getStatusCode().value()).isEqualTo(200);
        var closed = mapper.readTree(call(HttpMethod.GET, target, token, null).getBody());
        assertThat(closed.path("closed").asBoolean()).isTrue();
        assertThat(closed.path("periods")).hasSize(2);
        assertThat(call(HttpMethod.PUT, datePath + "2027-05-04", token, Map.of("closed", true, "periods", List.of()))
            .getStatusCode().value()).isEqualTo(200);
        var restored = call(HttpMethod.DELETE, target, token, null);
        assertThat(restored.getStatusCode().value()).as(restored.getBody()).isEqualTo(200);
        assertThat(mapper.readTree(restored.getBody()).path("exceptions").get(0).path("date").asText()).isEqualTo("2027-05-04");
        assertThat(mapper.readTree(call(HttpMethod.GET, target, token, null).getBody())).isEqualTo(baseline);

        assertThat(call(HttpMethod.PUT, path + "?section=rules", token,
            Map.of("enabled", false, "daysAhead", 14, "cutoffMinutes", 0, "earlyMinutes", 0,
                "businessStart", "22:00", "businessEnd", "02:00")).getStatusCode().value()).isEqualTo(200);
        var overnight = List.of(Map.of("day", 7, "start", "23:00", "end", "01:00", "capacity", 4),
            Map.of("day", 1, "start", "01:00", "end", "02:00", "capacity", 5));
        assertThat(call(HttpMethod.PUT, path + "?section=schedule", token, Map.of("weekly", overnight))
            .getStatusCode().value()).isEqualTo(200);
        var sunday = mapper.readTree(call(HttpMethod.GET, path + "/schedule?week=2027-03-29", token, null).getBody());
        assertThat(sunday.path("slots")).hasSize(2);
        assertThat(sunday.path("slots").get(0).path("state").asText()).isEqualTo("closed");
        assertThat(sunday.path("slots").get(1).path("state").asText()).isEqualTo("closed");
    }

    @Test
    void independentlySavedAssetRecordsPreserveRelatedFieldsAndIdentity() throws Exception {
        UUID org = UUID.randomUUID();
        UUID actor = UUID.randomUUID();
        UUID model = UUID.randomUUID();
        db.update("INSERT INTO orgs(id,name,code) VALUES (?, '资产配置验收', ?)", org, org.toString());
        db.update("INSERT INTO machine_models(id,org_id,type,model) VALUES (?,?,'treadmill','独立配置型号')", model, org);
        String token = admin(actor, org, "org_admin", null, testPhone(actor));
        assetCommand(token, "modelSpecs", Map.of("model", model, "months", 24,
            "parameters", Map.of("load", "140"), "attachments", List.of()));
        assertThat(db.queryForObject("SELECT prefix FROM asset_model_specs WHERE model_id=?", String.class, model)).isNull();
        String prefix = "MT-" + model.toString().substring(0, 8);
        assetCommand(token, "modelSerial", Map.of("model", model, "prefix", prefix, "template", "{model}-{seq}", "digits", 5));
        assertThat(db.queryForObject("SELECT warranty_months FROM asset_model_specs WHERE model_id=?", Integer.class, model)).isEqualTo(24);
        assetCommand(token, "modelSpecs", Map.of("model", model, "months", 18,
            "parameters", Map.of("load", "135"), "attachments", List.of()));
        assertThat(db.queryForObject("SELECT prefix FROM asset_model_specs WHERE model_id=?", String.class, model)).isEqualTo(prefix);

        UUID dealer = UUID.fromString(assetCommand(token, "dealerProfile", Map.of("factory", org, "name", "原渠道",
            "region", "华南", "tier", "一级", "qualification", "核验通过")));
        assetCommand(token, "dealerCredit", Map.of("dealer", dealer, "credit", "28000", "term", 30));
        assetCommand(token, "dealerProfile", Map.of("dealer", dealer, "factory", org, "name", "更名渠道",
            "region", "华东", "tier", "一级", "qualification", "已复核"));
        assertThat(db.queryForObject("SELECT credit_limit::int FROM asset_dealers WHERE id=?", Integer.class, dealer)).isEqualTo(28000);
        assertThat(db.queryForObject("SELECT name FROM asset_dealers WHERE id=?", String.class, dealer)).isEqualTo("更名渠道");

        assetCommand(token, "grant", Map.of("kind", "production", "target", org, "member", actor));
        var context = call(HttpMethod.GET, "/api/v1/admin/assets/context", token, null);
        assertThat(context.getStatusCode().value()).withFailMessage(context.getBody()).isEqualTo(200);
        assertThat(new ObjectMapper().readTree(context.getBody()).path("grants").get(0).path("member").asText())
            .isEqualTo(actor.toString());
    }

    private String assetCommand(String token, String action, Map<String, Object> body) throws IOException {
        var headers = headers(token);
        headers.set("Idempotency-Key", UUID.randomUUID().toString());
        var result = http.exchange("/api/v1/admin/assets/actions/" + action, HttpMethod.POST,
            new HttpEntity<>(body, headers), String.class);
        return receipt(result);
    }

    @Test
    void ongoingReservationUsesMultipleEntrancesAndTimedClosureKeepsVerifiedAdmission() throws Exception {
        UUID org=UUID.randomUUID(), gym=UUID.randomUUID(), front=UUID.randomUUID(), side=UUID.randomUUID();
        UUID actor=UUID.randomUUID(), user=UUID.randomUUID();
        String team="T-"+org, sideSerial="D-"+side;
        db.update("INSERT INTO orgs(id,name,code) VALUES (?,'多入口测试',?)",org,org.toString());
        db.update("INSERT INTO gyms(id,org_id,name,code,timezone) VALUES (?,?,'多入口门店',?,'UTC')",gym,org,gym.toString());
        db.update("INSERT INTO door_access_teams(org_id,auth_team_no,department_no,enabled) VALUES (?,?,'DEP',true)",org,team);
        for (UUID device : List.of(front,side)) {
            db.update("""
                INSERT INTO door_access_devices(id,org_id,gym_id,auth_team_no,serial,name,enabled,managed)
                VALUES(?,?,?,?,?,?,true,true)
                """,device,org,gym,team,"D-"+device,device.equals(front) ? "正门" : "侧门");
        }
        try {
            String platform=admin(actor,org,"super",null,testPhone(actor));
            settings.save(new DoorAccessSettings.Credentials("test-key",
                Base64.getEncoder().encodeToString(FAKE.keys.getPrivate().getEncoded()),"test-developer",true,true,APP_NO),true);
            String config="/api/v1/admin/store-reservations/gyms/"+gym;
            String token=reservationUser(org,user);
            var now=java.time.OffsetDateTime.now(java.time.ZoneOffset.UTC).truncatedTo(java.time.temporal.ChronoUnit.MINUTES);
            var start=now.minusMinutes(5);
            var end=now.plusMinutes(45);
            var rule=Map.of("enabled",true,"deviceIds",List.of(front,side),"daysAhead",7,"cutoffMinutes",0,"earlyMinutes",0,
                "weekly",List.of(Map.of("day",start.getDayOfWeek().getValue(),"start",start.toLocalTime().toString(),
                    "end",end.toLocalTime().toString(),"capacity",3)), "exceptions",List.of());
            assertThat(call(HttpMethod.PUT,config,platform,rule).getStatusCode().value()).isEqualTo(200);
            var mapper=new ObjectMapper();
            String availabilityPath = "/api/v1/me/store-reservations/gyms/"+gym+"/slots";
            String dateConfig = config + "/date-exception/" + start.toLocalDate();
            var off = Map.of("start", start.toLocalTime().toString(), "end", end.toLocalTime().toString(),
                "capacity", 3, "enabled", false);
            assertThat(call(HttpMethod.PUT, dateConfig, platform, Map.of("closed", false, "periods", List.of(off)))
                .getStatusCode().value()).isEqualTo(200);
            assertThat(mapper.readTree(call(HttpMethod.GET, availabilityPath, token, null).getBody()).path("slots"))
                .noneMatch(slot -> java.time.OffsetDateTime.parse(slot.path("startsAt").asText()).isEqual(start));
            assertThat(call(HttpMethod.POST, "/api/v1/me/store-reservations", token,
                Map.of("gymId",gym,"startsAt",start.toString(),"endsAt",end.toString(),"benefitId",UUID.randomUUID(),"quotedAmount",1))
                .getStatusCode().value()).isEqualTo(409);
            assertThat(call(HttpMethod.DELETE, dateConfig, platform, null).getStatusCode().value()).isEqualTo(200);
            var slots=mapper.readTree(call(HttpMethod.GET,availabilityPath,token,null).getBody()).path("slots");
            assertThat(slots).anySatisfy(slot -> {
                assertThat(java.time.OffsetDateTime.parse(slot.path("startsAt").asText())).isEqualTo(start);
                assertThat(java.time.OffsetDateTime.parse(slot.path("cutoffAt").asText())).isEqualTo(end);
            });
            String userBookings="/api/v1/me/store-reservations";
            var reservation=call(HttpMethod.POST,userBookings,token,Map.of("gymId",gym,"startsAt",start.toString(),
                "endsAt",end.toString(),"benefitId",visitCard(org,gym,user),"quotedAmount",1));
            assertThat(reservation.getStatusCode().value()).as(reservation.getBody()).isEqualTo(200);
            UUID id=UUID.fromString(mapper.readTree(reservation.getBody()).path("id").asText());
            assertThat(db.queryForList("SELECT device_id FROM door_access_grants WHERE reservation_id=?",UUID.class,id))
                .containsExactlyInAnyOrder(front,side);
            assertThat(mapper.readTree(call(HttpMethod.GET,userBookings,token,null).getBody())).hasSize(1);
            var schedule = config+"/schedule?week="+start.toLocalDate();
            db.update("""
                INSERT INTO store_reservations(id,user_id,gym_id,device_id,starts_at,ends_at,opens_at,timezone,cutoff_minutes,state)
                SELECT ?,user_id,gym_id,device_id,starts_at,ends_at,opens_at,timezone,cutoff_minutes,'cancelled'
                FROM store_reservations WHERE id=?
                """,UUID.randomUUID(),id);
            assertThat(mapper.readTree(call(HttpMethod.GET,schedule,platform,null).getBody()).path("slots")).anySatisfy(item -> {
                assertThat(java.time.OffsetDateTime.parse(item.path("start").asText())).isEqualTo(start);
                assertThat(item.path("booked").asInt()).isEqualTo(1);
                assertThat(item.path("remaining").asInt()).isEqualTo(2);
            });
            db.update("UPDATE door_access_members SET remote_team=?,remote_person='PERSON-TEST' WHERE org_id=? AND user_id=?",
                team,org,user);
            FAKE.reservationEvents.set(List.of(Map.of("personNo","PERSON-TEST","deviceSerial",sideSerial,
                "accessType",4,"authResult",1,"originId","side-entry","gmtCreate",now.minusMinutes(1).toString())));
            events.monitor();
            assertThat(db.queryForObject("SELECT entry_reference FROM store_reservations WHERE id=?",String.class,id))
                .isEqualTo("side-entry");
            assertThat(call(HttpMethod.GET,userBookings+"/"+id,token,null).getBody()).contains("\"billing_state\":\"settled\"");
            var from=now.plusMinutes(15).toLocalDateTime();
            var until=now.plusMinutes(25).toLocalDateTime();
            assertThat(call(HttpMethod.GET,config+"/closure?start="+from+"&end="+until,platform,null).getBody()).contains(id.toString());
            assertThat(call(HttpMethod.POST,config+"/closure",platform,Map.of("start",from.toString(),"end",until.toString(),"reason","临时维护"))
                .getStatusCode().value()).isEqualTo(200);
            assertThat(mapper.readTree(call(HttpMethod.GET,schedule,platform,null).getBody()).path("slots")).anySatisfy(item -> {
                assertThat(java.time.OffsetDateTime.parse(item.path("start").asText())).isEqualTo(start);
                assertThat(item.path("state").asText()).isEqualTo("closed");
                assertThat(item.path("booked").asInt()).isEqualTo(1);
                assertThat(item.path("remaining").asInt()).isZero();
            });
            assertThat(call(HttpMethod.GET,userBookings+"/"+id,token,null).getBody()).contains("\"state\":\"confirmed\"","\"billing_state\":\"settled\"");
            assertThat(call(HttpMethod.PUT,config+"?section=rules",platform,Map.of("enabled",true,"deviceIds",List.of(side),
                "daysAhead",7,"cutoffMinutes",1500,"earlyMinutes",0)).getStatusCode().value()).isEqualTo(200);
            assertThat(db.queryForObject("SELECT count(*) FROM door_access_grants WHERE reservation_id=?",Integer.class,id)).isEqualTo(2);
        } finally {
            FAKE.reservationEvents.set(List.of());
            db.update("DELETE FROM door_access_application WHERE id=1");
            clearReservationFixture(org,gym);
        }
    }

    @Test
    void concurrentRequestsReserveOnlyOneSeatAndCancellationReturnsIt() throws Exception {
        UUID org = UUID.randomUUID();
        UUID gym = UUID.randomUUID();
        UUID device = UUID.randomUUID();
        UUID actor = UUID.randomUUID();
        db.update("INSERT INTO orgs(id,name,code) VALUES (?, '预约测试', ?)", org, org.toString());
        db.update("INSERT INTO gyms(id,org_id,name,code,timezone) VALUES (?,?,'预约试点',?,'UTC')", gym, org, gym.toString());
        String team = "T-" + org;
        db.update("INSERT INTO door_access_teams(org_id,auth_team_no,department_no,enabled) VALUES (?,?,'DEP',true)", org, team);
        db.update("""
            INSERT INTO door_access_devices(id,org_id,gym_id,auth_team_no,serial,name,enabled,managed)
            VALUES(?,?,?,?,?,'正门',true,true)
            """, device, org, gym, team, "D-" + device);

        try {
            String platform = admin(actor, org, "super", null, testPhone(actor));
            settings.save(new DoorAccessSettings.Credentials("test-key",
                Base64.getEncoder().encodeToString(FAKE.keys.getPrivate().getEncoded()), "test-developer", true, true, APP_NO), true);
            String configPath = "/api/v1/admin/store-reservations/gyms/" + gym;
            var tomorrow = java.time.LocalDate.now(java.time.ZoneOffset.UTC).plusDays(1);
            var start = tomorrow.atTime(18, 0).atOffset(java.time.ZoneOffset.UTC);
            assertThat(call(HttpMethod.PUT, configPath, platform, Map.of(
                "enabled", true, "deviceId", device, "daysAhead", 7, "cutoffMinutes", 15,
                "earlyMinutes", 0, "weekly", List.of(Map.of("day", tomorrow.getDayOfWeek().getValue(),
                    "start", "18:00", "end", "19:00", "capacity", 1),
                    Map.of("day", tomorrow.getDayOfWeek().getValue(),"start","13:00","end","14:00","capacity",1),
                    Map.of("day", tomorrow.getDayOfWeek().getValue(),"start","15:00","end","16:00","capacity",1)), "exceptions", List.of()))
                .getStatusCode().value()).isEqualTo(200);

            checkLastVisitAndLockedPrice(org, gym, start, platform);
            UUID firstUser = UUID.randomUUID(), secondUser = UUID.randomUUID();
            String first = reservationUser(org, firstUser);
            String second = reservationUser(org, secondUser);
            String root = "/api/v1/me/store-reservations";
            var body = Map.of("gymId", gym, "startsAt", start.toString(), "endsAt", start.plusHours(1).toString());
            assertThat(call(HttpMethod.POST, root, first, body).getStatusCode().value())
                .as("verified phone and a door credential alone do not confer an admission entitlement").isEqualTo(409);
            var firstOrder = new java.util.HashMap<String,Object>(body);
            firstOrder.put("benefitId", visitCard(org,gym,firstUser));
            firstOrder.put("quotedAmount", 1);
            var secondOrder = new java.util.HashMap<String,Object>(body);
            secondOrder.put("benefitId", visitCard(org,gym,secondUser));
            secondOrder.put("quotedAmount", 1);
            var a = java.util.concurrent.CompletableFuture.supplyAsync(() -> call(HttpMethod.POST, root, first, firstOrder));
            var b = java.util.concurrent.CompletableFuture.supplyAsync(() -> call(HttpMethod.POST, root, second, secondOrder));
            assertThat(List.of(a.join().getStatusCode().value(), b.join().getStatusCode().value())).containsExactlyInAnyOrder(200, 409);
            boolean firstWon = a.join().getStatusCode().is2xxSuccessful();
            String winner = firstWon ? first : second;
            String loser = firstWon ? second : first;
            var confirmed = new ObjectMapper().readTree(firstWon ? a.join().getBody() : b.join().getBody());
            String id = confirmed.path("id").asText();
            assertThat(call(HttpMethod.GET,root+"/"+id,winner,null).getBody()).contains(id);
            assertThat(call(HttpMethod.GET,root+"/"+id,loser,null).getStatusCode().value()).isEqualTo(404);
            var duplicate = call(HttpMethod.POST, root, winner, firstWon ? firstOrder : secondOrder);
            assertThat(new ObjectMapper().readTree(duplicate.getBody()).path("id").asText()).isEqualTo(id);
            UUID replacement = visitCard(org,gym,firstWon ? firstUser : secondUser);
            var otherCard = new java.util.HashMap<String,Object>(firstWon ? firstOrder : secondOrder);
            otherCard.put("benefitId",replacement);
            assertThat(call(HttpMethod.POST,root,winner,otherCard).getStatusCode().value()).isEqualTo(409);
            String swap = root + "/" + id + "/change-card";
            UUID winnerId = firstWon ? firstUser : secondUser;
            UUID winnerMember = db.queryForObject("SELECT id FROM door_member_profiles WHERE org_id=? AND user_id=?",UUID.class,org,winnerId);
            String status = "/api/v1/admin/door-access/gyms/" + gym + "/members/" + winnerMember + "/status";
            assertThat(call(HttpMethod.PUT,status,platform,Map.of("enabled",false)).getStatusCode().value()).isEqualTo(200);
            var slots = call(HttpMethod.GET,root+"/gyms/"+gym+"/slots",winner,null);
            assertThat(new ObjectMapper().readTree(slots.getBody()).path("eligibility").asText()).isEqualTo("member_disabled");
            assertThat(call(HttpMethod.POST,root,winner,firstWon ? firstOrder : secondOrder).getStatusCode().value()).isEqualTo(409);
            assertThat(call(HttpMethod.GET,root+"/"+id+"/cards",winner,null).getStatusCode().value()).isEqualTo(409);
            assertThat(call(HttpMethod.POST,swap,winner,Map.of("benefitId",replacement,"quotedAmount",1)).getStatusCode().value()).isEqualTo(409);
            assertThat(call(HttpMethod.POST,root+"/"+id+"/cancel",winner,null).getStatusCode().value()).isEqualTo(409);
            assertThat(call(HttpMethod.POST,root+"/"+id+"/billing-confirmation",winner,Map.of("confirmed",true)).getStatusCode().value()).isEqualTo(409);
            var retained = new ObjectMapper().readTree(call(HttpMethod.GET,root+"/"+id,winner,null).getBody());
            assertThat(retained.path("state").asText()).isEqualTo("confirmed");
            assertThat(retained.path("member_disabled").asBoolean()).isTrue();
            assertThat(call(HttpMethod.PUT,status,platform,Map.of("enabled",true)).getStatusCode().value()).isEqualTo(200);
            var wrongQuote = call(HttpMethod.POST, swap, winner, Map.of("benefitId", replacement, "quotedAmount", 2));
            assertThat(wrongQuote.getStatusCode().value()).as("failed swap retains original hold").isEqualTo(409);
            assertThat(db.queryForObject("SELECT held FROM membership_benefits WHERE id=?", Integer.class,
                (firstWon ? firstOrder : secondOrder).get("benefitId"))).isOne();
            var changed = call(HttpMethod.POST, swap, winner, Map.of("benefitId", replacement, "quotedAmount", 1));
            assertThat(new ObjectMapper().readTree(changed.getBody()).path("benefit_id").asText()).isEqualTo(replacement.toString());
            assertThat(call(HttpMethod.POST, root + "/" + id + "/cancel", loser, null).getStatusCode().value()).isEqualTo(404);
            var cancelled = call(HttpMethod.POST, root + "/" + id + "/cancel", winner, null);
            assertThat(cancelled.getStatusCode().value()).isEqualTo(200);
            assertThat(new ObjectMapper().readTree(cancelled.getBody()).path("state").asText()).isEqualTo("cancelled");
            var next = call(HttpMethod.POST, root, loser, firstWon ? secondOrder : firstOrder);
            assertThat(next.getStatusCode().value()).isEqualTo(200);
            UUID lateId = UUID.fromString(new ObjectMapper().readTree(next.getBody()).path("id").asText());
            var lateStart = start.minusDays(5);
            db.update("UPDATE store_reservations SET starts_at=?,opens_at=?,ends_at=? WHERE id=?",
                lateStart,lateStart,lateStart.plusHours(1),lateId);
            events.monitor();
            String adminPath = "/api/v1/admin/store-reservations/" + lateId;
            UUID staffId = UUID.randomUUID();
            String staff = admin(staffId, org, "gym_admin", gym, testPhone(staffId));
            assertThat(call(HttpMethod.POST, adminPath + "/billing-evidence", staff, Map.of("evidence","补传的当次入场凭据",
                "occurredAt",lateStart.plusMinutes(3).toString())).getStatusCode().value()).isEqualTo(200);
            assertThat(call(HttpMethod.POST, adminPath + "/billing-review", staff, Map.of("approved",true)).getStatusCode().value()).isEqualTo(403);
            assertThat(call(HttpMethod.POST, adminPath + "/billing-review", platform, Map.of("approved",true)).getStatusCode().value()).isEqualTo(200);
            assertThat(db.queryForObject("SELECT count(*) FROM membership_entries WHERE operation_id=?", Integer.class, lateId)).isZero();
            String confirmation = root + "/" + lateId + "/billing-confirmation";
            assertThat(call(HttpMethod.POST, confirmation, winner, Map.of("confirmed", true)).getStatusCode().value()).isEqualTo(404);
            for (int attempt = 0; attempt < 2; attempt++) {
                var result = call(HttpMethod.POST, confirmation, loser, Map.of("confirmed", true));
                assertThat(new ObjectMapper().readTree(result.getBody()).path("review_state").asText()).isEqualTo("settled");
            }
            assertThat(db.queryForObject("SELECT count(*) FROM membership_entries WHERE operation_id=?", Integer.class, lateId)).isOne();
        } finally {
            db.update("DELETE FROM door_access_application WHERE id=1");
            clearReservationFixture(org, gym);
        }
    }


    @Test
    void temporaryDoorUserRequiresDeviceVerificationAndUsesANativeTimePlan() throws Exception {
        UUID org = UUID.randomUUID(), gym = UUID.randomUUID(), device = UUID.randomUUID();
        UUID operator = UUID.randomUUID(), user = UUID.randomUUID();
        String serial = "D-" + device, team = "T-" + org, door = serial + "-3";
        db.update("INSERT INTO orgs(id,name,code) VALUES (?, '临时门禁测试', ?)", org, org.toString());
        db.update("INSERT INTO gyms(id,org_id,name,code,timezone) VALUES (?,?,'试点',?,'UTC')", gym, org, gym.toString());
        db.update("INSERT INTO door_access_teams(org_id,auth_team_no,department_no) VALUES (?,?,'DEP')", org, team);
        db.update("""
            INSERT INTO door_access_devices(id,org_id,gym_id,auth_team_no,serial,name,enabled,managed)
            VALUES(?,?,?,?,?,'正门',true,true)
            """, device, org, gym, team, serial);
        db.update("INSERT INTO door_access_points(id,device_id,door_no,channel_no,name) VALUES (?,?,3,1,'临时入口')",
            UUID.randomUUID(), device);
        FAKE.requiredGroupDoor.set(door);
        try {
            String platform = admin(operator, org, "super", null, testPhone(operator));
            db.update("INSERT INTO users(id,nickname,updated_at) VALUES (?,'临时门禁账号',now())", user);
            db.update("INSERT INTO user_identities(id,user_id,type,identifier,verified_at) VALUES (?,?,'phone',?,now())",
                UUID.randomUUID(), user, testPhone(user));
            settings.save(new DoorAccessSettings.Credentials("test-key",
                Base64.getEncoder().encodeToString(FAKE.keys.getPrivate().getEncoded()), "test-developer", true, true, APP_NO), true);
            var form = new LinkedMultiValueMap<String, Object>();
            form.add("gymId", gym.toString());
            form.add("userId", user.toString());
            form.add("phone", testPhone(user));
            form.add("deviceIds", device.toString());
            form.add("cardNo", "000735");
            var multipart = headers(platform);
            multipart.setContentType(MediaType.MULTIPART_FORM_DATA);
            String usersPath = "/api/v1/admin/door-access/users";
            assertThat(http.exchange(usersPath, HttpMethod.POST, new HttpEntity<>(form, multipart), String.class)
                .getStatusCode().value()).isEqualTo(200);
            var start = java.time.LocalDate.now(java.time.ZoneOffset.UTC).plusDays(1).atTime(10, 0);
            String endpoint = "/api/v1/admin/door-access/temporary-grants";
            var input = new java.util.HashMap<String, Object>(Map.of(
                "gymId", gym, "userId", user, "deviceId", device, "mode", "once",
                "startsAt", start.toString(), "endsAt", start.plusHours(1).toString()));
            assertThat(call(HttpMethod.POST, endpoint, platform, input).getStatusCode().value()).isEqualTo(400);
            input.put("mode", "window");
            assertThat(call(HttpMethod.POST, endpoint, platform, input).getStatusCode().value()).isEqualTo(409);
            db.update("""
                INSERT INTO store_reservation_device_checks(device_id,evidence,min_lead_minutes,team,timezone,gym_id,app_revision)
                SELECT d.id,'独立时间段授权测试',5,d.auth_team_no,s.timezone,s.id,?
                FROM door_access_devices d JOIN gyms s ON s.id=d.gym_id WHERE d.id=?
                """,settings.application().revision(),device);
            var grant = UUID.fromString(receipt(call(HttpMethod.POST, endpoint, platform, input)));
            assertThat(call(HttpMethod.POST, endpoint, platform, input).getStatusCode().value()).isEqualTo(409);
            stepTarget(user, grant);
            var group = FAKE.reservationGroup.get();
            assertThat(group.path("timePlanId").isNumber()).isTrue();
            assertThat(group.path("devices").path(0).path("id").asText()).isEqualTo(door);
            var period = FAKE.holiday.get().path("holidayList").path(0).path("periodList").path(0);
            assertThat(period.path("startTime").asText()).isEqualTo("10:00:00");
            assertThat(period.path("endTime").asText()).isEqualTo("11:00:00");
            var list = call(HttpMethod.GET, "/api/v1/admin/door-access/users?deviceId=" + device, platform, null);
            assertThat(list.getStatusCode().value()).isEqualTo(200);
            assertThat(list.getHeaders().getCacheControl()).isEqualTo("no-store");
            assertThat(list.getBody()).contains(grant.toString(), "window", "••••0735").doesNotContain(testPhone(user), "000735");
        } finally {
            FAKE.requiredGroupDoor.set(null);
            FAKE.reservationGroup.set(null);
            FAKE.credentials.clear();
            FAKE.issues.clear();
            db.update("DELETE FROM door_access_application WHERE id=1");
            clearReservationFixture(org, gym);
        }
    }

    @Test
    void appliesTheVerifiedTimePlanAndRejectsCancellationAfterEntry() throws Exception {
        UUID org = UUID.randomUUID();
        UUID gym = UUID.randomUUID();
        UUID device = UUID.randomUUID();
        UUID actor = UUID.randomUUID();
        String serial = "D-" + device;
        String doorSerial = serial + "-3";
        String team = "T-" + org;
        db.update("INSERT INTO orgs(id,name,code) VALUES (?, '预约门禁测试', ?)", org, org.toString());
        db.update("INSERT INTO gyms(id,org_id,name,code,timezone) VALUES (?,?,'试点',?,'UTC')", gym, org, gym.toString());
        db.update("INSERT INTO door_access_teams(org_id,auth_team_no,department_no) VALUES (?,?,'DEP')", org, team);
        db.update("""
            INSERT INTO door_access_devices(id,org_id,gym_id,auth_team_no,serial,name,enabled,managed)
            VALUES(?,?,?,?,?,'正门',true,true)
            """, device, org, gym, team, serial);
        db.update("INSERT INTO door_access_points(id,device_id,door_no,channel_no,name) VALUES (?,?,3,1,'预约入口')",
            UUID.randomUUID(), device);
        FAKE.requiredGroupDoor.set(doorSerial);
        try {
            String platform = admin(actor, org, "super", null, testPhone(actor));
            settings.save(new DoorAccessSettings.Credentials("test-key",
                Base64.getEncoder().encodeToString(FAKE.keys.getPrivate().getEncoded()), "test-developer", true, true, APP_NO), true);
            var configPath = "/api/v1/admin/store-reservations/gyms/" + gym;
            var tomorrow = java.time.LocalDate.now(java.time.ZoneOffset.UTC).plusDays(1);
            var start = tomorrow.atTime(18, 0).atOffset(java.time.ZoneOffset.UTC);
            assertThat(call(HttpMethod.PUT, configPath, platform, Map.of(
                "enabled", true, "deviceId", device, "daysAhead", 7, "cutoffMinutes", 15, "earlyMinutes", 10,
                "weekly", List.of(Map.of("day", tomorrow.getDayOfWeek().getValue(), "start", "18:00", "end", "19:00", "capacity", 1)),
                "exceptions", List.of())).getStatusCode().value()).isEqualTo(200);
            UUID user = UUID.randomUUID();
            db.update("INSERT INTO users(id,nickname,updated_at) VALUES (?,'预约账号',now())", user);
            db.update("INSERT INTO user_identities(id,user_id,type,identifier,verified_at) VALUES (?,?,'phone',?,now())",
                UUID.randomUUID(), user, testPhone(user));
            String token = jwt.signAccess(user.toString());
            assertThat(call(HttpMethod.POST, "/api/v1/admin/door-access/gyms/" + gym + "/members", platform,
                Map.of("name", "预约会员", "cardNo", "000735", "phone", testPhone(user), "accountId", user)).getStatusCode().value()).isEqualTo(200);
            var root = "/api/v1/me/store-reservations";
            boolean browser = "true".equals(System.getenv("FITBEST_MEMBERSHIP_BROWSER"));
            Map<String, Object> browserFixture = Map.of();
            String id;
            if (browser) {
                UUID office = UUID.randomUUID();
                browserFixture = Map.of("api", http.getRootUri().replace("localhost","127.0.0.1"), "gym",gym,"org",org,
                    "actor",office,"adminToken",admin(office,org,"org_admin",null,testPhone(office)),"memberToken",token);
                membershipBrowser("issue", browserFixture);
                id = db.queryForObject("SELECT id FROM store_reservations WHERE gym_id=? AND user_id=?", UUID.class,gym,user).toString();
                step(user);
                assertThat(db.queryForObject("SELECT remote_person FROM door_access_members WHERE org_id=? AND user_id=?",
                    String.class,org,user)).isEqualTo("PERSON-TEST");
                var occurred = java.time.OffsetDateTime.now(java.time.ZoneOffset.UTC).withNano(0).minusMinutes(1);
                var booking = UUID.fromString(id);
                db.update("UPDATE store_reservations SET opens_at=?,starts_at=?,ends_at=?,cancel_check_after=now()-interval '1 hour' WHERE id=?",
                    occurred.minusMinutes(5),occurred,occurred.plusMinutes(60),booking);
                FAKE.reservationEvents.set(List.of(
                    Map.of("personNo","PERSON-TEST","deviceSerial",doorSerial,"accessType",4,"authResult",1,
                        "originId","browser-card","gmtCreate",occurred.toString()),
                    Map.of("personNo","PERSON-TEST","deviceSerial",doorSerial,"accessType",2,"authResult",1,
                        "originId","browser-face","gmtCreate",occurred.plusSeconds(6).toString())));
                events.monitor();
                events.monitor();
                assertThat(db.queryForObject("SELECT count(*) FROM membership_entries WHERE operation_id=? AND kind='admission'",
                    Integer.class,booking)).isOne();
                membershipBrowser("verify",browserFixture);
                return;
            } else {
                UUID visit = visitCard(org,gym,user);
                id = receipt(call(HttpMethod.POST, root, token, Map.of("gymId", gym, "startsAt", start.toString(),
                    "endsAt", start.plusHours(1).toString(),"benefitId",visit,"quotedAmount",1)));
            }
            FAKE.rows.set(List.of(Map.of("personNo", "OTHER-PERSON", "deviceSerial", doorSerial,
                "dataType", 2, "operateType", 1, "sendStatus", 1)));
            step(user);
            db.update("UPDATE door_access_grants SET attempted_at=now()-interval '4 minutes' WHERE reservation_id=?", UUID.fromString(id));
            FAKE.reservationPermission.set(reservationPermission(serial, doorSerial, 736, "000735"));
            step(user);
            assertThat(state(user)).isEqualTo("failed");
            events.monitor();
            events.monitor();
            String inbox = call(HttpMethod.GET, "/api/v1/me/notifications", token, null).getBody();
            assertThat(inbox).containsOnlyOnce("预约门禁暂未就绪").contains("请联系门店工作人员协助入场");
            assertThat(call(HttpMethod.GET, root, token, null).getBody()).contains("\"state\":\"confirmed\"");
            FAKE.noPendingIssue.set(true);
            FAKE.reservationPermission.set(reservationPermission(serial, doorSerial, 735, testPhone(actor)));
            step(user);
            assertThat(state(user)).isEqualTo("failed");
            FAKE.noPendingIssue.set(false);
            FAKE.reservationPermission.set(reservationPermission(serial, doorSerial, 735, "000735"));
            step(user);
            db.update("UPDATE door_access_grants SET attempted_at=now()-interval '4 minutes' WHERE reservation_id=?", UUID.fromString(id));
            step(user);
            assertThat(call(HttpMethod.GET, root, token, null).getBody()).contains("\"card_state\":\"active\"");
            doReturn(new DoorFaceQuality.Result(true, List.of())).when(faceQuality).assess(any(byte[].class));
            var portrait = new ByteArrayOutputStream();
            ImageIO.write(new BufferedImage(140, 140, BufferedImage.TYPE_INT_RGB), "png", portrait);
            String newFace = receipt(submit(token, "face", null, portrait.toByteArray(), true));
            UUID faceId = UUID.fromString(newFace);
            doReturn(portrait.toByteArray()).when(objects).read(DoorAccessPhotoObjects.PREFIX + faceId);
            db.update("""
                UPDATE door_access_requests SET created_at=now()-interval '8 days',
                    reviewed_at=now()-interval '8 days',consent_at=now()-interval '8 days'
                WHERE id=?
                """, faceId);
            sync.purgePhotos();
            FAKE.rows.set(List.of(Map.of("personNo", "PERSON-TEST", "deviceSerial", doorSerial,
                    "dataType", 1, "operateType", 1, "sendStatus", 2)));
            step(user);
            step(user);
            String newPhotoUrl = FAKE.credentials.values().stream().map(record -> record.get("content").toString())
                .filter(content -> content.contains(newFace)).findFirst().orElseThrow();
            URI newPhotoUri = URI.create(newPhotoUrl);
            var download = http.getForEntity(newPhotoUri.getPath() + "?" + newPhotoUri.getRawQuery(), byte[].class);
            assertThat(download.getStatusCode().value()).isEqualTo(200);
            assertThat(download.getHeaders().getContentType()).isEqualTo(MediaType.IMAGE_JPEG);
            events.monitor();
            events.monitor();
            assertThat(call(HttpMethod.GET, "/api/v1/me/notifications", token, null).getBody())
                .containsOnlyOnce("预约部分门禁凭证下发失败").contains("可使用刷卡入场");
            assertThat(call(HttpMethod.GET, root, token, null).getBody())
                .contains(id).contains("\"card_state\":\"active\"");

            assertThat(FAKE.reservationGroup.get().path("timePlanId").asInt()).isEqualTo(735);
            assertThat(FAKE.reservationGroup.get().path("devices").path(0).path("id").asText()).isEqualTo(doorSerial);
            var period = FAKE.holiday.get().path("holidayList").path(0);
            assertThat(period.path("holidayStartDate").asText()).isEqualTo(tomorrow.toString());
            assertThat(period.path("periodList").path(0).path("startTime").asText()).isEqualTo("17:50:00");

            var now = java.time.OffsetDateTime.now(java.time.ZoneOffset.UTC).withNano(0);
            db.update("UPDATE store_reservations SET opens_at=?,starts_at=?,ends_at=? WHERE id=?",
                now.minusMinutes(5), now.plusMinutes(5), now.plusMinutes(60), UUID.fromString(id));
            var pending = call(HttpMethod.POST, "/api/v1/admin/store-reservations/" + id + "/cancel", platform,
                Map.of("reason","门店申请取消","verifiedNoEntry",false));
            assertThat(pending.getStatusCode().value()).isEqualTo(200);
            assertThat(pending.getBody()).contains("\"state\":\"cancel_pending\"");
            assertThat(pending.getBody()).contains("\"billing_state\":\"held\"");
            assertThat(call(HttpMethod.POST, root + "/" + id + "/cancel", token, null).getBody()).contains("cancel_pending");
            assertThat(call(HttpMethod.POST, "/api/v1/admin/store-reservations/" + id + "/cancel", platform,
                Map.of("reason", "现场核对", "verifiedNoEntry", true)).getStatusCode().value()).isEqualTo(409);
            FAKE.reservationEvents.set(List.of(Map.of("personNo", "PERSON-TEST", "deviceSerial", doorSerial,
                "accessType", 4, "authResult", 1, "originId", "entry-verified", "gmtCreate", now.minusMinutes(1).toString()),
                Map.of("personNo", "PERSON-TEST", "deviceSerial", doorSerial, "accessType", 2, "authResult", 1,
                    "originId", "second-scan", "gmtCreate", now.minusMinutes(1).plusSeconds(6).toString())));
            var attempted = call(HttpMethod.POST, root + "/" + id + "/cancel", token, null);
            assertThat(attempted.getStatusCode().value()).isEqualTo(409);
            assertThat(attempted.getBody()).contains("已经入场不能取消");
            var bookings = new ObjectMapper().readTree(call(HttpMethod.GET, root, token, null).getBody());
            assertThat(bookings.path(0).path("state").asText()).isEqualTo("confirmed");
            assertThat(bookings.path(0).path("entered_at").isNull()).isFalse();
            assertThat(bookings.path(0).path("billing_state").asText()).isEqualTo("settled");
            events.monitor();
            assertThat(call(HttpMethod.GET, "/api/v1/me/notifications", token, null).getBody()).containsOnlyOnce("预约入场扣费");

            db.update("UPDATE door_access_grants SET expires_at=now()-interval '1 second' WHERE reservation_id=?", UUID.fromString(id));
            FAKE.rows.set(List.of(Map.of("personNo", "PERSON-TEST", "deviceSerial", doorSerial,
                "dataType", 2, "operateType", 2, "sendStatus", 2)));
            step(user);
            step(user);
            assertThat(state(user)).isEqualTo("revoking");

            FAKE.reservationPermission.set(reservationPermission(serial, doorSerial, 736, "000735"));
            step(user);
            step(user);
            assertThat(state(user)).isEqualTo("revoked");
            db.update("UPDATE store_reservation_vendor_plans SET ends_at=now()-interval '1 second',cleanup_after=now() WHERE team=?", team);
            sync.purgeReservationPlans();
            assertThat(db.queryForObject("SELECT count(*) FROM store_reservation_vendor_plans WHERE team=?", Integer.class, team)).isZero();
        } finally {
            FAKE.noPendingIssue.set(false);
            FAKE.reservationPermission.set(List.of());
            FAKE.requiredGroupDoor.set(null);
            FAKE.reservationEvents.set(List.of());
            FAKE.reservationGroup.set(null);
            FAKE.holiday.set(null);
            FAKE.workdays.set(null);
            FAKE.rows.set(List.of());
            FAKE.credentials.clear();
            FAKE.issues.clear();
            db.update("DELETE FROM door_access_application WHERE id=1");
            clearReservationFixture(org, gym);
        }
    }

    private static void membershipBrowser(String phase, Map<String,Object> fixture) throws Exception {
        var script = java.nio.file.Path.of("../fit-best-admin/tests/membership-acceptance.mjs").toAbsolutePath().normalize();
        var output = java.nio.file.Files.createTempFile("membership-browser-"+phase,".log");
        var runner = new ProcessBuilder("node",script.toString(),phase).redirectErrorStream(true).redirectOutput(output.toFile());
        runner.environment().put("FITBEST_MEMBERSHIP_FIXTURE",new ObjectMapper().writeValueAsString(fixture));
        var process = runner.start();
        try {
            assertThat(process.waitFor(180,java.util.concurrent.TimeUnit.SECONDS)).as("browser phase %s timed out",phase).isTrue();
            String result = java.nio.file.Files.readString(output);
            assertThat(process.exitValue()).as("browser phase %s: %s",phase,result).isZero();
            System.out.println(result.strip());
        } finally {
            if (process.isAlive()) process.destroyForcibly();
            java.nio.file.Files.deleteIfExists(output);
        }
    }

    private static List<Map<String, Object>> reservationPermission(String serial, String door, int planId, String card) {
        return List.of(Map.of("personNo", "PERSON-TEST", "deviceSerial", serial, "userVO", Map.of("infoStatus", 2),
            "cardVO", Map.of("infoStatus", 2, "isSending", false, "dataTypeDetail", card),
            "doorVOList", List.of(Map.of("resourceSerial", door, "timePlanIds", List.of(planId), "infoStatus", 2,
                "isValid", true, "isSupport", true, "isSending", false, "waitIssue", false))));
    }

    private void clearReservationFixture(UUID org, UUID gym) {
        var users = db.queryForList("SELECT DISTINCT user_id FROM door_access_requests WHERE org_id=?", UUID.class, org);
        db.update("DELETE FROM store_reservation_vendor_plans WHERE org_id=?", org);
        db.update("DELETE FROM door_access_activity WHERE org_id=?", org);
        db.update("DELETE FROM audit_logs WHERE org_id=?", org);
        db.update("DELETE FROM door_access_grants WHERE gym_id=?", gym);
        db.update("DELETE FROM membership_late_reviews WHERE booking_id IN (SELECT id FROM store_reservations WHERE gym_id=?)", gym);
        db.update("DELETE FROM store_reservations WHERE gym_id=?", gym);
        db.update("DELETE FROM membership_entries WHERE gym_id=?", gym);
        db.update("DELETE FROM membership_operations WHERE gym_id=?", gym);
        db.update("DELETE FROM membership_expiry_reminders WHERE card_id IN (SELECT id FROM membership_cards WHERE gym_id=?)", gym);
        db.update("DELETE FROM membership_gym_prices WHERE gym_id=?", gym);
        db.update("DELETE FROM membership_benefits WHERE card_id IN (SELECT id FROM membership_cards WHERE gym_id=?)", gym);
        db.update("DELETE FROM membership_cards WHERE gym_id=?", gym);
        db.update("DELETE FROM membership_products WHERE org_id=?", org);
        db.update("DELETE FROM store_reservation_rules WHERE gym_id=?", gym);
        db.update("DELETE FROM store_reservation_device_checks WHERE device_id IN (SELECT id FROM door_access_devices WHERE gym_id=?)", gym);
        db.update("DELETE FROM door_access_points WHERE device_id IN (SELECT id FROM door_access_devices WHERE gym_id=?)", gym);
        db.update("DELETE FROM door_access_devices WHERE gym_id=?", gym);
        db.update("DELETE FROM door_access_teams WHERE org_id=?", org);
        db.update("DELETE FROM door_access_card_claims WHERE org_id=?", org);
        db.update("DELETE FROM door_access_members WHERE org_id=?", org);
        db.update("DELETE FROM door_member_profiles WHERE org_id=?", org);
        db.update("DELETE FROM door_access_requests WHERE org_id=?", org);
        for (UUID user : users) {
            db.update("DELETE FROM door_access_requests WHERE user_id=?", user);
            db.update("DELETE FROM notifications WHERE user_id=?", user);
            db.update("DELETE FROM user_identities WHERE user_id=?", user);
            db.update("DELETE FROM users WHERE id=?", user);
        }
        db.update("DELETE FROM admin_users WHERE org_id=?", org);
        db.update("DELETE FROM gyms WHERE id=?", gym);
        db.update("DELETE FROM orgs WHERE id=?", org);
    }

    private void checkLastVisitAndLockedPrice(UUID org, UUID gym, java.time.OffsetDateTime evening, String platform) throws Exception {
        UUID user = UUID.randomUUID();
        String token = reservationUser(org,user);
        String root = "/api/v1/me/store-reservations";
        UUID benefit = visitCard(org,gym,user);
        var first = evening.minusHours(5);
        var second = evening.minusHours(3);
        var requests = List.of(first,second).stream().map(start -> java.util.concurrent.CompletableFuture.supplyAsync(() ->
            call(HttpMethod.POST,root,token,Map.of("gymId",gym,"startsAt",start.toString(),"endsAt",start.plusHours(1).toString(),
                "benefitId",benefit,"quotedAmount",1)))).toList();
        var replies = requests.stream().map(java.util.concurrent.CompletableFuture::join).toList();
        assertThat(replies).extracting(response -> response.getStatusCode().value()).containsExactlyInAnyOrder(200,409);
        String confirmed = receipt(replies.stream().filter(response -> response.getStatusCode().is2xxSuccessful()).findFirst().orElseThrow());
        assertThat(call(HttpMethod.POST,root+"/"+confirmed+"/cancel",token,null).getStatusCode().value()).isEqualTo(200);

        db.update("UPDATE membership_benefits SET kind='stored',balance=50 WHERE id=?",benefit);
        db.update("INSERT INTO membership_gym_prices(gym_id,price) VALUES(?,12.50)",gym);
        var order = Map.of("gymId",gym,"startsAt",first.toString(),"endsAt",first.plusHours(1).toString(),"benefitId",benefit,"quotedAmount",12.50);
        UUID id = UUID.fromString(receipt(call(HttpMethod.POST,root,token,order)));
        db.update("UPDATE membership_gym_prices SET price=35 WHERE gym_id=?",gym);
        var late = first.minusDays(5);
        db.update("UPDATE store_reservations SET starts_at=?,opens_at=?,ends_at=? WHERE id=?",late,late,late.plusHours(1),id);
        events.monitor();
        String path = "/api/v1/admin/store-reservations/"+id;
        assertThat(call(HttpMethod.POST,path+"/billing-evidence",platform,Map.of("evidence","门店核对的迟到事件","occurredAt",late.toString()))
            .getStatusCode().value()).isEqualTo(200);
        assertThat(call(HttpMethod.POST,path+"/billing-review",platform,Map.of("approved",true)).getStatusCode().value()).isEqualTo(200);
        assertThat(call(HttpMethod.POST,root+"/"+id+"/billing-confirmation",token,Map.of("confirmed",true)).getBody()).contains("\"review_state\":\"settled\"");
        assertThat(db.queryForObject("SELECT balance FROM membership_benefits WHERE id=?",java.math.BigDecimal.class,benefit)).isEqualByComparingTo("37.50");
        for (String scenario : List.of("decline","insufficient","transferred","refunded","no-show")) {
            checkReconciliation(org,gym,first,platform,scenario);
        }
    }

    private void checkReconciliation(UUID org, UUID gym, java.time.OffsetDateTime slot, String platform, String scenario) throws Exception {
        UUID member = UUID.randomUUID();
        String token = reservationUser(org,member);
        UUID benefit = visitCard(org,gym,member);
        String root = "/api/v1/me/store-reservations";
        UUID booking = UUID.fromString(receipt(call(HttpMethod.POST,root,token,Map.of("gymId",gym,"startsAt",slot.toString(),
            "endsAt",slot.plusHours(1).toString(),"benefitId",benefit,"quotedAmount",1))));
        String adminUrl = "/api/v1/admin/store-reservations/"+booking;
        boolean noShow = "no-show".equals(scenario);
        var occurred = java.time.OffsetDateTime.now(java.time.ZoneOffset.UTC).withNano(0).minusHours(noShow ? 2 : 36);
        db.update("UPDATE store_reservations SET starts_at=?,opens_at=?,ends_at=? WHERE id=?",occurred,occurred,occurred.plusHours(1),booking);
        if (noShow) {
            assertThat(call(HttpMethod.GET,"/api/v1/admin/store-reservations/gyms/"+gym+"/billing-reviews",platform,null).getBody())
                .contains(booking.toString(),"awaiting_verification");
            assertThat(call(HttpMethod.POST,adminUrl+"/no-entry",platform,Map.of("reason","门店核对当班记录确认未到场")).getBody())
                .contains("\"billing_state\":\"released\"");
        } else {
            events.monitor();
            assertThat(call(HttpMethod.POST,adminUrl+"/billing-evidence",platform,Map.of("evidence","迟到的指定入口记录","occurredAt",occurred.toString()))
                .getStatusCode().value()).isEqualTo(200);
            assertThat(call(HttpMethod.POST,adminUrl+"/billing-review",platform,Map.of("approved",true)).getStatusCode().value()).isEqualTo(200);
            if ("refunded".equals(scenario)) db.update("UPDATE membership_cards SET state='refunded' WHERE id=(SELECT card_id FROM membership_benefits WHERE id=?)",benefit);
            if ("insufficient".equals(scenario)) db.update("UPDATE membership_benefits SET balance=0 WHERE id=?",benefit);
            if ("transferred".equals(scenario)) {
                UUID recipient = UUID.randomUUID();
                db.update("INSERT INTO door_member_profiles(id,org_id,gym_id,name) VALUES(?,?,?,'测试受让人')",recipient,org,gym);
                db.update("UPDATE membership_cards SET member_id=? WHERE id=(SELECT card_id FROM membership_benefits WHERE id=?)",recipient,benefit);
            }
            boolean confirmed = !"decline".equals(scenario);
            assertThat(call(HttpMethod.POST,root+"/"+booking+"/billing-confirmation",token,Map.of("confirmed",confirmed)).getBody())
                .contains(confirmed ? "\"review_state\":\"difference\"" : "\"review_state\":\"declined\"");
        }
        assertThat(db.queryForObject("SELECT count(*) FROM membership_entries WHERE operation_id=?",Integer.class,booking)).isZero();
        assertThat(db.queryForObject("SELECT held FROM membership_benefits WHERE id=?",Integer.class,benefit)).isZero();
    }

    private UUID visitCard(UUID org, UUID gym, UUID user) {
        UUID product = UUID.randomUUID(), card = UUID.randomUUID(), benefit = UUID.randomUUID();
        db.update("INSERT INTO door_member_profiles(id,name,org_id,gym_id,user_id) VALUES(?,'试点会员',?,?,?) ON CONFLICT(org_id,user_id) DO NOTHING",
            UUID.randomUUID(),org,gym,user);
        db.update("INSERT INTO membership_products(id,org_id,name,price,gym_ids,benefits) VALUES(?,?,'一次入场',20,ARRAY[?]::uuid[],'[{\"kind\":\"visit\",\"amount\":1}]')",product,org,gym);
        db.update("""
            INSERT INTO membership_cards(id,product_id,org_id,gym_id,member_id,name,gym_ids,starts_on)
            SELECT ?,?,?,?,id,'一次入场',ARRAY[?]::uuid[],current_date-1 FROM door_member_profiles WHERE org_id=? AND user_id=?
            """,card,product,org,gym,gym,org,user);
        db.update("INSERT INTO membership_benefits(id,card_id,kind,balance) VALUES(?,?,'visit',1)",benefit,card);
        return benefit;
    }

    private String reservationUser(UUID org, UUID user) {
        UUID credential = UUID.randomUUID();
        db.update("INSERT INTO users(id,nickname,updated_at) VALUES (?,'预约账号',now())", user);
        db.update("INSERT INTO user_identities(id,user_id,type,identifier,verified_at) VALUES (?,?,'phone',?,now())",
            UUID.randomUUID(), user, testPhone(user));
        db.update("INSERT INTO door_access_requests(id,user_id,org_id,kind,state,card_no) VALUES (?,?,?,'card','approved',?)",
            credential, user, org, testPhone(user));
        db.update("INSERT INTO door_access_members(org_id,user_id,card_id) VALUES (?,?,?)", org, user, credential);
        return jwt.signAccess(user.toString());
    }

    private static String testPhone(UUID id) {
        return "139%08d".formatted(Math.floorMod(id.hashCode(), 100_000_000));
    }

    @Test
    void approvalsAndDeviceReceiptsGateAccessAndIndependentRemoval() throws Exception {
        UUID user = UUID.randomUUID();
        UUID superAdmin = UUID.randomUUID();
        UUID otherAdmin = UUID.randomUUID();
        UUID localAdmin = UUID.randomUUID();
        UUID externalOrg = UUID.randomUUID();
        UUID externalAdmin = UUID.randomUUID();
        try {
            db.update("INSERT INTO orgs(id,name,code) VALUES (?, '门禁测试', ?)", ORG, ORG.toString());
            db.update("INSERT INTO gyms(id,org_id,name,code) VALUES (?,?,'试点门店',?),(?,?,'其他门店',?)",
                GYM, ORG, GYM.toString(), OTHER_GYM, ORG, OTHER_GYM.toString());
            db.update("INSERT INTO users(id,nickname,updated_at) VALUES (?,'测试账号',now())", user);
            String platform = admin(superAdmin, "super", null, "13900000888");
            String other = admin(otherAdmin, "gym_admin", OTHER_GYM, "13900000889");
            String token = jwt.signAccess(user.toString());
            assertThat(submit(token, "card", "001234", null, false).getStatusCode().value()).isEqualTo(400);
            db.update("INSERT INTO user_identities(id,user_id,type,identifier,verified_at) VALUES (?,?,'phone',?,now())",
                UUID.randomUUID(), user, PHONE);
            var bytes = new ByteArrayOutputStream();
            ImageIO.write(new BufferedImage(128, 128, BufferedImage.TYPE_INT_RGB), "png", bytes);
            var photo = new LinkedMultiValueMap<String, Object>();
            photo.add("photo", new ByteArrayResource(bytes.toByteArray()) {
                @Override public String getFilename() { return "empty-face.png"; }
            });
            var qualityHeaders = headers(token);
            qualityHeaders.setContentType(MediaType.MULTIPART_FORM_DATA);
            var quality = http.exchange("/api/v1/me/door-access/face-quality", HttpMethod.POST,
                new HttpEntity<>(photo, qualityHeaders), String.class);
            assertThat(quality.getStatusCode().value()).as("质量预检的响应体 %s", quality.getBody()).isEqualTo(200);
            assertThat(quality.getBody()).contains("NO_FACE");
            assertThat(db.queryForObject("SELECT count(*) FROM door_access_requests WHERE user_id=?", Integer.class, user)).isZero();
            assertThat(submit(token, "face", null, bytes.toByteArray(), false).getStatusCode().value()).isEqualTo(400);
            assertThat(submit(token, "face", null, bytes.toByteArray(), true).getStatusCode().value()).isEqualTo(400);
            assertThat(submit(token, "card", "001234", null, false).getStatusCode().value()).isEqualTo(400);
            String face = legacyRequest(user, "face", null, bytes.toByteArray());
            String card = legacyRequest(user, "card", "001234", null);
            assertThat(call(HttpMethod.GET, "/api/v1/admin/door-access/queue", other, null).getStatusCode().value()).isEqualTo(403);
            assertThat(call(HttpMethod.POST, "/api/v1/admin/door-access/lookup", other,
                Map.of("gymId", GYM, "phone", PHONE)).getStatusCode().value()).isEqualTo(404);
            assertThat(call(HttpMethod.POST, "/api/v1/admin/door-access/lookup", platform,
                Map.of("gymId", GYM, "phone", PHONE)).getBody()).contains("139****0887").doesNotContain(PHONE);
            assertThat(state(user)).isNull();
            assertThat(FAKE.issues).isEmpty();
            for (String id : List.of(face, card)) {
                assertThat(call(HttpMethod.POST, "/api/v1/admin/door-access/requests/" + id + "/review",
                    platform, Map.of("approve", true)).getStatusCode().value()).isEqualTo(200);
            }
            assertThat(db.queryForObject("SELECT octet_length(photo) FROM door_access_requests WHERE id=?",
                Integer.class, UUID.fromString(face))).isGreaterThan(100);

            assertThat(call(HttpMethod.POST, "/api/v1/admin/door-access/grants", platform,
                Map.of("userId", user, "gymIds", List.of(GYM), "faceId", face, "cardId", card)).getStatusCode().value()).isEqualTo(200);
            assertThat(state(user)).isEqualTo("queued");
            FAKE.requiredGroupDoor.set("WRONG-DOOR");
            sync.sync();
            assertThat(state(user)).isEqualTo("failed");
            FAKE.requiredGroupDoor.set(null);
            var oldFace = FAKE.credentials.entrySet().stream()
                .filter(entry -> entry.getValue().get("type").equals(3)).findFirst().orElseThrow();
            String expiredUrl = oldFace.getValue().get("content").toString()
                .replaceFirst("ticket=[0-9]{10}\\.", "ticket=1000000000.");
            FAKE.credentials.put(oldFace.getKey(), Map.of("id", oldFace.getKey(), "type", 3, "content", expiredUrl));
            FAKE.offline.set(true);
            step(user);
            assertThat(state(user)).isEqualTo("failed");
            assertThat(FAKE.credentials).doesNotContainKey(oldFace.getKey());
            var renewedFace = FAKE.credentials.entrySet().stream()
                .filter(entry -> entry.getValue().get("type").equals(3)).findFirst().orElseThrow();
            assertThat(renewedFace.getValue().get("content")).isNotEqualTo(expiredUrl);
            Long renewedKey = renewedFace.getKey();
            Map<String, Object> renewedCredential = renewedFace.getValue();
            String expiredAfterGroup = renewedCredential.get("content").toString()
                .replaceFirst("ticket=[0-9]{10}\\.", "ticket=1000000000.");
            FAKE.credentials.put(renewedKey, Map.of("id", renewedKey, "type", 3, "content", expiredAfterGroup));
            FAKE.offline.set(false);
            FAKE.rows.set(List.of(row(1, 1, 2), row(2, 1, 1)));
            step(user);
            assertThat(state(user)).isEqualTo("syncing");
            assertThat(FAKE.credentials.get(renewedKey)).containsEntry("content", expiredAfterGroup);
            FAKE.credentials.put(renewedKey, renewedCredential);
            step(user);
            assertThat(state(user)).isEqualTo("partial");
            FAKE.noPendingIssue.set(true);
            FAKE.installedFaceUrl.set(expiredUrl);
            step(user);
            assertThat(state(user)).isEqualTo("failed");
            FAKE.installedFaceUrl.set(renewedCredential.get("content").toString());
            step(user);
            assertThat(state(user)).isEqualTo("active");
            FAKE.noPendingIssue.set(false);
            assertThat(FAKE.credentials.values()).anyMatch(x -> x.get("content").equals("001234"));
            assertThat(FAKE.issues).allMatch(x -> x.path("deviceScope").asInt() == 1
                && x.path("issueType").asInt() == 0 && x.path("deviceSerials").size() == 1
                && "PILOT-TEST".equals(x.path("deviceSerials").get(0).asText()));
            String photoUrl = FAKE.credentials.values().stream().filter(item -> item.get("type").equals(3))
                .map(item -> item.get("content").toString()).findFirst().orElseThrow();
            var photoUri = URI.create(photoUrl);
            String photoEndpoint = photoUri.getPath() + "?" + photoUri.getRawQuery();
            assertThat(http.getForEntity(photoEndpoint, byte[].class).getHeaders().getContentType())
                .isEqualTo(MediaType.IMAGE_JPEG);
            assertThat(http.getForEntity(photoUri.getPath() + "?ticket=bogus", String.class).getStatusCode().value()).isEqualTo(404);

            assertThat(call(HttpMethod.DELETE, "/api/v1/me/door-access/face", token, null).getStatusCode().value()).isEqualTo(204);
            assertThat(http.getForEntity(photoEndpoint, String.class).getStatusCode().value()).isEqualTo(404);
            FAKE.rows.set(List.of(row(1, 2, 1)));
            step(user);
            step(user);
            assertThat(state(user)).isEqualTo("active");
            assertThat(FAKE.credentials.values()).hasSize(1);
            assertThat(db.queryForMap("SELECT face_state,card_state FROM door_access_grants WHERE user_id=?", user))
                .containsEntry("face_state", null).containsEntry("card_state", "active");
            UUID grant = db.queryForObject("SELECT id FROM door_access_grants WHERE user_id=?", UUID.class, user);
            assertThat(call(HttpMethod.DELETE, "/api/v1/admin/door-access/grants/" + grant, platform, null)
                .getStatusCode().value()).isEqualTo(200);
            assertThat(state(user)).isEqualTo("revoking");
            FAKE.rows.set(List.of(row(5, 2, 1)));
            step(user);
            step(user);
            assertThat(state(user)).isEqualTo("revoked");
            assertThat(FAKE.credentials.values()).hasSize(1);
            assertThat(db.queryForList("SELECT payload FROM audit_logs WHERE admin_id=?", String.class, superAdmin))
                .isNotEmpty().noneMatch(payload -> payload.contains(PHONE) || payload.contains("001234"));
            db.update("INSERT INTO user_credentials(user_id,password_hash,updated_at) VALUES (?,?,now())",
                user, new BCryptPasswordEncoder().encode("door-local-test"));
            assertThat(call(HttpMethod.DELETE, "/api/v1/me", token, Map.of("password", "door-local-test"))
                .getStatusCode().value()).isEqualTo(200);
            step(user);
            assertThat(state(user)).isEqualTo("revoked");
            assertThat(FAKE.credentials.values()).isEmpty();
            String local = admin(localAdmin, "gym_admin", GYM, "13900000890");
            db.update("INSERT INTO orgs(id,name,code) VALUES (?, '外部组织测试', ?)", externalOrg, externalOrg.toString());
            String external = admin(externalAdmin, externalOrg, "org_admin", null, "13900000892");
            verifyOperations(platform, local, other, external, grant);
        } finally {
            FAKE.noPendingIssue.set(false);
            FAKE.installedFaceUrl.set(null);
            FAKE.requiredGroupDoor.set(null);
            FAKE.offline.set(false);
            db.update("DELETE FROM door_access_grants WHERE user_id=?", user);
            db.update("DELETE FROM door_access_activity WHERE org_id=?", ORG);
            db.update("DELETE FROM door_access_points WHERE device_id IN (SELECT id FROM door_access_devices WHERE org_id=?)", ORG);
            db.update("DELETE FROM door_access_devices WHERE org_id=?", ORG);
            db.update("DELETE FROM door_access_teams WHERE org_id=?", ORG);
            db.update("DELETE FROM door_access_application WHERE id=1");
            db.update("DELETE FROM door_access_card_claims WHERE user_id=?", user);
            db.update("DELETE FROM door_access_members WHERE user_id=?", user);
            db.update("DELETE FROM door_access_requests WHERE user_id=?", user);
            db.update("DELETE FROM user_credentials WHERE user_id=?", user);
            db.update("DELETE FROM user_identities WHERE user_id=?", user);
            db.update("DELETE FROM audit_logs WHERE admin_id IN (?,?,?)", superAdmin, otherAdmin, localAdmin);
            db.update("DELETE FROM admin_users WHERE id IN (?,?,?,?)", superAdmin, otherAdmin, localAdmin, externalAdmin);
            db.update("DELETE FROM gyms WHERE id IN (?,?)", GYM, OTHER_GYM);
            db.update("DELETE FROM orgs WHERE id IN (?,?)", ORG, externalOrg);
            db.update("DELETE FROM users WHERE id=?", user);
        }
    }

    private void verifyOperations(String platform, String local, String other, String external,
                                  UUID legacyGrant) throws IOException {
        var root = "/api/v1/admin/door-access/operations";
        String secret = Base64.getEncoder().encodeToString(FAKE.keys.getPrivate().getEncoded());
        var app = call(HttpMethod.PUT, root + "/application", platform, Map.of(
            "appKey", "test-key", "appNo", APP_NO, "appSecret", secret, "developerToken", "test-developer", "encrypted", true, "enabled", true));
        assertThat(app.getStatusCode().value()).as("保存应用的响应体 %s", app.getBody()).isEqualTo(200);
        assertThat(call(HttpMethod.GET, root + "/application", platform, null).getBody())
            .contains("configured", APP_NO).doesNotContain(secret, "test-developer");
        assertThat(call(HttpMethod.GET, root + "/application", local, null).getStatusCode().value()).isEqualTo(403);
        String teamPath = root + "/teams/" + ORG;
        var teamInput = Map.of("authTeamNo", "TEAM-TEST", "departmentNo", "DEPT-TEST", "enabled", true);
        try {
            FAKE.unsupportedAppTypeEndpoint.set("/auth/exchangeAppToken");
            var rejectedApp = call(HttpMethod.PUT, teamPath, platform, teamInput);
            assertThat(rejectedApp.getStatusCode().value()).isEqualTo(409);
            assertThat(rejectedApp.getBody()).contains("获取应用访问凭证", "400024", "不支持当前应用类型")
                .doesNotContain(secret, "test-developer");

            FAKE.unsupportedAppTypeEndpoint.set("/auth/third/saas/getSaasAccessToken");
            var rejectedTeam = call(HttpMethod.PUT, teamPath, platform, teamInput);
            assertThat(rejectedTeam.getStatusCode().value()).isEqualTo(409);
            assertThat(rejectedTeam.getBody()).contains("获取授权团队访问凭证", "400024", "不支持当前应用类型")
                .doesNotContain(secret, "test-developer");
            assertThat(db.queryForObject("SELECT count(*) FROM door_access_teams WHERE org_id=?", Integer.class, ORG)).isZero();
        } finally {
            FAKE.unsupportedAppTypeEndpoint.set(null);
        }
        assertThat(call(HttpMethod.PUT, teamPath, platform, teamInput).getStatusCode().value()).isEqualTo(200);
        assertThat(db.queryForObject("""
            SELECT d.serial FROM door_access_grants g JOIN door_access_devices d ON d.id=g.device_id WHERE g.id=?
            """, String.class, legacyGrant)).isEqualTo("PILOT-TEST");
        var inventory = call(HttpMethod.GET, root + "/teams/" + ORG + "/devices", platform, null);
        assertThat(inventory.getStatusCode().value()).as("授权设备查询的响应体 %s", inventory.getBody()).isEqualTo(200);
        assertThat(inventory.getBody()).contains("SECOND-TEST").doesNotContain("private-fixture");
        var deviceInput = new java.util.HashMap<String,Object>(Map.of(
            "gymId", GYM, "serial", "SECOND-TEST", "name", "训练区设备", "enabled", true, "managed", true,
            "points", List.of(Map.of("doorNo", 0, "channelNo", 1, "name", "无效门点", "enabled", true))));
        assertThat(call(HttpMethod.POST, root + "/devices", platform, deviceInput).getStatusCode().value()).isEqualTo(400);
        deviceInput.put("points", List.of(Map.of("doorNo", 2, "channelNo", 1, "name", "训练区入口", "enabled", true)));
        String device = receipt(call(HttpMethod.POST, root + "/devices", platform, deviceInput));
        var points = call(HttpMethod.GET, root + "/devices/" + device + "/points", platform, null);
        String point = new ObjectMapper().readTree(points.getBody()).get(0).path("id").asText();
        assertThat(call(HttpMethod.GET, root + "/devices", platform, null).getBody()).contains("训练区入口");
        String control = root + "/devices/" + device + "/points/" + point + "/control";
        assertThat(call(HttpMethod.POST, control, other, Map.of("command", "open")).getStatusCode().value()).isEqualTo(404);
        assertThat(call(HttpMethod.GET, root + "/teams/" + ORG + "/devices", external, null).getStatusCode().value()).isEqualTo(403);
        assertThat(call(HttpMethod.GET, root + "/devices/" + device + "/points", external, null).getStatusCode().value()).isEqualTo(404);
        assertThat(call(HttpMethod.GET, root + "/permissions", local, null).getBody()).contains("true");
        assertThat(call(HttpMethod.GET, root + "/operators", platform, null).getStatusCode().value()).isEqualTo(404);
        assertThat(call(HttpMethod.POST, control, external, Map.of("command", "open")).getStatusCode().value()).isEqualTo(404);
        var extra = Map.of("doorNo", 3, "channelNo", 1, "name", "旧门点", "enabled", true);
        assertThat(call(HttpMethod.POST, root + "/devices/" + device + "/points", platform, extra)
            .getStatusCode().value()).isEqualTo(409);
        UUID historical = UUID.randomUUID();
        db.update("""
            INSERT INTO door_access_points(id,device_id,door_no,channel_no,name)
            VALUES(?,?,3,1,'旧门点')
            """, historical, UUID.fromString(device));
        assertThat(call(HttpMethod.POST, control, local, Map.of("command", "open")).getStatusCode().value()).isEqualTo(409);
        deviceInput.put("pointId", point);
        assertThat(call(HttpMethod.PUT, root + "/devices/" + device, platform, deviceInput).getStatusCode().value()).isEqualTo(200);
        assertThat(db.queryForObject("SELECT archived_at IS NOT NULL AND NOT enabled FROM door_access_points WHERE id=?",
            Boolean.class, historical)).isTrue();
        assertThat(call(HttpMethod.GET, root + "/devices", platform, null).getBody()).doesNotContain("旧门点");
        assertThat(call(HttpMethod.GET, root + "/devices/" + device + "/points", platform, null).getBody()).contains("旧门点");
        var result = call(HttpMethod.POST, control, local, Map.of("command", "alwaysClose"));
        assertThat(result.getStatusCode().value()).as("控门的响应体 %s", result.getBody()).isEqualTo(200);
        assertThat(result.getBody()).contains("accepted", "TRACE-MOCK");
        assertThat(FAKE.control.get().path("deviceSerial").asText()).isEqualTo("SECOND-TEST");
        assertThat(FAKE.control.get().path("payload").path("doorNo").asInt()).isEqualTo(2);
        assertThat(FAKE.control.get().path("payload").path("controlType").asText()).isEqualTo("monitor");
        assertThat(call(HttpMethod.POST, control, local, Map.of("command", "open")).getBody()).contains("failed", "160101");
        assertThat(call(HttpMethod.POST, control, local, Map.of("command", "close")).getBody()).contains("unknown", "160102");
        var passages = call(HttpMethod.GET, root + "/passages?deviceId=" + device
            + "&pointId=" + point + "&from=2026-11-30T00:00&to=2026-11-30T12:00", local, null);
        assertThat(passages.getStatusCode().value()).as("通行查询的响应体 %s", passages.getBody()).isEqualTo(200);
        assertThat(passages.getBody()).contains("刷卡", "9876").doesNotContain("person-9876", "private-fixture");
        assertThat(call(HttpMethod.GET, root + "/activity?category=control&deviceId=" + device
            + "&from=2020-01-01T00:00:00Z&to=2099-01-01T00:00:00Z", local, null)
            .getBody()).contains("accepted", "alwaysClose", "failed", "unknown");
        UUID secondUser = UUID.randomUUID();
        try {
            db.update("INSERT INTO users(id,nickname,updated_at) VALUES (?,'按设备授权测试',now())", secondUser);
            db.update("INSERT INTO user_identities(id,user_id,type,identifier,verified_at) VALUES (?,?,'phone','13900000891',now())",
                UUID.randomUUID(), secondUser);
            String card = legacyRequest(secondUser, "card", "002343", null);
            assertThat(call(HttpMethod.POST, "/api/v1/admin/door-access/requests/" + card + "/review",
                platform, Map.of("approve", true)).getStatusCode().value()).isEqualTo(200);
            assertThat(call(HttpMethod.POST, "/api/v1/admin/door-access/grants", platform,
                Map.of("userId", secondUser, "gymIds", List.of(GYM), "cardId", card)).getStatusCode().value()).isEqualTo(400);
            var grant = call(HttpMethod.POST, "/api/v1/admin/door-access/grants", platform,
                Map.of("userId", secondUser, "deviceIds", List.of(device), "cardId", card));
            assertThat(grant.getStatusCode().value()).as("按设备授权的响应体 %s", grant.getBody()).isEqualTo(200);
            assertThat(db.queryForList("SELECT device_id FROM door_access_grants WHERE user_id=?", UUID.class, secondUser))
                .containsExactly(UUID.fromString(device));
            UUID pilot = db.queryForObject("SELECT id FROM door_access_devices WHERE serial='PILOT-TEST' AND gym_id=?", UUID.class, GYM);
            var batch = call(HttpMethod.POST, "/api/v1/admin/door-access/grants", platform, Map.of(
                "userId", secondUser, "deviceIds", List.of(pilot, UUID.fromString(device)), "cardId", card));
            assertThat(batch.getStatusCode().value()).as("批量授权响应 %s", batch.getBody()).isEqualTo(200);
            UUID first = db.queryForObject("SELECT id FROM door_access_grants WHERE user_id=? AND device_id=?",
                UUID.class, secondUser, pilot);
            UUID second = db.queryForObject("SELECT id FROM door_access_grants WHERE user_id=? AND device_id=?",
                UUID.class, secondUser, UUID.fromString(device));
            db.update("UPDATE door_access_members SET remote_person='PERSON-BATCH-TEST',remote_team='TEAM-TEST' WHERE user_id=?", secondUser);
            FAKE.offlineSerial.set("SECOND-TEST");
            FAKE.rows.set(List.of(Map.of("personNo", "PERSON-BATCH-TEST", "deviceSerial", "PILOT-TEST",
                "dataType", 2, "operateType", 1, "sendStatus", 1)));
            stepTarget(secondUser, first);
            stepTarget(secondUser, first);
            stepTarget(secondUser, second);
            assertThat(db.queryForMap("SELECT state,card_state FROM door_access_grants WHERE id=?", first))
                .containsEntry("state", "active").containsEntry("card_state", "active");
            assertThat(db.queryForMap("SELECT state,failure FROM door_access_grants WHERE id=?", second))
                .containsEntry("state", "failed").containsEntry("failure", "海康接口错误 160101");

            FAKE.offlineSerial.set(null);
            FAKE.rows.set(List.of(Map.of("personNo", "PERSON-BATCH-TEST", "deviceSerial", "SECOND-TEST",
                "dataType", 2, "operateType", 1, "sendStatus", 1)));
            stepTarget(secondUser, second);
            stepTarget(secondUser, second);
            assertThat(db.queryForMap("SELECT state,card_state FROM door_access_grants WHERE id=?", second))
                .containsEntry("state", "active").containsEntry("card_state", "active");
        } finally {
            FAKE.offlineSerial.set(null);
            db.update("DELETE FROM door_access_grants WHERE user_id=?", secondUser);
            db.update("DELETE FROM door_access_card_claims WHERE user_id=?", secondUser);
            db.update("DELETE FROM door_access_members WHERE user_id=?", secondUser);
            db.update("DELETE FROM door_access_requests WHERE user_id=?", secondUser);
            db.update("DELETE FROM user_identities WHERE user_id=?", secondUser);
            db.update("DELETE FROM users WHERE id=?", secondUser);
        }

        var internalApp = Map.of("encrypted", true, "enabled", true, "internal", true);
        assertThat(call(HttpMethod.PUT, root + "/application", platform, internalApp).getStatusCode().value()).isEqualTo(409);
        assertThat(call(HttpMethod.PUT, teamPath, platform, Map.of(
            "authTeamNo", "TEAM-TEST", "departmentNo", "DEPT-TEST", "enabled", false)).getStatusCode().value()).isEqualTo(200);
        assertThat(call(HttpMethod.PUT, root + "/application", platform, internalApp).getStatusCode().value()).isEqualTo(200);
        assertThat(call(HttpMethod.GET, root + "/application", platform, null).getBody())
            .contains("\"internal\":true", APP_NO);
        FAKE.unsupportedAppTypeEndpoint.set("/auth/third/saas/getSaasAccessToken");
        try {
            var wrongTeam = call(HttpMethod.PUT, teamPath, platform, Map.of("authTeamNo", "UNRELATED", "enabled", true));
            assertThat(wrongTeam.getStatusCode().value()).isEqualTo(409);
            assertThat(wrongTeam.getBody()).contains("所属团队与填写的团队编号不一致");
            var internalTeam = call(HttpMethod.PUT, teamPath, platform, Map.of("authTeamNo", "TEAM-TEST", "enabled", true));
            assertThat(internalTeam.getStatusCode().value()).as("内部自建团队响应 %s", internalTeam.getBody()).isEqualTo(200);
            assertThat(db.queryForObject("SELECT department_no FROM door_access_teams WHERE org_id=?", String.class, ORG))
                .isEqualTo("BM-ROOT");
            assertThat(call(HttpMethod.GET, root + "/teams/" + ORG + "/devices", platform, null).getBody()).contains("SECOND-TEST");
            assertThat(FAKE.deviceUserToken.get()).isEqualTo("test-developer");
            assertThat(call(HttpMethod.PUT, root + "/application", platform,
                Map.of("appKey", "another-application", "encrypted", true, "enabled", true)).getStatusCode().value()).isEqualTo(409);
        } finally {
            FAKE.unsupportedAppTypeEndpoint.set(null);
        }
    }

    private void step(UUID user) {
        db.update("UPDATE door_access_grants SET next_attempt=now()-interval '1 day' WHERE user_id=?", user);
        sync.sync();
    }

    private void stepTarget(UUID user, UUID grant) {
        db.update("""
            UPDATE door_access_grants SET next_attempt=CASE WHEN id=? THEN now() ELSE now()+interval '1 hour' END
            WHERE user_id=?
            """, grant, user);
        sync.sync();
    }

    private String state(UUID user) {
        return db.queryForList("SELECT state FROM door_access_grants WHERE user_id=?", String.class, user)
            .stream().findFirst().orElse(null);
    }

    private String admin(UUID id, String role, UUID gym, String phone) {
        return admin(id, ORG, role, gym, phone);
    }

    private String admin(UUID id, UUID org, String role, UUID gym, String phone) {
        db.update("INSERT INTO admin_users(id,org_id,gym_id,name,phone,password_hash,role) VALUES (?,?,?,'测试管理员',?,'test',?::\"AdminRole\")",
            id, org, gym, phone, role);
        return jwt.signAdmin(new AdminPayload(id.toString(), role, org.toString(), gym == null ? null : gym.toString(), 0));
    }

    private String legacyRequest(UUID user, String kind, String card, byte[] photo) {
        UUID id = UUID.randomUUID();
        db.update("""
            INSERT INTO door_access_requests(id,user_id,kind,state,card_no,photo,photo_until,consent_at)
            VALUES (?,?,?,'pending',?,?,now()+interval '7 days',now())
            """, id, user, kind, card, photo == null ? null : photos.store(photo));
        return id.toString();
    }

    private ResponseEntity<String> submit(String token, String kind, String card, byte[] photo, boolean consent) {
        var form = new LinkedMultiValueMap<String, Object>();
        form.add("kind", kind);
        form.add("consent", String.valueOf(consent));
        if (card != null) form.add("cardNo", card);
        if (photo != null) form.add("photo", new ByteArrayResource(photo) {
            @Override public String getFilename() { return "portrait.png"; }
        });
        HttpHeaders headers = headers(token);
        headers.setContentType(MediaType.MULTIPART_FORM_DATA);
        return http.exchange("/api/v1/me/door-access/requests", HttpMethod.POST, new HttpEntity<>(form, headers), String.class);
    }

    private static String receipt(ResponseEntity<String> response) throws IOException {
        assertThat(response.getStatusCode().value()).withFailMessage(response.getBody()).isEqualTo(200);
        return new ObjectMapper().readTree(response.getBody()).path("id").asText();
    }

    private ResponseEntity<String> call(HttpMethod method, String path, String token, Object body) {
        return http.exchange(path, method, new HttpEntity<>(body, headers(token)), String.class);
    }

    private static HttpHeaders headers(String token) {
        var headers = new HttpHeaders();
        headers.setBearerAuth(token);
        return headers;
    }

    private static Map<String, Object> row(int type, int operation, int status) {
        return Map.of("personNo", "PERSON-TEST", "deviceSerial", "PILOT-TEST",
            "dataType", type, "operateType", operation, "sendStatus", status);
    }

    private static final class FakeCloud {
        final HttpServer server;
        final KeyPair keys;
        final ObjectMapper json = new ObjectMapper();
        final Map<Long, Map<String, Object>> credentials = new LinkedHashMap<>();
        final AtomicBoolean noPendingIssue = new AtomicBoolean();
        final AtomicReference<String> installedFaceUrl = new AtomicReference<>();
        final List<JsonNode> issues = new ArrayList<>();
        final AtomicBoolean offline = new AtomicBoolean();
        final AtomicReference<String> offlineSerial = new AtomicReference<>();
        final AtomicReference<List<Map<String, Object>>> rows = new AtomicReference<>(List.of());
        final AtomicReference<JsonNode> control = new AtomicReference<>();
        final AtomicReference<JsonNode> holiday = new AtomicReference<>();
        final AtomicReference<JsonNode> reservationGroup = new AtomicReference<>();
        final AtomicReference<JsonNode> workdays = new AtomicReference<>();
        final AtomicReference<String> requiredGroupDoor = new AtomicReference<>();
        final AtomicReference<List<Map<String, Object>>> reservationEvents = new AtomicReference<>(List.of());
        final AtomicReference<List<Map<String, Object>>> reservationPermission = new AtomicReference<>(List.of());
        final AtomicReference<String> unsupportedAppTypeEndpoint = new AtomicReference<>();
        final AtomicReference<String> deviceUserToken = new AtomicReference<>();
        long nextKey = 1;

        FakeCloud() {
            try {
                var generator = KeyPairGenerator.getInstance("RSA");
                generator.initialize(2048);
                keys = generator.generateKeyPair();
                server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
                server.createContext("/", this::handle);
                server.start();
            } catch (IOException | GeneralSecurityException e) {
                throw new IllegalStateException(e);
            }
        }

        String baseUrl() {
            return "http://127.0.0.1:" + server.getAddress().getPort();
        }

        private void handle(HttpExchange exchange) throws IOException {
            String path = exchange.getRequestURI().getPath();
            boolean encrypted = !path.equals("/auth/exchangeAppToken");
            JsonNode body = json.readTree(exchange.getRequestBody());
            if (encrypted && body != null) body = json.readTree(rsa(false, body.path("bodySecret").asText()));
            String clearQuery = "";
            if (encrypted && "GET".equals(exchange.getRequestMethod()) && exchange.getRequestURI().getRawQuery() != null) {
                String query = exchange.getRequestURI().getRawQuery();
                assertThat(query).startsWith("querySecret=");
                clearQuery = rsa(false, URLDecoder.decode(query.substring("querySecret=".length()), StandardCharsets.UTF_8));
                assertThat(clearQuery).contains("=");
            }
            Object data = switch (path) {
                case "/auth/exchangeAppToken" -> Map.of("appAccessToken", "app", "expiresIn", 2);
                case "/auth/third/saas/getSaasAccessToken" -> Map.of("saasAccessToken", "team", "expiresIn", 7);
                case "/team/v1/depart/getDepartDetail" -> {
                    assertThat(clearQuery).isEqualTo("departNo=");
                    assertThat(exchange.getRequestHeaders().getFirst("App-Access-Token")).isEqualTo("app");
                    yield Map.of("departNo", "BM-ROOT");
                }
                case "/team/v1/person/page" -> {
                    if (!clearQuery.contains("departNo=BM-ROOT")) yield List.of();
                    assertThat(exchange.getRequestHeaders().getFirst("User-Access-Token")).isEqualTo("test-developer");
                    yield List.of(Map.of("teamNo", "TEAM-TEST"));
                }
                case "/issue/v1/authorityConfig/page" -> List.of();

                case "/time/v1/plan/list" -> List.of();
                case "/time/v1/plan/holiday/group/list" -> holiday.get() == null ? List.of() : List.of(
                    Map.of("holidayGroupName", holiday.get().path("holidayGroupName").asText(), "id", 731));
                case "/time/v1/plan/holiday/group/add" -> { holiday.set(body); yield true; }
                case "/time/v1/plan/add" -> {
                    workdays.set(body.path("timePlanWorkdayDTOList"));
                    yield 735;
                }
                case "/time/v1/plan/detail" -> {
                    var detail = new java.util.HashMap<String, Object>(Map.of("timePlanName", holiday.get().path("holidayGroupName").asText(),
                        "isDefault", 0, "timePlanWorkdayVOList", workdays.get()));
                    if (clearQuery.contains("showDetail=true")) {
                        detail.put("timePlanHolidayGroupVO", Map.of("id", 731, "holidayList", holiday.get().path("holidayList")));
                    }
                    yield detail;
                }
                case "/time/v1/plan/del", "/time/v1/plan/holiday/group/del" ->
                    "POST".equals(exchange.getRequestMethod()) && body != null && body.path("id").isIntegralNumber()
                        && body.path("id").asLong() == (path.endsWith("/group/del") ? 731 : 735) ? true : "unexpected";
                case "/issue/v1/authorityConfig/detail" -> Map.of("timePlanId", 735,
                    "deviceResponseVOList", List.of(Map.of("deviceSerial", reservationGroup.get().path("devices").path(0).path("id").asText())),
                    "personResponseVOList", List.of(Map.of("subjectNo", "PERSON-TEST")));
                case "/team/v1/person/add" -> Map.of("personNo", "PERSON-TEST");
                case "/team/v1/person/listIdentifications" -> List.copyOf(credentials.values());
                case "/team/v1/person/addIdentification" -> {
                    long id = nextKey++;
                    credentials.put(id, Map.of("id", id, "type", body.path("type").asInt(), "content", body.path("content").asText()));
                    yield true;
                }
                case "/team/v1/person/deleteIdentification" -> {
                    credentials.remove(body.path("id").asLong());
                    yield true;
                }
                case "/issue/v1/authorityConfig/add" -> {
                    if (body.has("timePlanId")) reservationGroup.set(body);
                    yield "1234567890123456789";
                }
                case "/issue/v1/authorityConfig/delete" -> true;
                case "/issue/v1/issuedJob/manualIssue" -> {
                    issues.add(body);
                    yield "BATCH-" + issues.size();
                }
                case "/issue/v1/issuedJob/batchDetailPage" -> rows.get();
                case "/issue/v1/personDevice/page" -> {
                    if (!reservationPermission.get().isEmpty()) yield reservationPermission.get();
                    yield installedFaceUrl.get() == null ? List.of() : List.of(Map.of(
                        "personNo", "PERSON-TEST", "deviceSerial", "PILOT-TEST", "userVO", Map.of("infoStatus", 2),
                        "faceVO", Map.of("infoStatus", 2, "dataTypeDetail", installedFaceUrl.get()),
                        "doorVOList", List.of(Map.of("resourceSerial", "PILOT-TEST"))));
                }
                case "/device/v1/page" -> {
                    deviceUserToken.set(exchange.getRequestHeaders().getFirst("User-Access-Token"));
                    yield List.of(Map.of("deviceSerial","SECOND-TEST","name","训练区门禁",
                        "status",1,"model","DS-K1T6QT-F72MW","ignored","private-fixture"));
                }
                case "/device/v1/info" -> Map.of("deviceSerial","SECOND-TEST","status",1,"model","DS-K1T6QT-F72MW");
                case "/device/direct/v1/doorControl/remoteControlDoor" -> {
                    control.set(body);
                    yield Map.of("traceId","TRACE-MOCK");
                }
                case "/issue/v1/event/person/page" -> {
                    if (body.has("personNos")) {
                        if (requiredGroupDoor.get() != null && !requiredGroupDoor.get().equals(body.path("deviceSerial").asText())) {
                            yield List.of();
                        }
                        yield reservationEvents.get();
                    }
                    yield List.of(Map.of("deviceSerial","SECOND-TEST-2", "originId","1234567890123456789",
                        "resourceName","训练区入口","personNo","person-9876","accessTypeMsg","刷卡",
                        "authResultMsg","成功","cardNo","private-fixture"));
                }
                default -> "unexpected";
            };
            boolean targetOffline = path.endsWith("/manualIssue")
                && (offline.get() || body.path("deviceSerials").get(0).asText().equals(offlineSerial.get()));
            int code = data.equals("unexpected") ? 400014 : targetOffline ? 160101 : 0;
            if (path.endsWith("/manualIssue") && noPendingIssue.get()) code = 120524;
            if (path.equals("/issue/v1/authorityConfig/page") && !clearQuery.startsWith("appNo=" + APP_NO + "&")) code = 400014;
            if (path.equals("/time/v1/plan/add")) {
                var weekdays = workdays.get();
                if (!weekdays.isArray() || weekdays.size() != 7) code = 400014;
                for (int i = 0; i < weekdays.size(); i++) {
                    var day = weekdays.path(i);
                    if (day.path("weekday").asInt() != i + 1 || !day.path("periodList").isArray() || !day.path("periodList").isEmpty()) {
                        code = 400014;
                    }
                }
            }
            if (path.equals("/issue/v1/authorityConfig/add") && !body.path("configName").asText().matches("[A-Za-z0-9]{1,20}")) code = 400014;
            if (path.equals("/issue/v1/authorityConfig/add") && requiredGroupDoor.get() != null
                && !requiredGroupDoor.get().equals(body.path("devices").path(0).path("id").asText())) code = 120002;
            if (path.equals(unsupportedAppTypeEndpoint.get())) code = 400024;
            if (path.endsWith("/remoteControlDoor")) {
                code = switch (body.path("payload").path("cmd").asText()) {
                    case "open" -> 160101;
                    case "close" -> 160102;
                    default -> 0;
                };
            }
            Object encoded = encrypted ? rsa(true, json.writeValueAsString(data)) : data;
            byte[] response = json.writeValueAsBytes(Map.of("code", code, "msg", "local fixture", "data", encoded));
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, response.length);
            try (var output = exchange.getResponseBody()) { output.write(response); }
        }

        private String rsa(boolean encrypt, String value) throws IOException {
            try {
                var cipher = Cipher.getInstance("RSA/ECB/PKCS1Padding");
                cipher.init(encrypt ? Cipher.ENCRYPT_MODE : Cipher.DECRYPT_MODE, keys.getPublic());
                byte[] input = encrypt ? URLEncoder.encode(value, StandardCharsets.UTF_8).getBytes(StandardCharsets.UTF_8)
                    : Base64.getDecoder().decode(value);
                int size = encrypt ? 245 : 256;
                var output = new ByteArrayOutputStream();
                for (int offset = 0; offset < input.length; offset += size) {
                    output.writeBytes(cipher.doFinal(input, offset, Math.min(size, input.length - offset)));
                }
                return encrypt ? Base64.getEncoder().encodeToString(output.toByteArray())
                    : URLDecoder.decode(output.toString(StandardCharsets.UTF_8), StandardCharsets.UTF_8);
            } catch (GeneralSecurityException e) {
                throw new IOException("测试协议加解密失败", e);
            }
        }
    }
}
