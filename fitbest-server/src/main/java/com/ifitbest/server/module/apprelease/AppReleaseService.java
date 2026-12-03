package com.ifitbest.server.module.apprelease;

import java.net.URI;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import com.ifitbest.server.common.error.BizException;
import com.ifitbest.server.infra.persistence.AdminUser;
import com.ifitbest.server.module.admin.SystemAdminService;
import com.ifitbest.server.module.admin.SystemAudit;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AppReleaseService {
    private static final String DRAFT = "draft";
    private static final String ENABLED = "enabled";
    private static final String DISABLED = "disabled";
    private static final String DEFAULT_LOCALE = "zh-CN";
    private static final Set<String> LOCALES = Set.of(DEFAULT_LOCALE, "en", "ja", "ko", "es", "de", "fr");
    private static final TypeReference<Map<String, String>> NOTE_TYPE = new TypeReference<>() {};

    private final JdbcTemplate jdbc;
    private final ObjectMapper json;
    private final SystemAdminService accounts;
    private final SystemAudit audit;

    public AppReleaseService(JdbcTemplate jdbc, ObjectMapper json, SystemAdminService accounts, SystemAudit audit) {
        this.jdbc = jdbc;
        this.json = json;
        this.accounts = accounts;
        this.audit = audit;
    }

    public record Release(long id, String platform, String versionName, int buildNumber, Map<String, String> notes,
                          String status, int revision, OffsetDateTime createdAt) {}
    public record Version(String versionName, int buildNumber) {}
    public record Channel(String platform, String downloadUrl, int revision, Version effectiveVersion) {}
    public record State(List<Channel> channels, List<Release> items, long total) {}
    public record Update(String versionName, int buildNumber, Map<String, String> notes, String downloadUrl) {}

    public Optional<Update> latest(String platform) {
        checkPlatform(platform);
        return jdbc.query("""
            select r.version_name, r.build_number, r.notes, c.download_url
            from app_releases r join app_release_channels c on c.platform = r.platform
            where r.platform = ? and r.status = 'enabled' and c.download_url is not null
            order by r.build_number desc limit 1
            """, (rs, row) -> new Update(rs.getString("version_name"), rs.getInt("build_number"),
            readNotes(rs.getString("notes")), rs.getString("download_url")), platform).stream().findFirst();
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public State list(AdminPayload payload, String platform, int page, int pageSize) {
        platformAdmin(payload);
        checkPlatform(platform);
        List<Channel> channels = jdbc.query("""
            select c.platform, c.download_url, c.revision, r.version_name, r.build_number
            from app_release_channels c
            left join lateral (
                select version_name, build_number from app_releases
                where platform = c.platform and status = 'enabled'
                order by build_number desc limit 1
            ) r on true
            order by c.platform desc
            """, (rs, row) -> {
                String name = rs.getString("version_name");
                Version effective = name == null ? null : new Version(name, rs.getInt("build_number"));
                return new Channel(rs.getString("platform"), rs.getString("download_url"), rs.getInt("revision"), effective);
            });
        List<Release> items = jdbc.query("""
            select * from app_releases where platform = ? order by build_number desc limit ? offset ?
            """, this::mapRelease, platform, pageSize, (page - 1L) * pageSize);
        long total = jdbc.queryForObject("select count(*) from app_releases where platform = ?", Long.class, platform);
        return new State(channels, items, total);
    }

    @Transactional
    public Release create(AdminPayload payload, String platform, AppReleaseController.Content input) {
        AdminUser actor = platformAdmin(payload);
        checkPlatform(platform);
        String versionName = cleanVersionName(input.versionName());
        String notes = writeNotes(input.notes());
        Release created;
        try {
            created = jdbc.queryForObject("""
                insert into app_releases (platform, version_name, build_number, notes)
                values (?, ?, ?, cast(? as jsonb)) returning *
                """, this::mapRelease, platform, versionName, input.buildNumber().intValueExact(), notes);
        } catch (DuplicateKeyException e) {
            throw BizException.conflict("该平台已存在此内部版本号");
        }
        record(actor, "create", created);
        return created;
    }

    @Transactional
    public Release edit(AdminPayload payload, long id, AppReleaseController.Edit input) {
        AdminUser actor = platformAdmin(payload);
        Release current = forUpdate(id, input.revision());
        String versionName = cleanVersionName(input.content().versionName());
        int buildNumber = input.content().buildNumber().intValueExact();
        if (!DRAFT.equals(current.status()) &&
            (!current.versionName().equals(versionName) || buildNumber != current.buildNumber())) {
            throw BizException.conflict("已发布版本的版本名称和内部版本号不能修改");
        }
        String notes = writeNotes(input.content().notes());
        Release saved;
        try {
            saved = jdbc.queryForObject("""
                update app_releases set version_name = ?, build_number = ?, notes = cast(? as jsonb),
                    revision = revision + 1 where id = ? returning *
                """, this::mapRelease, versionName, buildNumber, notes, id);
        } catch (DuplicateKeyException e) {
            throw BizException.conflict("该平台已存在此内部版本号");
        }
        record(actor, "edit", saved);
        return saved;
    }

    @Transactional
    public Release status(AdminPayload payload, long id, AppReleaseController.Status input) {
        AdminUser actor = platformAdmin(payload);
        Release current = forUpdate(id, input.revision());
        String status = input.enabled() ? ENABLED : DISABLED;
        if (status.equals(current.status())) return current;
        if (DRAFT.equals(current.status()) && !input.enabled()) {
            throw BizException.conflict("草稿尚未发布");
        }
        if (input.enabled() && jdbc.queryForObject(
            "select download_url from app_release_channels where platform = ?", String.class, current.platform()) == null) {
            throw BizException.conflict("请先配置该平台的下载地址");
        }
        Release saved = jdbc.queryForObject("""
            update app_releases set status = ?, revision = revision + 1 where id = ? returning *
            """, this::mapRelease, status, id);
        String action = input.enabled() ? (DRAFT.equals(current.status()) ? "publish" : "enable") : "disable";
        record(actor, action, saved);
        return saved;
    }

    @Transactional
    public void saveDownload(AdminPayload payload, String platform, AppReleaseController.Download input) {
        AdminUser actor = platformAdmin(payload);
        checkPlatform(platform);
        String url = input.downloadUrl().strip();
        try {
            URI uri = URI.create(url);
            if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null
                || uri.getRawUserInfo() != null || uri.getPort() > 65535) {
                throw new IllegalArgumentException();
            }
        } catch (IllegalArgumentException e) {
            throw BizException.badRequest("下载地址必须为有效的 HTTPS 链接");
        }
        if (jdbc.update("""
            update app_release_channels set download_url = ?, revision = revision + 1
            where platform = ? and revision = ?
            """, url, platform, input.revision()) == 0) {
            throw BizException.conflict("下载地址已被修改，请刷新后重试");
        }
        audit.record(actor, null, null, "app_release.download", "app_release_channel", platform,
            Map.of("platform", platform));
    }

    private AdminUser platformAdmin(AdminPayload payload) {
        AdminUser actor = accounts.current(payload);
        SystemAdminService.requirePlatform(actor);
        return actor;
    }

    private static void checkPlatform(String platform) {
        if (!"ios".equals(platform) && !"android".equals(platform)) {
            throw BizException.badRequest("请选择 iOS 或 Android");
        }
    }

    private static String cleanVersionName(String value) {
        String versionName = value.strip();
        if (versionName.isEmpty() || versionName.indexOf(0) >= 0) {
            throw BizException.badRequest("请输入有效的版本名称");
        }
        return versionName;
    }

    private Release forUpdate(long id, int revision) {
        Release release = jdbc.query("select * from app_releases where id = ? for update", this::mapRelease, id)
            .stream().findFirst().orElseThrow(() -> BizException.notFound("版本记录不存在"));
        if (release.revision() != revision) throw BizException.conflict("版本记录已被修改，请刷新后重试");
        return release;
    }

    private void record(AdminUser actor, String action, Release release) {
        audit.record(actor, null, null, "app_release." + action, "app_release", Long.toString(release.id()),
            Map.of("platform", release.platform(), "versionName", release.versionName(),
                "buildNumber", release.buildNumber(), "status", release.status()));
    }

    private Release mapRelease(ResultSet rs, int row) throws SQLException {
        return new Release(rs.getLong("id"), rs.getString("platform"), rs.getString("version_name"),
            rs.getInt("build_number"), readNotes(rs.getString("notes")), rs.getString("status"),
            rs.getInt("revision"), rs.getObject("created_at", OffsetDateTime.class));
    }

    private String writeNotes(Map<String, String> input) {
        Map<String, String> notes = new LinkedHashMap<>();
        input.forEach((locale, value) -> {
            if (!LOCALES.contains(locale)) throw BizException.badRequest("更新说明包含不支持的语言");
            if (value == null || value.isBlank()) return;
            String note = value.strip();
            if (note.length() > 4000 || note.indexOf(0) >= 0) {
                throw BizException.badRequest("每种语言的更新说明最多 4000 字符，且需为有效文本");
            }
            notes.put(locale, note);
        });
        if (!notes.containsKey(DEFAULT_LOCALE)) throw BizException.badRequest("请填写简体中文更新说明");
        return json.valueToTree(notes).toString();
    }

    private Map<String, String> readNotes(String value) {
        try {
            return json.readValue(value, NOTE_TYPE);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("App release notes are invalid", e);
        }
    }
}
