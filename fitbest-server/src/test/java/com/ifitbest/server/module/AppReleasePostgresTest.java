package com.ifitbest.server.module;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.fasterxml.jackson.databind.JsonNode;
import com.ifitbest.server.common.auth.JwtCodec;
import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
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

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@EnabledIfEnvironmentVariable(named = "FITBEST_SYNC_PG_URL", matches = ".+")
class AppReleasePostgresTest {
    private static final String ADMIN = "/api/v1/admin/system/app-releases";
    private static final String LATEST = "/api/v1/app-releases/latest?platform=";
    private static final String IOS_URL = "https://downloads.example.com/ios";
    private static final String ANDROID_URL = "https://downloads.example.com/android";

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry properties) {
        properties.add("spring.datasource.url", () -> System.getenv("FITBEST_SYNC_PG_URL"));
        properties.add("spring.datasource.username", () -> System.getenv("FITBEST_SYNC_PG_USER"));
        properties.add("spring.datasource.password", () -> System.getenv("FITBEST_SYNC_PG_PASSWORD"));
    }

    @Autowired JdbcTemplate db;
    @Autowired JwtCodec jwt;
    @Autowired TestRestTemplate http;

    @Test
    void publishIsScopedByPlatformAndOnlyEnabledVersionsWithDownloadsArePublic() {
        UUID org = UUID.randomUUID();
        UUID owner = UUID.randomUUID();
        UUID orgAdmin = UUID.randomUUID();
        String fixture = "app-release-" + org;
        var channels = db.queryForList("select * from app_release_channels");
        db.update("insert into orgs (id, name, code) values (?, 'Release test', ?)", org, org.toString());
        try {
            String platform = token(org, owner, "super");
            String limited = token(org, orgAdmin, "org_admin");
            String list = ADMIN + "?platform=ios";
            assertThat(http.getForEntity(list, JsonNode.class).getStatusCode().value()).isEqualTo(401);
            assertThat(send(HttpMethod.GET, list, limited, null).getStatusCode().value()).isEqualTo(403);
            assertThat(send(HttpMethod.GET, list + "&pageSize=0", platform, null).getStatusCode().value()).isEqualTo(400);
            assertThat(send(HttpMethod.POST, ADMIN, limited, Map.of("platform", "ios",
                "content", content(fixture, 1011))).getStatusCode().value()).isEqualTo(403);
            assertThat(latest("web").getStatusCode().value()).isEqualTo(400);

            assertThat(send(HttpMethod.POST, ADMIN, platform, Map.of("platform", "ios",
                "content", Map.of("versionName", fixture, "buildNumber", 1011,
                    "notes", Map.of("en", "Only English")))).getStatusCode().value()).isEqualTo(400);
            assertThat(send(HttpMethod.POST, ADMIN, platform, Map.of("platform", "ios",
                "content", Map.of("versionName", fixture, "buildNumber", 1011.5,
                    "notes", Map.of("zh-CN", "测试")))).getStatusCode().value()).isEqualTo(400);
            var firstContent = content(fixture + "-first", 1011);
            JsonNode first = ok(send(HttpMethod.POST, ADMIN, platform, Map.of("platform", "ios", "content", firstContent)));
            assertThat(first.path("status").asText()).isEqualTo("draft");
            String firstPath = ADMIN + "/" + first.path("id").asLong();
            assertThat(status(platform, firstPath, first, true).getStatusCode().value()).isEqualTo(409);
            assertThat(latest("ios").getStatusCode().value()).isEqualTo(204);
            assertThat(send(HttpMethod.POST, ADMIN, platform,
                Map.of("platform", "ios", "content", firstContent)).getStatusCode().value()).isEqualTo(409);

            int iosRevision = channelRevision(channels, "ios");
            int androidRevision = channelRevision(channels, "android");
            assertThat(download(platform, "ios", iosRevision, "http://downloads.example.com").getStatusCode().value())
                .isEqualTo(400);
            assertThat(download(platform, "ios", iosRevision, IOS_URL).getStatusCode().value()).isEqualTo(200);
            assertThat(download(platform, "ios", iosRevision, ANDROID_URL).getStatusCode().value()).isEqualTo(409);
            var published = ok(status(platform, firstPath, first, true));
            assertThat(published.path("status").asText()).isEqualTo("enabled");
            var firstUpdate = latest("ios");
            assertThat(firstUpdate.getHeaders().getCacheControl()).isEqualTo("no-store");
            assertThat(ok(firstUpdate).path("downloadUrl").asText()).isEqualTo(IOS_URL);
            assertThat(latest("android").getStatusCode().value()).isEqualTo(204);

            var android = ok(send(HttpMethod.POST, ADMIN, platform,
                Map.of("platform", "android", "content", content(fixture + "-android", 1011))));
            assertThat(download(platform, "android", androidRevision, ANDROID_URL).getStatusCode().value()).isEqualTo(200);
            ok(status(platform, ADMIN + "/" + android.path("id").asLong(), android, true));

            var newer = ok(send(HttpMethod.POST, ADMIN, platform, Map.of(
                "platform", "ios", "content", content(fixture + "-next", 1012))));
            assertThat(ok(latest("ios")).path("buildNumber").asInt()).isEqualTo(1011);
            String newerPath = ADMIN + "/" + newer.path("id").asLong();
            var enabled = ok(status(platform, newerPath, newer, true));
            assertThat(ok(latest("ios")).path("buildNumber").asInt()).isEqualTo(1012);
            assertThat(send(HttpMethod.PUT, newerPath, platform, Map.of(
                "revision", enabled.path("revision").asInt(), "content", content("wrong-name", 1012)))
                .getStatusCode().value()).isEqualTo(409);
            var edited = ok(send(HttpMethod.PUT, newerPath, platform, Map.of(
                "revision", enabled.path("revision").asInt(), "content", Map.of("versionName", fixture + "-next",
                    "buildNumber", 1012, "notes", Map.of("zh-CN", "新说明", "en", "Corrected notes")))));
            assertThat(ok(latest("ios")).at("/notes/en").asText()).isEqualTo("Corrected notes");
            assertThat(status(platform, newerPath, enabled, false).getStatusCode().value()).isEqualTo(409);
            assertThat(ok(status(platform, newerPath, edited, false)).path("status").asText()).isEqualTo("disabled");
            assertThat(ok(latest("ios")).path("buildNumber").asInt()).isEqualTo(1011);
            assertThat(ok(latest("android")).path("downloadUrl").asText()).isEqualTo(ANDROID_URL);

            var state = ok(send(HttpMethod.GET, list + "&pageSize=1", platform, null));
            assertThat(state.path("total").asInt()).isEqualTo(2);
            assertThat(state.path("items").size()).isEqualTo(1);
            assertThat(state.at("/channels/0/effectiveVersion/buildNumber").asInt()).isEqualTo(1011);
            assertThat(db.queryForList("select action from audit_logs where admin_id = ? order by action",
                String.class, owner)).containsExactly(
                "app_release.create", "app_release.create", "app_release.create", "app_release.disable",
                "app_release.download", "app_release.download", "app_release.edit",
                "app_release.publish", "app_release.publish", "app_release.publish");
        } finally {
            db.update("delete from app_releases where version_name like ?", fixture + "%");
            for (var channel : channels) {
                db.update("update app_release_channels set download_url = ?, revision = ? where platform = ?",
                    channel.get("download_url"), channel.get("revision"), channel.get("platform"));
            }
            db.update("delete from audit_logs where admin_id in (?, ?)", owner, orgAdmin);
            db.update("delete from admin_users where id in (?, ?)", owner, orgAdmin);
            db.update("delete from orgs where id = ?", org);
        }
    }

    private int channelRevision(List<Map<String, Object>> channels, String platform) {
        return (int) channels.stream().filter(c -> platform.equals(c.get("platform"))).findFirst().orElseThrow().get("revision");
    }

    private String token(UUID org, UUID id, String role) {
        db.update("""
            insert into admin_users (id, org_id, name, phone, password_hash, role)
            values (?, ?, ?, ?, 'fixture', cast(? as "AdminRole"))
            """, id, org, role, id.toString(), role);
        return jwt.signAdmin(new AdminPayload(id.toString(), role, org.toString(), null, 0));
    }

    private static Map<String, Object> content(String name, int build) {
        return Map.of("versionName", name, "buildNumber", build, "notes", Map.of("zh-CN", "更新说明"));
    }

    private ResponseEntity<JsonNode> latest(String platform) {
        return http.getForEntity(LATEST + platform, JsonNode.class);
    }

    private ResponseEntity<JsonNode> download(String token, String platform, int revision, String url) {
        return send(HttpMethod.PUT, ADMIN + "/channels/" + platform, token, Map.of("revision", revision, "downloadUrl", url));
    }

    private ResponseEntity<JsonNode> status(String token, String path, JsonNode release, boolean enabled) {
        return send(HttpMethod.PUT, path + "/status", token,
            Map.of("revision", release.path("revision").asInt(), "enabled", enabled));
    }

    private ResponseEntity<JsonNode> send(HttpMethod method, String path, String token, Object body) {
        var headers = new HttpHeaders();
        headers.setBearerAuth(token);
        return http.exchange(path, method, new HttpEntity<>(body, headers), JsonNode.class);
    }

    private static JsonNode ok(ResponseEntity<JsonNode> response) {
        assertThat(response.getStatusCode().value()).as("response %s", response.getBody()).isEqualTo(200);
        return response.getBody();
    }
}
