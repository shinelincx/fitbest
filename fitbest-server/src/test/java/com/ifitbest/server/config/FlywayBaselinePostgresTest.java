package com.ifitbest.server.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.sql.DriverManager;
import java.util.UUID;

import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.FlywayException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

@EnabledIfEnvironmentVariable(named = "FITBEST_SYNC_PG_URL", matches = ".+")
class FlywayBaselinePostgresTest {
    private final String url = System.getenv("FITBEST_SYNC_PG_URL");
    private final String user = System.getenv("FITBEST_SYNC_PG_USER");
    private final String password = System.getenv("FITBEST_SYNC_PG_PASSWORD");

    @Test
    void rejectsOlderSchemaBeforeRecordingTheBaseline() throws Exception {
        String schema = testSchema();
        try {
            prepareLegacy(schema, "4");
            assertThatThrownBy(() -> guarded(schema).migrate())
                .isInstanceOf(FlywayException.class).hasStackTraceContaining("旧库未达到 V5")
                .hasStackTraceContaining("device_sessions.id");
            assertThat(exists(schema, "flyway_schema_history")).isFalse();
        } finally {
            dropFixture(schema);
        }
    }

    @Test
    void completeLegacySchemaBaselinesAndRunsLaterMigrations() throws Exception {
        String schema = testSchema();
        try {
            prepareLegacy(schema, "5");
            UUID org = UUID.randomUUID();
            UUID admin = UUID.randomUUID();
            try (var connection = DriverManager.getConnection(url, user, password);
                 var statement = connection.prepareStatement(
                     "insert into " + schema + ".orgs (id, name, code) values (?, 'Legacy', 'legacy')");
                 var account = connection.prepareStatement(
                     "insert into " + schema + ".admin_users (id, org_id, name, phone, password_hash) "
                         + "values (?, ?, 'Legacy admin', '13900000999', 'legacy-hash')")) {
                statement.setObject(1, org);
                statement.executeUpdate();
                account.setObject(1, admin);
                account.setObject(2, org);
                account.executeUpdate();
            }
            guarded(schema).migrate();
            assertThat(exists(schema, "deleted_session_keys")).isTrue();
            assertThat(exists(schema, "machine_type_dictionary")).isTrue();
            assertThat(exists(schema, "website_publications")).isTrue();
            assertThat(exists(schema, "feedback")).isTrue();
            assertThat(exists(schema, "feedback_attachments")).isTrue();
            assertThat(exists(schema, "feedback_history")).isTrue();
            assertThat(exists(schema, "machine_navigation")).isTrue();
            assertThat(exists(schema, "legacy_machine_navigation_rules")).isTrue();
            assertThat(guarded(schema).info().pending()).isEmpty();
            try (var connection = DriverManager.getConnection(url, user, password);
                 var statement = connection.prepareStatement(
                     "select password_hash, session_version, site_editor, site_publisher, feedback_manager from "
                         + schema + ".admin_users where id = ?")) {
                statement.setObject(1, admin);
                try (var result = statement.executeQuery()) {
                    assertThat(result.next()).isTrue();
                    assertThat(result.getString(1)).isEqualTo("legacy-hash");
                    assertThat(result.getLong(2)).isZero();
                    assertThat(result.getBoolean(3)).isFalse();
                    assertThat(result.getBoolean(4)).isFalse();
                    assertThat(result.getBoolean(5)).isFalse();
                }
            }
        } finally {
            dropFixture(schema);
        }
    }

    @Test
    void preservesLegacyCmReportKeysAndDeletionMarkersWhenUpgradingV41() throws Exception {
        String schema = testSchema();
        try {
            prepareLegacy(schema, "41");
            try (var connection = DriverManager.getConnection(url, user, password);
                 var statement = connection.createStatement()) {
                statement.execute("set search_path to " + schema);
                statement.executeUpdate("""
                    INSERT INTO cm_devices (serial_no, name, key_hash, report_signing_key_id, report_signing_key)
                    VALUES ('active', 'Device', repeat('a', 64), 'factory', decode('abcd', 'hex'))
                    """);
                statement.executeUpdate("""
                    INSERT INTO cm_devices (serial_no, name, key_hash, disabled_at)
                    VALUES ('disabled', 'Device', repeat('b', 64), CURRENT_TIMESTAMP)
                    """);
                statement.executeUpdate("""
                    INSERT INTO cm_body_measurements (id, device_sn, info_id, deleted_at)
                    VALUES ('00000000-0000-4000-8000-000000000042', 'active', 'old-tombstone', CURRENT_TIMESTAMP)
                    """);
                prepareLegacy(schema, "42");
                try (var devices = statement.executeQuery("""
                    SELECT report_signing_key_id, encode(report_signing_key, 'hex'), report_signing_revoked_at
                    FROM cm_devices ORDER BY serial_no
                    """)) {
                    assertThat(devices.next()).isTrue();
                    assertThat(devices.getString(1)).isEqualTo("factory");
                    assertThat(devices.getString(2)).isEqualTo("abcd");
                    assertThat(devices.getObject(3)).isNull();
                    assertThat(devices.next()).isTrue();
                    assertThat(devices.getObject(3)).isNotNull();
                    assertThat(devices.next()).isFalse();
                }
                try (var rows = statement.executeQuery("""
                    SELECT deleted_at, measurement_local_date FROM cm_body_measurements WHERE info_id = 'old-tombstone'
                    """)) {
                    assertThat(rows.next()).isTrue();
                    assertThat(rows.getObject(1)).isNotNull();
                    assertThat(rows.getObject(2)).isNull();
                }
            }
        } finally {
            dropFixture(schema);
        }
    }

