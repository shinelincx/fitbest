package com.ifitbest.server.module.auth;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.ifitbest.server.common.error.BizException;
import com.ifitbest.server.common.util.Times;
import com.ifitbest.server.infra.persistence.UserRepo;
import com.ifitbest.server.module.cm.CmDevices;
import com.ifitbest.server.module.machine.MachinesService;
import io.swagger.v3.oas.annotations.media.Schema;
import java.security.SecureRandom;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class DeviceLoginService {
    private static final int POLL_INTERVAL_SECONDS = 1;
    private static final int VALID_SECONDS = 90;
    private static final String SELECT = """
        SELECT device_name, verification_code, expires_at, user_id, status, cm_device_sn, cm_key_hash
        FROM device_login_requests WHERE scan_id = ?
        """;
    private static final RowMapper<Challenge> READ_CHALLENGE = (row, index) -> new Challenge(
        row.getString("device_name"), row.getString("verification_code"),
        row.getObject("expires_at", OffsetDateTime.class), row.getObject("user_id", UUID.class),
        row.getString("status"), row.getString("cm_device_sn"), row.getString("cm_key_hash"));

    private record Challenge(String deviceName, String verificationCode, OffsetDateTime expiresAt,
                             UUID userId, String status, String cmDeviceSn, String cmKeyHash) {
        boolean expired() {
            return !expiresAt.isAfter(OffsetDateTime.now(ZoneOffset.UTC));
        }

        void checkMobile(UUID actor) {
            if (status.equals("redeemed")) throw BizException.conflict("二维码已使用，请重新生成");
            if (status.equals("cancelled") || expired()) throw new BizException(410, "二维码已失效，请重新生成");
            if (userId != null && !userId.equals(actor)) throw BizException.conflict("二维码已由其他账号确认");
        }
    }

    @Schema(name = "DeviceLoginChallenge")
    public record Start(
        @Schema(description = "扫码申请编号", pattern = "[a-f0-9]{32}") String scanId,
        @Schema(description = "用于绘制二维码的完整字符串") String qrPayload,
        @Schema(description = "设备端轮询与取消使用的凭证", pattern = "[a-f0-9]{64}") String deviceSecret,
        @Schema(description = "兼容旧版客户端的六位码", example = "082314", deprecated = true) String verificationCode,
        @Schema(description = "服务端到期时间", format = "date-time") String expiresAt,
        @Schema(description = "轮询间隔秒数", example = "1") int pollIntervalSeconds) {}
    @Schema(name = "DeviceLoginPreview")
    public record Preview(
        @Schema(description = "设备名称，未填写时为 null", nullable = true) String deviceName,
        @Schema(description = "兼容旧版客户端的六位码", example = "082314", deprecated = true) String verificationCode,
        @Schema(description = "服务端到期时间", format = "date-time") String expiresAt) {}

    private final JdbcTemplate db;
    private final UserRepo users;
    private final AuthService auth;
    private final MachinesService machines;
    private final CmDevices cmDevices;
    private final ObjectMapper json;
    private final SecureRandom random = new SecureRandom();

    public DeviceLoginService(JdbcTemplate db, UserRepo users, AuthService auth, MachinesService machines,
                              ObjectMapper json, CmDevices cmDevices) {
        this.db = db;
        this.users = users;
        this.auth = auth;
        this.machines = machines;
        this.json = json;
        this.cmDevices = cmDevices;
    }

    @Transactional
    public Start start(String deviceName, String serialNo, String cmKey) {
        var cm = cmDevices.forScanStart(serialNo, cmKey);
        if (cm != null) {
            String label = cm.name() + " · " + cm.serialNo();
            deviceName = label.length() <= 120 ? label : cm.serialNo();
        } else if (serialNo != null) {
            var machine = machines.requireActiveBySerialNo(serialNo);
            String label = machine.name() + " · " + machine.serialNo();
            deviceName = label.length() <= 120 ? label : machine.serialNo();
        }
        String scanId = randomHex(16);
        String secret = randomHex(32);
        String code = String.format(Locale.ROOT, "%06d", random.nextInt(1_000_000));
        OffsetDateTime expiresAt = OffsetDateTime.now(ZoneOffset.UTC).plusSeconds(VALID_SECONDS);
        String payload;
        try {
            payload = json.writeValueAsString(Map.of("type", "fitbest.device-login", "version", 1, "scanId", scanId));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("无法生成设备登录二维码", e);
        }
        db.update("""
            INSERT INTO device_login_requests
                (scan_id, device_secret_hash, device_name, verification_code, expires_at, cm_device_sn, cm_key_hash)
            VALUES (?, ?, NULLIF(?, ''), ?, ?, ?, ?)
            """, scanId, Times.sha256Hex(secret), deviceName == null ? null : deviceName.strip(), code, expiresAt,
            cm == null ? null : cm.serialNo(), cm == null ? null : cm.keyHash());
        return new Start(scanId, payload, secret, code, expiresAt.toInstant().toString(), POLL_INTERVAL_SECONDS);
    }

    Preview inspect(String scanId, UUID userId) {
        Challenge challenge = find(SELECT, scanId);
        challenge.checkMobile(userId);
        return new Preview(challenge.deviceName(), challenge.verificationCode(), challenge.expiresAt().toInstant().toString());
    }

    @Transactional
    public Map<String, Boolean> confirm(String scanId, UUID userId) {
        Challenge challenge = find(SELECT + " FOR UPDATE", scanId);
        challenge.checkMobile(userId);
        if (challenge.userId() == null) {
            db.update("UPDATE device_login_requests SET user_id = ?, status = 'confirmed' WHERE scan_id = ?", userId, scanId);
        }
        return Map.of("ok", true);
    }

    @Transactional
    public Map<String, Object> poll(String scanId, String secretHash, String ip, String cmKey) {
        Challenge challenge = forDevice(scanId, secretHash, cmKey);
        if (challenge.status().equals("redeemed") || challenge.status().equals("cancelled")) return status(challenge.status());
        if (challenge.expired()) return status("expired");
        if (challenge.userId() == null) return status("pending");

        // Account deletion and token issuance must serialize on the same user row.
        var user = users.findForUpdate(challenge.userId()).orElse(null);
        if (user == null || !"active".equals(user.getStatus())) {
            setStatus(scanId, "cancelled");
            return status("cancelled");
        }
        if (challenge.expired()) return status("expired");
        var result = new LinkedHashMap<>(auth.finishLogin(challenge.userId(), challenge.deviceName(), ip,
            challenge.cmDeviceSn(), challenge.cmDeviceSn() == null ? null : scanId));
        setStatus(scanId, "redeemed");
        result.put("status", "signed_in");
        return result;
    }

    @Transactional
    public Map<String, Object> cancel(String scanId, String secretHash, String cmKey) {
        Challenge challenge = forDevice(scanId, secretHash, cmKey);
        if (challenge.status().equals("redeemed")) throw BizException.conflict("二维码已使用，请在设备上退出登录");
        if (challenge.status().equals("cancelled")) return status("cancelled");
        if (challenge.expired()) return status("expired");
        setStatus(scanId, "cancelled");
        return status("cancelled");
    }

    @Scheduled(fixedDelay = 60_000)
    void removeExpiredRequests() {
        db.update("DELETE FROM device_login_requests WHERE expires_at <= CURRENT_TIMESTAMP - INTERVAL '10 minutes'");
    }

    private Challenge forDevice(String scanId, String secretHash, String cmKey) {
        Challenge challenge = find(SELECT + " AND device_secret_hash = ? FOR UPDATE", scanId, secretHash);
        if (challenge.cmDeviceSn() != null) {
            var device = cmDevices.require(challenge.cmDeviceSn(), cmKey, true, false);
            if (!device.keyHash().equals(challenge.cmKeyHash())) throw BizException.forbidden("扫码设备凭据已变更");
        }
        return challenge;
    }

    private Challenge find(String query, Object... arguments) {
        return db.query(query, READ_CHALLENGE, arguments).stream().findFirst()
            .orElseThrow(() -> BizException.notFound("设备登录请求不存在"));
    }

    private void setStatus(String scanId, String status) {
        db.update("UPDATE device_login_requests SET status = ? WHERE scan_id = ?", status, scanId);
    }

    private static Map<String, Object> status(String state) {
        return Map.of("status", state);
    }

    private String randomHex(int byteCount) {
        byte[] bytes = new byte[byteCount];
        random.nextBytes(bytes);
        return HexFormat.of().formatHex(bytes);
    }
}
