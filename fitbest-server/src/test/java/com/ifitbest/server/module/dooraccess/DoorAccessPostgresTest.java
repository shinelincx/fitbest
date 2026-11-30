package com.ifitbest.server.module.dooraccess;

import static org.assertj.core.api.Assertions.assertThat;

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
import org.springframework.util.LinkedMultiValueMap;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@EnabledIfEnvironmentVariable(named = "FITBEST_SYNC_PG_URL", matches = ".+")
@EnabledIfEnvironmentVariable(named = "FITBEST_FEEDBACK_REDIS_URL", matches = ".+")
class DoorAccessPostgresTest {
    private static final UUID ORG = UUID.randomUUID();
    private static final UUID GYM = UUID.randomUUID();
    private static final UUID OTHER_GYM = UUID.randomUUID();
    private static final String PHONE = "13900000887";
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
        properties.add("FITBEST_HIKIOT_API_BASE", FAKE::baseUrl);
        properties.add("FITBEST_HIKIOT_ENCRYPTED", () -> "true");
        properties.add("FITBEST_HIKIOT_APP_KEY", () -> "test-key");
        properties.add("FITBEST_HIKIOT_APP_SECRET", () -> Base64.getEncoder().encodeToString(FAKE.keys.getPrivate().getEncoded()));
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

    @AfterAll
    static void stopFake() {
        FAKE.server.stop(0);
    }

    @Test
    void approvalsAndDeviceReceiptsGateAccessAndIndependentRemoval() throws Exception {
        UUID user = UUID.randomUUID();
        UUID superAdmin = UUID.randomUUID();
        UUID otherAdmin = UUID.randomUUID();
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
            assertThat(submit(token, "face", null, bytes.toByteArray(), false).getStatusCode().value()).isEqualTo(400);
            String face = receipt(submit(token, "face", null, bytes.toByteArray(), true));
            String card = receipt(submit(token, "card", "001234", null, false));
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
            FAKE.offline.set(true);
            sync.sync();
            assertThat(state(user)).isEqualTo("failed");
            FAKE.offline.set(false);
            FAKE.rows.set(List.of(row(1, 1, 1), row(2, 1, 1)));
            step(user);
            assertThat(state(user)).isEqualTo("syncing");
            step(user);
            assertThat(state(user)).isEqualTo("active");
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
        } finally {
            db.update("DELETE FROM door_access_grants WHERE user_id=?", user);
            db.update("DELETE FROM door_access_card_claims WHERE user_id=?", user);
            db.update("DELETE FROM door_access_members WHERE user_id=?", user);
            db.update("DELETE FROM door_access_requests WHERE user_id=?", user);
            db.update("DELETE FROM user_credentials WHERE user_id=?", user);
            db.update("DELETE FROM user_identities WHERE user_id=?", user);
            db.update("DELETE FROM audit_logs WHERE admin_id IN (?,?)", superAdmin, otherAdmin);
            db.update("DELETE FROM admin_users WHERE id IN (?,?)", superAdmin, otherAdmin);
            db.update("DELETE FROM gyms WHERE id IN (?,?)", GYM, OTHER_GYM);
            db.update("DELETE FROM orgs WHERE id=?", ORG);
            db.update("DELETE FROM users WHERE id=?", user);
        }
    }

    private void step(UUID user) {
        db.update("UPDATE door_access_grants SET next_attempt=now() WHERE user_id=?", user);
        sync.sync();
    }

    private String state(UUID user) {
        return db.queryForList("SELECT state FROM door_access_grants WHERE user_id=?", String.class, user)
            .stream().findFirst().orElse(null);
    }

    private String admin(UUID id, String role, UUID gym, String phone) {
        db.update("INSERT INTO admin_users(id,org_id,gym_id,name,phone,password_hash,role) VALUES (?,?,?,'测试管理员',?,'test',?::\"AdminRole\")",
            id, ORG, gym, phone, role);
        return jwt.signAdmin(new AdminPayload(id.toString(), role, ORG.toString(), gym == null ? null : gym.toString(), 0));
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
        final List<JsonNode> issues = new ArrayList<>();
        final AtomicBoolean offline = new AtomicBoolean();
        final AtomicReference<List<Map<String, Object>>> rows = new AtomicReference<>(List.of());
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
            if (encrypted && "GET".equals(exchange.getRequestMethod())) {
                String query = exchange.getRequestURI().getRawQuery();
                assertThat(query).startsWith("querySecret=");
                assertThat(rsa(false, URLDecoder.decode(query.substring("querySecret=".length()), StandardCharsets.UTF_8))).contains("=");
            }
            Object data = switch (path) {
                case "/auth/exchangeAppToken" -> Map.of("appAccessToken", "app", "expiresIn", 2);
                case "/auth/third/saas/getSaasAccessToken" -> Map.of("saasAccessToken", "team", "expiresIn", 7);
                case "/team/v1/person/page", "/issue/v1/authorityConfig/page" -> List.of();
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
                case "/issue/v1/authorityConfig/add" -> "1234567890123456789";
                case "/issue/v1/authorityConfig/delete" -> true;
                case "/issue/v1/issuedJob/manualIssue" -> {
                    issues.add(body);
                    yield "BATCH-" + issues.size();
                }
                case "/issue/v1/issuedJob/batchDetailPage" -> rows.get();
                default -> "unexpected";
            };
            int code = data.equals("unexpected") ? 400014 : path.endsWith("/manualIssue") && offline.get() ? 160101 : 0;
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