    @Test
    void addsEquipmentCatalogToAnExistingV20Database() throws Exception {
        String schema = testSchema();
        try {
            Flyway.configure().dataSource(url, user, password).defaultSchema(schema)
                .target("20").load().migrate();
            var release = Flyway.configure().dataSource(url, user, password).defaultSchema(schema)
                .target("20.1").load();
            assertThat(release.migrate().migrationsExecuted).isEqualTo(1);
            assertThat(release.info().current().getVersion().getVersion()).isEqualTo("20.1");
            assertThat(exists(schema, "equipment_catalog")).isTrue();
            assertThat(exists(schema, "equipment_media")).isTrue();
            assertThat(exists(schema, "machine_navigation")).isTrue();
        } finally {
            dropFixture(schema);
        }
    }

    @Test
    void givesExistingCoursesIndependentDraftAndPublishedMedia() throws Exception {
        String schema = testSchema();
        try {
            prepareLegacy(schema, "20.1");
            try (var connection = DriverManager.getConnection(url, user, password);
                 var statement = connection.createStatement()) {
                statement.execute("set search_path to " + schema);
                statement.executeUpdate("""
                    update equipment_catalog set entries = '[
                      {"id":"00000000-0000-0000-0000-000000000001","kind":"VOD","revision":3,
                       "draft":{"mediaId":"00000000-0000-0000-0000-000000000002","durationSeconds":50,"imageUrl":"https://example.com/old"},
                       "published":{"mediaId":"00000000-0000-0000-0000-000000000003","durationSeconds":35,"imageId":"00000000-0000-0000-0000-000000000004"}},
                      {"id":"00000000-0000-0000-0000-000000000005","kind":"COURSE","revision":5,
                       "draft":{"videoId":"00000000-0000-0000-0000-000000000001","mediaId":null,"imageId":"00000000-0000-0000-0000-000000000006"},
                       "published":{"videoId":"00000000-0000-0000-0000-000000000001","segments":[{"title":"热身","seconds":15}]}}
                    ]' where id = 1
                    """);
                prepareLegacy(schema, "20.2");
                try (var actual = statement.executeQuery("""
                    select entries #>> '{1,draft,mediaId}', entries #>> '{1,published,mediaId}',
                           entries #>> '{1,draft,imageId}', entries #>> '{1,published,imageId}',
                           entries #>> '{1,published,durationSeconds}', entries #>> '{1,revision}',
                           entries #>> '{1,published,segments,0,title}',
                           (entries #> '{0,draft}') ? 'imageUrl', (entries #> '{1,published}') ? 'videoId'
                    from equipment_catalog where id = 1
                    """)) {
                    assertThat(actual.next()).isTrue();
                    assertThat(actual.getString(1)).isEqualTo("00000000-0000-0000-0000-000000000002");
                    assertThat(actual.getString(2)).isEqualTo("00000000-0000-0000-0000-000000000003");
                    assertThat(actual.getString(3)).isEqualTo("00000000-0000-0000-0000-000000000006");
                    assertThat(actual.getString(4)).isEqualTo("00000000-0000-0000-0000-000000000004");
                    assertThat(actual.getInt(5)).isEqualTo(35);
                    assertThat(actual.getInt(6)).isEqualTo(6);
                    assertThat(actual.getString(7)).isEqualTo("热身");
                    assertThat(actual.getBoolean(8)).isFalse();
                    assertThat(actual.getBoolean(9)).isFalse();
                }
            }
        } finally {
            dropFixture(schema);
        }
    }

