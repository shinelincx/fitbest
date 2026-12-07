package com.ifitbest.server.module.cm;

import com.fasterxml.jackson.databind.JsonNode;
import com.ifitbest.server.common.error.BizException;
import com.ifitbest.server.config.FitbestProperties;
import com.ifitbest.server.module.cm.CmReportSigning.State;
import com.ifitbest.server.common.util.Times;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.PublicKey;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.Objects;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class CmDevices {
    public static final String KEY_HEADER = "X-Fitbest-CM-Key";
    private final JdbcTemplate db;
    private final SecureRandom random = new SecureRandom();

    private final String reportOrigin;

    public CmDevices(JdbcTemplate db, FitbestProperties properties) {
        this.db = db;
        reportOrigin = CmReportSigning.httpsOrigin(properties.getPublicBaseUrl());
    }

    public record Device(String serialNo, String name, String keyHash, boolean registered, boolean disabled) {}
    record Provisioned(String deviceSn, String deviceKey) {}
    private record SigningKey(String keyId, byte[] der, boolean revoked, boolean registered, boolean disabled) {}
    enum ReportKeyRejection { DEVICE_NOT_FOUND, DEVICE_NOT_REGISTERED, DEVICE_DISABLED, KEY_NOT_ENROLLED, KEY_REVOKED, KEY_ID_MISMATCH }
    record ReportKey(PublicKey key, ReportKeyRejection rejection) {}

    @Transactional
    public Device forScanStart(String serialNo, String key) {
        if (serialNo == null && key == null) return null;
        if (key == null && !Boolean.TRUE.equals(db.queryForObject(
            "SELECT EXISTS (SELECT 1 FROM cm_devices WHERE serial_no = ?)", Boolean.class, serialNo))) return null;
        return require(serialNo, key, true, false);
    }

    public Device require(String serialNo, String key, boolean registered, boolean allowDisabled) {
        validateId(serialNo, 100, "设备 SN");
        var device = db.query("""
            SELECT serial_no, name, key_hash, registered_at IS NOT NULL, disabled_at IS NOT NULL
            FROM cm_devices WHERE serial_no = ? FOR UPDATE
            """, (row, i) -> new Device(row.getString(1), row.getString(2), row.getString(3),
                row.getBoolean(4), row.getBoolean(5)), serialNo).stream().findFirst()
            .orElseThrow(() -> new BizException(402, "设备未登记"));
        if (key == null || !key.matches("[0-9a-f]{64}") || !MessageDigest.isEqual(
            Times.sha256Hex(key).getBytes(StandardCharsets.US_ASCII), device.keyHash().getBytes(StandardCharsets.US_ASCII))) {
            throw BizException.forbidden("设备凭据无效");
        }
        if (!allowDisabled && device.disabled()) throw BizException.forbidden("设备已停用");
        if (registered && !device.registered()) throw new BizException(402, "设备尚未注册");
        return device;
    }

    @Transactional
    public CmReportSigning.Receipt register(String serialNo, String key, JsonNode reportSigning) {
        require(serialNo, key, false, false);
        db.update("""
            UPDATE cm_devices SET registered_at = CURRENT_TIMESTAMP
            WHERE serial_no = ? AND registered_at IS NULL
            """, serialNo);
        if (reportSigning == null) return null;

        var enrollment = CmReportSigning.read(reportSigning, reportOrigin, serialNo);
        if (enrollment.rejection() != null) return enrollment.receipt(enrollment.rejection());
        var current = lockSigningKey(serialNo);
        if (current.revoked()) return enrollment.receipt(State.REVOKED);
        byte[] der = enrollment.key().getEncoded();
        if (current.der() != null) {
            return enrollment.receipt(Arrays.equals(current.der(), der) ? State.ACTIVE : State.KEY_CONFLICT);
        }
        if (!canAssignKey(serialNo, der)) return enrollment.receipt(State.KEY_CONFLICT);
        db.update("UPDATE cm_devices SET report_signing_key_id = ?, report_signing_key = ? WHERE serial_no = ?",
            enrollment.keyId(), der, serialNo);
        return enrollment.receipt(State.ACTIVE);
    }

    @Transactional
    public Provisioned provision(String serialNo, String name) {
        validateId(serialNo, 100, "设备 SN");
        if (name == null || name.isBlank() || name.length() > 100 || name.chars().anyMatch(Character::isISOControl)) {
            throw BizException.badRequest("设备名称格式不正确");
        }
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String key = HexFormat.of().formatHex(bytes);
        db.update("""
            INSERT INTO cm_devices (serial_no, name, key_hash) VALUES (?, ?, ?)
            ON CONFLICT (serial_no) DO UPDATE SET name = EXCLUDED.name, key_hash = EXCLUDED.key_hash,
                registered_at = NULL, disabled_at = NULL
            """, serialNo, name.strip(), Times.sha256Hex(key));
        revokeSessions(serialNo);
        return new Provisioned(serialNo, key);
    }

    @Transactional
    public void disable(String serialNo) {
        validateId(serialNo, 100, "设备 SN");
        if (db.update("""
            UPDATE cm_devices SET disabled_at = COALESCE(disabled_at, CURRENT_TIMESTAMP),
                report_signing_revoked_at = COALESCE(report_signing_revoked_at, CURRENT_TIMESTAMP),
                report_signing_key_id = NULL, report_signing_key = NULL
            WHERE serial_no = ?
            """, serialNo) == 0) throw BizException.notFound("设备未登记");
        revokeSessions(serialNo);
    }

    @Transactional
    public void setReportKey(String serialNo, String keyId, String encodedKey) {
        validateId(serialNo, 100, "设备 SN");
        CmSignedReport.validateKeyId(keyId);
        PublicKey publicKey = CmSignedReport.readPublicKey(CmSignedReport.decodeBase64(encodedKey, 100));
        var current = lockSigningKey(serialNo);
        if (current == null || current.disabled()) throw BizException.notFound("设备未登记或已停用");
        byte[] der = publicKey.getEncoded();
        if (!canAssignKey(serialNo, der)) throw BizException.conflict("公钥已配置给另一台设备");
        db.update("""
            UPDATE cm_devices SET report_signing_key_id = ?, report_signing_key = ?, report_signing_revoked_at = NULL
            WHERE serial_no = ?
            """, keyId, der, serialNo);
    }

    @Transactional
    public void revokeReportKey(String serialNo) {
        validateId(serialNo, 100, "设备 SN");
        if (db.update("""
            UPDATE cm_devices SET report_signing_key_id = NULL, report_signing_key = NULL,
                report_signing_revoked_at = COALESCE(report_signing_revoked_at, CURRENT_TIMESTAMP)
            WHERE serial_no = ?
            """, serialNo) == 0) throw BizException.notFound("设备未登记");
    }

    ReportKey lockReportKey(String serialNo, String keyId) {
        var current = lockSigningKey(serialNo);
        if (current == null) return new ReportKey(null, ReportKeyRejection.DEVICE_NOT_FOUND);
        if (current.disabled()) return new ReportKey(null, ReportKeyRejection.DEVICE_DISABLED);
        if (!current.registered()) return new ReportKey(null, ReportKeyRejection.DEVICE_NOT_REGISTERED);
        if (current.revoked()) return new ReportKey(null, ReportKeyRejection.KEY_REVOKED);
        if (current.der() == null) return new ReportKey(null, ReportKeyRejection.KEY_NOT_ENROLLED);
        // Existing admin-configured aliases and the canonical ID for that same key are both valid.
        if (!keyId.equals(current.keyId()) && !keyId.equals(CmReportSigning.keyId(current.der()))) {
            return new ReportKey(null, ReportKeyRejection.KEY_ID_MISMATCH);
        }
        return new ReportKey(CmSignedReport.readPublicKey(current.der()), null);
    }

    private SigningKey lockSigningKey(String serialNo) {
        return db.query("""
            SELECT report_signing_key_id, report_signing_key, report_signing_revoked_at IS NOT NULL,
                registered_at IS NOT NULL, disabled_at IS NOT NULL
            FROM cm_devices WHERE serial_no = ? FOR UPDATE
            """, (row, i) -> new SigningKey(row.getString(1), row.getBytes(2), row.getBoolean(3),
                row.getBoolean(4), row.getBoolean(5)), serialNo).stream().findFirst().orElse(null);
    }

    private boolean canAssignKey(String serialNo, byte[] der) {
        // Keep a concurrent registration conflict from aborting the ordinary registration transaction.
        db.query("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", row -> {},
            "fitbest.cm.report-signing:" + CmReportSigning.keyId(der));
        return !Boolean.TRUE.equals(db.queryForObject("""
            SELECT EXISTS (SELECT 1 FROM cm_devices WHERE report_signing_key = ? AND serial_no <> ?)
            """, Boolean.class, der, serialNo));
    }

    private void revokeSessions(String serialNo) {
        db.update("""
            UPDATE user_sessions SET revoked_at = CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
            WHERE cm_device_sn = ? AND revoked_at IS NULL
            """, serialNo);
    }

    static void validateId(String value, int maxLength, String label) {
        if (value == null || value.isBlank() || value.length() > maxLength || !Objects.equals(value, value.strip())
            || value.chars().anyMatch(Character::isISOControl) || value.contains("/") || value.contains(",")) {
            throw BizException.badRequest(label + " 格式不正确");
        }
    }
}
