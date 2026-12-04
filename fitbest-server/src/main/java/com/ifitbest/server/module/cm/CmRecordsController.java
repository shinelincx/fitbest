package com.ifitbest.server.module.cm;

import com.ifitbest.server.common.auth.Authed;
import com.ifitbest.server.common.auth.AuthedAdmin;
import com.ifitbest.server.common.auth.CurrentAdmin;
import com.ifitbest.server.common.auth.CurrentUser;
import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import com.ifitbest.server.common.auth.UserAuthInterceptor;
import com.ifitbest.server.common.error.BizException;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletResponse;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
@Tag(name = "体测记录")
public class CmRecordsController {
    private static final Logger log = LoggerFactory.getLogger(CmRecordsController.class);
    private final CmDevices devices;
    private final CmMeasurements reports;

    public CmRecordsController(CmDevices devices, CmMeasurements reports) {
        this.devices = devices;
        this.reports = reports;
    }

    public record BindBody(String deviceSn, String scanId, String memberId) {}
    public record ProvisionBody(String deviceSn, String name) {}
    public record SigningKeyBody(String keyId, String publicKey) {}

    @Authed
    @PostMapping("/integrations/lefu-cm/member-binding")
    public ResponseEntity<CmMeasurements.Binding> bind(@CurrentUser UUID userId,
        @Parameter(hidden = true) @RequestAttribute(name = UserAuthInterceptor.ATTR_CM_SESSION_ID, required = false) UUID cmSessionId,
        @RequestHeader(name = CmDevices.KEY_HEADER, required = false) String deviceKey, @RequestBody BindBody body) {
        return privateResponse(reports.bind(userId, cmSessionId, body.deviceSn(), body.scanId(), body.memberId(), deviceKey));
    }

    @Authed
    @PatchMapping(value = "/integrations/lefu-cm/member-profile", consumes = MediaType.APPLICATION_JSON_VALUE)
    @Operation(summary = "补录 CM 扫码用户的个人档案", description = "至少提供 sex、birthDate、heightCm 中的一项",
        requestBody = @io.swagger.v3.oas.annotations.parameters.RequestBody(required = true,
            content = @Content(schema = @Schema(implementation = CmProfilePatch.class))))
    public ResponseEntity<CmMeasurements.Binding> fillProfile(@CurrentUser UUID userId,
        @Parameter(hidden = true) @RequestAttribute(name = UserAuthInterceptor.ATTR_CM_SESSION_ID, required = false) UUID cmSessionId,
        @Parameter(required = true) @RequestHeader(name = CmDevices.KEY_HEADER, required = false) String deviceKey,
        @RequestBody byte[] body, HttpServletResponse response) {
        String requestId = UUID.randomUUID().toString();
        response.setHeader("X-Request-Id", requestId);
        try {
            var profile = reports.fillProfile(userId, cmSessionId, deviceKey, body);
            log.info("CM member-profile requestId={} status=200", requestId);
            return privateResponse(profile);
        } catch (BizException e) {
            log.info("CM member-profile requestId={} status={}", requestId, e.getCode());
            throw e;
        }
    }

    @Authed
    @GetMapping("/me/body-measurements")
    public ResponseEntity<CmMeasurements.Page<CmMeasurements.Summary>> mine(@CurrentUser UUID userId,
        @RequestParam(defaultValue = "1") int page, @RequestParam(defaultValue = "20") int pageSize) {
        return privateResponse(reports.userList(userId, page, pageSize));
    }

    @Authed
    @GetMapping("/me/body-measurements/{id}")
    public ResponseEntity<CmMeasurements.Report> mine(@CurrentUser UUID userId, @PathVariable UUID id) {
        return privateResponse(reports.userDetail(userId, id));
    }

    @AuthedAdmin
    @GetMapping("/admin/body-measurements")
    public ResponseEntity<CmMeasurements.Page<CmMeasurements.AdminRow>> adminList(@CurrentAdmin AdminPayload actor,
        @RequestParam(required = false) UUID userId, @RequestParam(required = false) String deviceSn,
        @RequestParam(required = false) String infoId, @RequestParam(required = false) CmMeasurements.Source source,
        @RequestParam(defaultValue = "1") int page,
        @RequestParam(defaultValue = "20") int pageSize) {
        requirePlatform(actor);
        return privateResponse(reports.adminList(userId, deviceSn, infoId, source, page, pageSize));
    }

    @AuthedAdmin
    @GetMapping("/admin/body-measurements/{id}")
    public ResponseEntity<CmMeasurements.AdminReport> adminDetail(@CurrentAdmin AdminPayload actor, @PathVariable UUID id) {
        requirePlatform(actor);
        return privateResponse(reports.adminDetail(id));
    }

    @AuthedAdmin
    @PostMapping("/admin/cm-devices")
    public ResponseEntity<CmDevices.Provisioned> provision(@CurrentAdmin AdminPayload actor, @RequestBody ProvisionBody body) {
        requirePlatform(actor);
        return privateResponse(devices.provision(body.deviceSn(), body.name()));
    }

    @AuthedAdmin
    @PutMapping("/admin/cm-devices/{deviceSn}/report-signing-key")
    @Operation(summary = "配置 CM 报告的验签公钥")
    public ResponseEntity<Void> setReportKey(@CurrentAdmin AdminPayload actor, @PathVariable String deviceSn,
        @RequestBody SigningKeyBody body) {
        requirePlatform(actor);
        devices.setReportKey(deviceSn, body.keyId(), body.publicKey());
        return ResponseEntity.noContent().cacheControl(CacheControl.noStore()).build();
    }

    @AuthedAdmin
    @DeleteMapping("/admin/cm-devices/{deviceSn}/report-signing-key")
    @Operation(summary = "撤销 CM 报告的验签公钥")
    public ResponseEntity<Void> revokeReportKey(@CurrentAdmin AdminPayload actor, @PathVariable String deviceSn) {
        requirePlatform(actor);
        devices.revokeReportKey(deviceSn);
        return ResponseEntity.noContent().cacheControl(CacheControl.noStore()).build();
    }

    @AuthedAdmin
    @DeleteMapping("/admin/cm-devices/{deviceSn}")
    public ResponseEntity<Void> disable(@CurrentAdmin AdminPayload actor, @PathVariable String deviceSn) {
        requirePlatform(actor);
        devices.disable(deviceSn);
        return ResponseEntity.noContent().cacheControl(CacheControl.noStore()).build();
    }

    private static void requirePlatform(AdminPayload actor) {
        if (!"super".equals(actor.role())) throw BizException.forbidden("只有平台管理员可访问体测管理");
    }

    private static <T> ResponseEntity<T> privateResponse(T body) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(body);
    }
}