    @Test
    void archivesRetiredCourseSnapshotsWithoutChangingActiveVideoOrMedia() throws Exception {
        String schema = testSchema();
        try {
            prepareLegacy(schema, "20.4");
            try (var connection = DriverManager.getConnection(url, user, password);
                 var statement = connection.createStatement()) {
                statement.execute("set search_path to " + schema);
                statement.executeUpdate("""
                    insert into equipment_media(id, content_type, byte_count, ready)
                    values ('10000000-0000-0000-0000-000000000003','video/mp4',32,true)
                    """);
                statement.executeUpdate("""
                    update equipment_catalog set entries = '[
                      {"id":"10000000-0000-0000-0000-000000000001","kind":"VOD","revision":3,
                       "draft":{"title":"点播"},"published":{"mediaId":"10000000-0000-0000-0000-000000000003"}},
                      {"id":"10000000-0000-0000-0000-000000000002","kind":"COURSE","revision":5,
                       "draft":{"title":"原课程草稿"},"published":{"title":"已发布课程","mediaId":"10000000-0000-0000-0000-000000000003"}}
                    ]' where id = 1
                    """);
                prepareLegacy(schema, "20.5");
                try (var actual = statement.executeQuery("""
                    select jsonb_array_length(catalog.entries), entries #>> '{0,published,mediaId}',
                           archive.entry #>> '{draft,title}', archive.entry #>> '{published,title}',
                           archive.entry #>> '{published,mediaId}', archive.entry ->> 'revision', media.ready
                      from equipment_catalog catalog cross join equipment_course_archive archive
                      join equipment_media media on media.id::text = (archive.entry #>> '{published,mediaId}')
                      where catalog.id = 1 and archive.id = '10000000-0000-0000-0000-000000000002'
                    """)) {
                    assertThat(actual.next()).isTrue();
                    assertThat(actual.getInt(1)).isEqualTo(1);
                    assertThat(actual.getString(2)).isEqualTo("10000000-0000-0000-0000-000000000003");
                    assertThat(actual.getString(3)).isEqualTo("原课程草稿");
                    assertThat(actual.getString(4)).isEqualTo("已发布课程");
                    assertThat(actual.getString(5)).isEqualTo(actual.getString(2));
                    assertThat(actual.getInt(6)).isEqualTo(5);
                    assertThat(actual.getBoolean(7)).isTrue();
                }
            }
        } finally {
            dropFixture(schema);
        }
    }

    @Test
    void upgradesExistingNavigationNamesAndKeepsThePreviouslyRenderedOrder() throws Exception {
        String schema = testSchema();
        try {
            prepareLegacy(schema, "19");
            try (var connection = DriverManager.getConnection(url, user, password);
                 var statement = connection.createStatement()) {
                statement.execute("set search_path to " + schema);
                statement.executeUpdate("""
                    update machine_navigation
                    set config = jsonb_set(jsonb_set(jsonb_set(config,
                        '{machineTypes,2,names,zh-CN}', '"自定义滑雪"'::jsonb),
                        '{machineTypes,2,visible}', 'false'::jsonb),
                        '{machineTypes,3,sortOrder}', '200'::jsonb)
                    where id = 1
                    """);
                prepareLegacy(schema, "20");
                try (var result = statement.executeQuery("""
                    select config #>> '{machineTypes,0,names,zh-CN}',
                           config #>> '{machineTypes,5,names,zh-CN}',
                           config #>> '{machineTypes,5,visible}',
                           config #>> '{machineTypes,6,code}',
                           config #>> '{machineTypes,7,code}',
                           config #>> '{bleRules,0,preferredProtocol}',
                           jsonb_array_length(config->'resistanceDisabledPatterns')
                    from machine_navigation where id = 1
                    """)) {
                    assertThat(result.next()).isTrue();
                    assertThat(result.getString(1)).isNull();
                    assertThat(result.getString(2)).isEqualTo("自定义滑雪");
                    assertThat(result.getBoolean(3)).isFalse();
                    assertThat(result.getString(4)).isEqualTo("upright");
                    assertThat(result.getString(5)).isEqualTo("bike");
                    assertThat(result.getString(6)).isEqualTo("PRIVATE");
                    assertThat(result.getInt(7)).isEqualTo(15);
                }
            }
        } finally {
            dropFixture(schema);
        }
    }

