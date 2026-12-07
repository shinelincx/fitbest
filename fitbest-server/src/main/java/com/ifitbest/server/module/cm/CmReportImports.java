package com.ifitbest.server.module.cm;

import com.ifitbest.server.infra.persistence.User;
import com.ifitbest.server.infra.persistence.UserRepo;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.Period;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class CmReportImports {
    public enum SaveMode { SAVE_FULL, SAVE_WEIGHT_ONLY }

    public record Result(UUID reportId, String resultType, boolean alreadyImported) {}
    public record Conflict(String field, Integer measurementValue, Integer profileValue, String reason) {}

    enum Code {
        INVALID_REPORT_PAYLOAD(400, "报告二维码或请求格式不正确"),
        LOGIN_REQUIRED(401, "请使用有效的手机登录会话"),
        REPORT_UNAVAILABLE(403, "该报告不可导入"),
        PROFILE_REVIEW_REQUIRED(409, "请核对测量时资料和 FitBest 当前档案"),
        REPORT_ALREADY_CLAIMED(409, "该报告已被认领"),
        REPORT_CONTENT_CONFLICT(409, "该测量编号已有不同的归档内容"),
        REPORT_CODE_EXPIRED(410, "报告二维码已过期"),
        REPORT_DELETED(410, "该报告已删除"),
        REPORT_DATA_INCOMPLETE(422, "报告缺少完整体测所需的数据");

        final int status;
        final String message;

        Code(int status, String message) {
            this.status = status;
            this.message = message;
        }
    }

    static final class Failure extends RuntimeException {
        final Code code;
        final List<Conflict> conflicts;
        final String reason;
        final UUID reportId;

        Failure(Code code) {
            this(code, List.of(), null, null);
        }

        Failure(Code code, List<Conflict> conflicts) {
            this(code, conflicts, null, null);
        }

        Failure(Code code, List<Conflict> conflicts, String reason, UUID reportId) {
            super(code.message);
            this.code = code;
            this.conflicts = conflicts;
            this.reason = reason;
            this.reportId = reportId;
        }

        static Failure unavailable(String reason) {
            return new Failure(Code.REPORT_UNAVAILABLE, List.of(), reason, null);
        }

        static Failure existing(Code code, UUID reportId) {
            return new Failure(code, List.of(), null, reportId);
        }
    }

    private record Existing(UUID id, UUID owner, String result, boolean deleted, String source, String fingerprint,
                            LocalDate measurementLocalDate) {}

    private final JdbcTemplate db;
    private final CmMeasurements measurements;
    private final CmDevices devices;
    private final UserRepo users;

    public CmReportImports(JdbcTemplate db, CmMeasurements measurements, CmDevices devices, UserRepo users) {
        this.db = db;
        this.measurements = measurements;
        this.devices = devices;
        this.users = users;
    }

    @Transactional
    public Result archive(UUID userId, CmSignedReport report, SaveMode mode) {
        var key = devices.lockReportKey(report.deviceSn(), report.keyId());
        if (key.rejection() != null) throw Failure.unavailable(key.rejection().name());
        if (!report.verifies(key.key())) throw Failure.unavailable("SIGNATURE_INVALID");
        if ("FITBEST_MEMBER".equals(report.sourceRole())) throw Failure.unavailable("SOURCE_PROHIBITED");
        // Device uploads, deletes and key changes share the same device row lock.
        User user = users.findForUpdate(userId).filter(account -> "active".equals(account.getStatus()))
            .orElseThrow(() -> new Failure(Code.LOGIN_REQUIRED));
        Instant now = Instant.now();
        if (report.issuedAt().isAfter(now.plus(5, ChronoUnit.MINUTES))) throw new Failure(Code.INVALID_REPORT_PAYLOAD);
        if (!report.expiresAt().isAfter(now)) throw new Failure(Code.REPORT_CODE_EXPIRED);

        String fingerprint = db.queryForObject("""
            SELECT encode(sha256(convert_to((?::jsonb)::text, 'UTF8')), 'hex')
            """, String.class, report.content().toString());
        var existing = db.query("""
            SELECT id, user_id, result_type, deleted_at IS NOT NULL, source, source_fingerprint, measurement_local_date
            FROM cm_body_measurements WHERE device_sn = ? AND info_id = ?
            """, (row, i) -> new Existing(row.getObject(1, UUID.class), row.getObject(2, UUID.class),
            row.getString(3), row.getBoolean(4), row.getString(5), row.getString(6), row.getObject(7, LocalDate.class)),
            report.deviceSn(), report.infoId()).stream().findFirst().orElse(null);
        if (existing != null) {
            if (existing.deleted()) throw Failure.existing(Code.REPORT_DELETED, existing.id());
            if (!userId.equals(existing.owner())) throw Failure.existing(Code.REPORT_ALREADY_CLAIMED, existing.id());
            if (!CmMeasurements.Source.MOBILE_QR_IMPORT.name().equals(existing.source())
                || !Objects.equals(fingerprint, existing.fingerprint())) {
                throw Failure.existing(Code.REPORT_CONTENT_CONFLICT, existing.id());
            }
            if (existing.measurementLocalDate() == null) {
                db.update("UPDATE cm_body_measurements SET measurement_local_date = ? WHERE id = ?",
                    report.measurementLocalDate(), existing.id());
            }
            return new Result(existing.id(), existing.result(), true);
        }

        CmBodyData measured = mode == SaveMode.SAVE_FULL ? full(report, user) : weightOnly(report);
        UUID id = measurements.insert(report.deviceSn(), userId, measured, CmMeasurements.Source.MOBILE_QR_IMPORT,
            fingerprint, report.measurementLocalDate());
        return new Result(id, measured.result(), false);
    }

    private static CmBodyData full(CmSignedReport report, User user) {
        BigDecimal fat = CmBodyData.number(report.metrics(), "fat");
        if (!"composition".equals(report.resultType()) || report.sex() == null || report.age() == null
            || report.height() == null || fat == null || fat.signum() <= 0) throw new Failure(Code.REPORT_DATA_INCOMPLETE);
        List<Conflict> conflicts = new ArrayList<>();
        compare(conflicts, "sex", report.sex(), CmMeasurements.bindingSex(user.getGender()));
        Integer age = user.getBirthDate() == null || user.getBirthDate().isAfter(report.measurementLocalDate()) ? null
            : Period.between(user.getBirthDate(), report.measurementLocalDate()).getYears();
        compare(conflicts, "ageAtMeasurement", report.age(), age);
        Integer height = user.getHeightCm() == null ? null : user.getHeightCm().intValue();
        compare(conflicts, "heightCm", report.height(), height);
        if (!conflicts.isEmpty()) throw new Failure(Code.PROFILE_REVIEW_REQUIRED, conflicts);
        var data = report.metrics().deepCopy().put("weightKg", report.weight());
        Long heartRate = CmBodyData.integer(data, "heartRate", 1, 300);
        return new CmBodyData(report.infoId(), null, report.measuredAt().atOffset(ZoneOffset.UTC), report.sex(),
            report.age(), BigDecimal.valueOf(report.height()), report.weight(), fat, CmBodyData.number(data, "bmi"),
            heartRate == null ? null : heartRate.intValue(), "composition", data);
    }

    private static CmBodyData weightOnly(CmSignedReport report) {
        return new CmBodyData(report.infoId(), null, report.measuredAt().atOffset(ZoneOffset.UTC), null, null, null,
            report.weight(), null, null, null, "weight_only", report.metrics().objectNode().put("weightKg", report.weight()));
    }

    private static void compare(List<Conflict> conflicts, String field, Integer measurement, Integer profile) {
        if (!measurement.equals(profile)) {
            conflicts.add(new Conflict(field, measurement, profile, profile == null ? "PROFILE_MISSING" : "VALUE_MISMATCH"));
        }
    }
}
