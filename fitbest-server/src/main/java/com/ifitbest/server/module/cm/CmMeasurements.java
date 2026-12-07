package com.ifitbest.server.module.cm;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.ObjectReader;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.ifitbest.server.common.error.BizException;
import com.ifitbest.server.common.util.Times;
import com.ifitbest.server.infra.persistence.User;
import com.ifitbest.server.infra.persistence.UserRepo;
import com.ifitbest.server.infra.persistence.UserSessionRepo;
import java.io.IOException;
import java.math.BigDecimal;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class CmMeasurements {
    public enum Source { DEVICE_UPLOAD, MOBILE_QR_IMPORT }

    private static final String SELECT = """
        SELECT r.id, r.user_id, r.device_sn, r.info_id, r.measured_at, r.received_at, r.deleted_at,
            r.result_type, r.weight_kg, r.fat_percentage, r.bmi, r.heart_rate, r.source, r.measurement_local_date
        """;
    private static final String FROM = " FROM cm_body_measurements r ";
    private static final RowMapper<Summary> SUMMARY = (row, i) -> new Summary(
        row.getObject("id", UUID.class), readTime(row, "measured_at"), row.getObject("measurement_local_date", LocalDate.class),
        readTime(row, "received_at"), row.getString("result_type"),
        row.getBigDecimal("weight_kg"), row.getBigDecimal("fat_percentage"), row.getBigDecimal("bmi"),
        row.getObject("heart_rate", Integer.class));
    private static final RowMapper<AdminRow> ADMIN_ROW = (row, i) -> new AdminRow(SUMMARY.mapRow(row, i),
        row.getObject("user_id", UUID.class), row.getString("device_sn"), row.getString("info_id"),
        readTime(row, "deleted_at"), Source.valueOf(row.getString("source")));

    public record Binding(UUID fitbestUserId, UUID cmUid, String nickname, Integer sex, String birthDate,
                          BigDecimal heightCm, String avatarUrl, List<String> missingFields, List<String> fillableFields) {}
    public record Summary(UUID id, String measuredAt, LocalDate measurementLocalDate, String receivedAt, String resultType,
                          BigDecimal weightKg, BigDecimal fatPercentage, BigDecimal bmi, Integer heartRate) {}
    public record AdminRow(Summary summary, UUID userId, String deviceSn, String infoId, String deletedAt, Source source) {}
    public record Report(Summary summary, Integer sex, Integer age, BigDecimal heightCm,
                         List<CmBodyData.MetricGroup> groups) {}
    public record AdminReport(AdminRow record, UUID cmUid, Report report, String deviceData) {}
    public record Page<T>(List<T> items, long total, int page, int pageSize) {}

    private final JdbcTemplate db;
    private final NamedParameterJdbcTemplate queries;
    private final CmDevices devices;
    private final UserRepo users;
    private final UserSessionRepo sessions;
    private final ObjectReader deviceJson;

    public CmMeasurements(JdbcTemplate db, NamedParameterJdbcTemplate queries, CmDevices devices,
                          UserRepo users, UserSessionRepo sessions, ObjectMapper json) {
        this.db = db;
        this.queries = queries;
        this.devices = devices;
        this.users = users;
        this.sessions = sessions;
        deviceJson = json.readerFor(ObjectNode.class).with(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS,
            DeserializationFeature.FAIL_ON_READING_DUP_TREE_KEY, DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
    }

    @Transactional
    public Binding bind(UUID userId, UUID sessionId, String serialNo, String scanId, String memberId, String key) {
        requireCmSession(sessionId);
        if (memberId != null) throw BizException.badRequest("当前仅支持扫码用户本人体测");
        User user = lockAuthorizedUser(userId, sessionId, serialNo, scanId, key);
        UUID uid = db.queryForObject("""
            INSERT INTO cm_members (device_sn, cm_uid, user_id) VALUES (?, ?, ?)
            ON CONFLICT (device_sn, user_id) DO UPDATE SET active = true
            RETURNING cm_uid
            """, UUID.class, serialNo, UUID.randomUUID(), userId);
        return binding(user, uid);
    }

    @Transactional
    public Binding fillProfile(UUID userId, UUID sessionId, String key, byte[] body) {
        requireCmSession(sessionId);
        var patch = CmProfilePatch.read(parse(body), LocalDate.now(Times.SHANGHAI));
        User user = lockAuthorizedUser(userId, sessionId, patch.deviceSn(), patch.scanId(), key);
        // CM member changes take the same device lock as lockAuthorizedUser.
        UUID uid = db.query("""
            SELECT cm_uid FROM cm_members WHERE device_sn = ? AND user_id = ? AND active
            """, (row, i) -> row.getObject(1, UUID.class), patch.deviceSn(), userId).stream().findFirst()
            .orElseThrow(() -> BizException.forbidden("扫码用户未绑定有效设备成员"));
        patch.fill(user);
        return binding(user, uid);
    }

    private static void requireCmSession(UUID sessionId) {
        if (sessionId == null) throw BizException.forbidden("请使用 CM 设备领取的扫码会话");
    }

    private User lockAuthorizedUser(UUID userId, UUID sessionId, String serialNo, String scanId, String key) {
        if (scanId == null || !scanId.matches("[a-f0-9]{32}")) throw BizException.badRequest("scanId 格式不正确");
        devices.require(serialNo, key, true, false);
        // Account recovery and deletion also lock the user before revoking sessions.
        User user = users.findForUpdate(userId).filter(u -> "active".equals(u.getStatus()))
            .orElseThrow(() -> BizException.unauthorized("账号不可用"));
        var session = sessions.findForUpdate(sessionId).orElse(null);
        if (session == null || !userId.equals(session.getUserId()) || session.getRevokedAt() != null
            || !session.getExpiresAt().isAfter(Times.nowUtc())) {
            throw BizException.unauthorized("设备登录已失效，请重新扫码");
        }
        if (!serialNo.equals(session.getCmDeviceSn()) || !scanId.equals(session.getCmScanId())) {
            throw BizException.forbidden("扫码会话与设备不匹配");
        }
        return user;
    }

    static Integer bindingSex(String gender) {
        return switch (Objects.toString(gender, "")) {
            case "female" -> 0;
            case "male" -> 1;
            default -> null;
        };
    }

    private static Binding binding(User user, UUID uid) {
        Integer sex = bindingSex(user.getGender());
        BigDecimal height = user.getHeightCm();
        if (height != null && (height.compareTo(BigDecimal.valueOf(50)) < 0 || height.compareTo(BigDecimal.valueOf(250)) > 0)) {
            height = null;
        }
        LocalDate birthDate = user.getBirthDate();
        List<String> missing = new ArrayList<>();
        if (sex == null) missing.add("sex");
        if (birthDate == null) missing.add("birthDate");
        if (height == null) missing.add("heightCm");
        List<String> fillable = new ArrayList<>();
        if (user.getGender() == null) fillable.add("sex");
        if (birthDate == null) fillable.add("birthDate");
        if (user.getHeightCm() == null) fillable.add("heightCm");
        return new Binding(user.getId(), uid, user.getNickname(), sex, birthDate == null ? null : birthDate.toString(),
            height, user.getAvatar(), missing, fillable);
    }

    @Transactional
    public void upsertMember(String serialNo, String key, ObjectNode data) {
        devices.require(serialNo, key, true, false);
        UUID uid = CmBodyData.uid(CmBodyData.text(data, "uid"));
        String name = CmBodyData.text(data, "userName");
        if (name.isBlank() || name.length() > 100 || name.chars().anyMatch(Character::isISOControl)) {
            throw BizException.badRequest("userName 格式不正确");
        }
        Long sex = CmBodyData.integer(data, "sex", 0, 1);
        Long birthday = CmBodyData.integer(data, "birthdayTime", -2208988800000L, 253402300799999L);
        BigDecimal height = CmBodyData.number(data, "height");
        Long type = CmBodyData.integer(data, "userType", 0, Integer.MAX_VALUE);
        Long mode = CmBodyData.integer(data, "userMode", 0, Integer.MAX_VALUE);
        int updated = db.update("""
            UPDATE cm_members SET mirror = jsonb_strip_nulls(jsonb_build_object(
                'userName', ?::text, 'sex', ?::integer, 'birthdayTime', ?::bigint, 'height', ?::numeric,
                'userType', ?::integer, 'userMode', ?::integer))
            WHERE device_sn = ? AND cm_uid = ? AND active
                AND EXISTS (SELECT 1 FROM users WHERE users.id = cm_members.user_id AND users.status = 'active')
            """, name, sex, birthday, height, type, mode, serialNo, uid);
        if (updated == 0) throw BizException.notFound("设备成员未绑定或已停用");
    }

    @Transactional
    public void deleteMember(String serialNo, String key, String cmUid) {
        devices.require(serialNo, key, true, false);
        if (db.update("UPDATE cm_members SET active = false, mirror = NULL WHERE device_sn = ? AND cm_uid = ?",
            serialNo, CmBodyData.uid(cmUid)) == 0) throw BizException.notFound("设备成员不存在");
    }

    private record Upload(UUID reportId, boolean deleted, boolean matches) {}

    @Transactional
    public UUID save(String serialNo, String key, ObjectNode data) {
        devices.require(serialNo, key, true, false);
        var measured = CmBodyData.read(data);
        String payload = measured.data().toString();
        var existing = db.query("""
            SELECT id, deleted_at IS NOT NULL, source = 'DEVICE_UPLOAD' AND cm_uid = ? AND device_data = ?::jsonb
            FROM cm_body_measurements WHERE device_sn = ? AND info_id = ?
            """, (row, i) -> new Upload(row.getObject(1, UUID.class), row.getBoolean(2), row.getBoolean(3)),
            measured.uid(), payload, serialNo, measured.infoId()).stream().findFirst().orElse(null);
        if (existing != null) {
            if (existing.deleted()) throw new BizException(410, "体测记录已删除");
            if (!existing.matches()) throw BizException.conflict("infoId 已用于不同测量数据");
            return existing.reportId();
        }
        User user = db.query("""
            SELECT user_id FROM cm_members WHERE device_sn = ? AND cm_uid = ? AND active
            """, (row, i) -> row.getObject(1, UUID.class), serialNo, measured.uid()).stream().findFirst()
            .flatMap(users::findForUpdate).filter(account -> "active".equals(account.getStatus()))
            .orElseThrow(() -> BizException.notFound("设备成员未绑定或已停用"));
        UUID reportId = insert(serialNo, user.getId(), measured, Source.DEVICE_UPLOAD, null, null);
        measured.applyTo(user);
        return reportId;
    }

    UUID insert(String serialNo, UUID owner, CmBodyData measured, Source source, String fingerprint, LocalDate measurementLocalDate) {
        UUID reportId = UUID.randomUUID();
        db.update("""
            INSERT INTO cm_body_measurements
                (id, device_sn, info_id, cm_uid, user_id, measured_at, sex, age, height_cm, weight_kg,
                 fat_percentage, bmi, heart_rate, result_type, device_data, source, source_fingerprint, measurement_local_date)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?, ?)
            """, reportId, serialNo, measured.infoId(), measured.uid(), owner, measured.measuredAt(),
            measured.sex(), measured.age(), measured.height(), measured.weight(), measured.fat(), measured.bmi(),
            measured.heartRate(), measured.result(), measured.data().toString(), source.name(), fingerprint, measurementLocalDate);
        return reportId;
    }

    @Transactional
    public void deleteMeasurements(String serialNo, String key, String infoIds) {
        devices.require(serialNo, key, true, false);
        String[] values = infoIds.split(",", -1);
        if (values.length > 100) throw BizException.badRequest("一次最多删除 100 条记录");
        var ids = Arrays.stream(values).map(String::strip).distinct().toList();
        ids.forEach(id -> CmDevices.validateId(id, 120, "infoId"));
        db.batchUpdate("""
            INSERT INTO cm_body_measurements (id, device_sn, info_id, deleted_at)
            VALUES (?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT (device_sn, info_id) DO UPDATE SET
                deleted_at = COALESCE(cm_body_measurements.deleted_at, EXCLUDED.deleted_at),
                sex = NULL, age = NULL, height_cm = NULL, weight_kg = NULL, fat_percentage = NULL,
                bmi = NULL, heart_rate = NULL, device_data = NULL, measurement_local_date = NULL
            """, ids.stream().map(id -> new Object[]{UUID.randomUUID(), serialNo, id}).toList());
    }

    @Transactional
    public void logOff(String serialNo, String key) {
        devices.require(serialNo, key, true, true);
        devices.disable(serialNo);
        db.update("UPDATE cm_members SET active = false, mirror = NULL WHERE device_sn = ?", serialNo);
    }

    ObjectNode parse(byte[] body) {
        if (body == null || body.length > 64 * 1024) throw BizException.badRequest("请求体为空或超过 64 KB");
        try {
            String utf8 = StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(body)).toString();
            ObjectNode data = deviceJson.readValue(utf8);
            if (data == null) throw BizException.badRequest("请求体必须是 JSON 对象");
            validateJson(data);
            return data;
        } catch (IOException e) {
            throw BizException.badRequest("请求体必须是 UTF-8 JSON 对象");
        }
    }

    private static void validateJson(com.fasterxml.jackson.databind.JsonNode node) {
        if (node.isObject()) {
            node.fieldNames().forEachRemaining(key -> {
                if (key.indexOf(0) >= 0) throw BizException.badRequest("JSON 字段名无效");
            });
        }
        if (node.isTextual() && node.textValue().indexOf(0) >= 0) throw BizException.badRequest("JSON 字符串无效");
        if (node.isNumber() && (node.decimalValue().precision() > 100 || Math.abs((long) node.decimalValue().scale()) > 100)) {
            throw BizException.badRequest("JSON 数值超出支持范围");
        }
        node.forEach(CmMeasurements::validateJson);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Page<Summary> userList(UUID userId, int page, int pageSize) {
        return list("WHERE r.user_id = :userId AND r.deleted_at IS NULL",
            new MapSqlParameterSource("userId", userId), SUMMARY, page, pageSize);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Page<AdminRow> adminList(UUID userId, String serialNo, String infoId, Source source, int page, int pageSize) {
        StringBuilder where = new StringBuilder("WHERE TRUE");
        var params = new MapSqlParameterSource();
        if (userId != null) {
            where.append(" AND r.user_id = :userId");
            params.addValue("userId", userId);
        }
        if (serialNo != null && !serialNo.isBlank()) {
            where.append(" AND r.device_sn = :serialNo");
            params.addValue("serialNo", serialNo.strip());
        }
        if (infoId != null && !infoId.isBlank()) {
            where.append(" AND r.info_id = :infoId");
            params.addValue("infoId", infoId.strip());
        }
        if (source != null) {
            where.append(" AND r.source = :source");
            params.addValue("source", source.name());
        }
        return list(where.toString(), params, ADMIN_ROW, page, pageSize);
    }

    private <T> Page<T> list(String where, MapSqlParameterSource params, RowMapper<T> mapper, int page, int pageSize) {
        if (page < 1 || pageSize < 1 || pageSize > 100) throw BizException.badRequest("分页参数无效");
        long total = Objects.requireNonNull(queries.queryForObject("SELECT COUNT(*)" + FROM + where, params, Long.class));
        params.addValue("limit", pageSize).addValue("offset", (page - 1L) * pageSize);
        List<T> items = queries.query(SELECT + FROM + where
            + " ORDER BY COALESCE(r.measured_at, r.received_at) DESC, r.id DESC LIMIT :limit OFFSET :offset", params, mapper);
        return new Page<>(items, total, page, pageSize);
    }

    public Report userDetail(UUID userId, UUID id) {
        return detail(id, userId).report();
    }

    public AdminReport adminDetail(UUID id) {
        return detail(id, null);
    }

    private AdminReport detail(UUID id, UUID userId) {
        var params = new MapSqlParameterSource("id", id).addValue("userId", userId);
        String where = userId == null ? "" : " AND r.user_id = :userId AND r.deleted_at IS NULL";
        return queries.query(SELECT + ", r.cm_uid, r.sex, r.age, r.height_cm, r.device_data::text" + FROM
            + "WHERE r.id = :id" + where, params, (row, index) -> {
                AdminRow record = ADMIN_ROW.mapRow(row, index);
                String data = row.getString("device_data");
                return new AdminReport(record, row.getObject("cm_uid", UUID.class), new Report(record.summary(),
                    row.getObject("sex", Integer.class), row.getObject("age", Integer.class), row.getBigDecimal("height_cm"),
                    data == null ? List.of() : metrics(data, record.summary().resultType())), data);
            }).stream().findFirst().orElseThrow(() -> BizException.notFound("体测记录不存在"));
    }

    private List<CmBodyData.MetricGroup> metrics(String data, String result) {
        try {
            return CmBodyData.metrics(deviceJson.readValue(data), result);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("体测记录读取失败", e);
        }
    }

    private static String readTime(ResultSet row, String field) throws SQLException {
        OffsetDateTime time = row.getObject(field, OffsetDateTime.class);
        return time == null ? null : time.toInstant().toString();
    }
}