    @Test
    void releasesOnlyPreviouslyDeletedAccountsPhoneIdentities() throws Exception {
        String schema = testSchema();
        try {
            prepareLegacy(schema, "35");
            try (var connection = DriverManager.getConnection(url, user, password);
                 var statement = connection.createStatement()) {
                statement.execute("set search_path to " + schema);
                statement.executeUpdate("""
                    insert into users(id, nickname, status, updated_at)
                    values ('10000000-0000-0000-0000-000000000001', '已注销用户', 'deleted', now()),
                           ('10000000-0000-0000-0000-000000000002', '有效用户', 'active', now())
                    """);
                statement.executeUpdate("""
                    insert into user_identities(id, user_id, type, identifier)
                    values ('20000000-0000-0000-0000-000000000001',
                            '10000000-0000-0000-0000-000000000001', 'phone', '13500000001'),
                           ('20000000-0000-0000-0000-000000000002',
                            '10000000-0000-0000-0000-000000000001', 'email', 'deleted@example.test'),
                           ('20000000-0000-0000-0000-000000000003',
                            '10000000-0000-0000-0000-000000000002', 'phone', '13500000002')
                    """);
                statement.executeUpdate("""
                    insert into sessions(id, user_id, machine_type, started_at)
                    values ('30000000-0000-0000-0000-000000000001',
                            '10000000-0000-0000-0000-000000000001', 'treadmill', now())
                    """);
                prepareLegacy(schema, "36");
                try (var rows = statement.executeQuery("select identifier from user_identities order by identifier")) {
                    assertThat(rows.next()).isTrue();
                    assertThat(rows.getString(1)).isEqualTo("13500000002");
                    assertThat(rows.next()).isTrue();
                    assertThat(rows.getString(1)).isEqualTo("deleted@example.test");
                    assertThat(rows.next()).isFalse();
                }
                try (var rows = statement.executeQuery("""
                    select status from users u join sessions s on s.user_id = u.id
                    where s.id = '30000000-0000-0000-0000-000000000001'
                    """)) {
                    assertThat(rows.next()).isTrue();
                    assertThat(rows.getString(1)).isEqualTo("deleted");
                }
            }
        } finally {
            dropFixture(schema);
        }
    }

    @Test
    void retainsTheDeviceSourceAndDeleteTombstonesWhenUpgradingForMobileReports() throws Exception {
        String schema = testSchema();
        try {
            prepareLegacy(schema, "36");
            try (var connection = DriverManager.getConnection(url, user, password);
                 var statement = connection.createStatement()) {
                statement.execute("set search_path to " + schema);
                statement.executeUpdate("""
                    insert into cm_devices(serial_no, name, key_hash, registered_at)
                    values ('CM-LEGACY', '历史 CM', repeat('0', 64), now())
                    """);
                statement.executeUpdate("""
                    insert into cm_body_measurements(id, device_sn, info_id, cm_uid, result_type, weight_kg, device_data)
                    values ('30000000-0000-0000-0000-000000000011', 'CM-LEGACY', 'active',
                            '20000000-0000-0000-0000-000000000011', 'weight_only', 75, '{"weightKg":75}')
                    """);
                statement.executeUpdate("""
                    insert into cm_body_measurements(id, device_sn, info_id, deleted_at)
                    values ('30000000-0000-0000-0000-000000000012', 'CM-LEGACY', 'deleted', now())
                    """);
                prepareLegacy(schema, "37");
                try (var rows = statement.executeQuery("""
                    select info_id, source, weight_kg, deleted_at is not null
                    from cm_body_measurements order by info_id
                    """)) {
                    assertThat(rows.next()).isTrue();
                    assertThat(rows.getString(1)).isEqualTo("active");
                    assertThat(rows.getString(2)).isEqualTo("DEVICE_UPLOAD");
                    assertThat(rows.getInt(3)).isEqualTo(75);
                    assertThat(rows.getBoolean(4)).isFalse();
                    assertThat(rows.next()).isTrue();
                    assertThat(rows.getString(1)).isEqualTo("deleted");
                    assertThat(rows.getString(2)).isEqualTo("DEVICE_UPLOAD");
                    assertThat(rows.getBoolean(4)).isTrue();
                    assertThat(rows.next()).isFalse();
                }
            }
        } finally {
            dropFixture(schema);
        }
    }

    private void prepareLegacy(String schema, String version) {
        Flyway.configure().dataSource(url, user, password).defaultSchema(schema)
            .table("fixture_migrations").target(version).load().migrate();
    }

    private Flyway guarded(String schema) {
        return Flyway.configure().dataSource(url, user, password).defaultSchema(schema)
            .baselineOnMigrate(true).baselineVersion("5").callbacks(new FlywayBaselineGuard()).load();
    }

    private static String testSchema() {
        return "fitbest_test_" + UUID.randomUUID().toString().replace("-", "");
    }

    private boolean exists(String schema, String table) throws Exception {
        try (var connection = DriverManager.getConnection(url, user, password);
             var statement = connection.prepareStatement("select to_regclass(?) is not null")) {
            statement.setString(1, schema + "." + table);
            try (var result = statement.executeQuery()) {
                result.next();
                return result.getBoolean(1);
            }
        }
    }

    private void dropFixture(String schema) throws Exception {
        try (var connection = DriverManager.getConnection(url, user, password); var statement = connection.createStatement()) {
            statement.executeUpdate("drop schema if exists " + schema + " cascade");
        }
    }
}
