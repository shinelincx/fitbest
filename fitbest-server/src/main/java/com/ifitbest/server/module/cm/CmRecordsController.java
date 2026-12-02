package com.ifitbest.server.module.cm;

import com.ifitbest.server.common.auth.Authed;
import com.ifitbest.server.common.auth.AuthedAdmin;
import com.ifitbest.server.common.auth.CurrentAdmin;
import com.ifitbest.server.common.auth.CurrentUser;
import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import com.ifitbest.server.common.auth.UserAuthInterceptor;
import com.ifitbest.server.common.error.BizException;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.util.UUID;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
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
    private final CmDevices devices;
    private final CmMeasurements reports;

    public CmRecordsController(CmDevices devices, CmMeasurements reports) {
        this.devices = devices;
        this.reports = reports;
    }

    public record BindBody(String deviceSn, String scanId, String memberId) {}
    public record ProvisionBody(String deviceSn, String name) {}

    @Authed
    @PostMapping("/integrations/lefu-cm/member-binding")
    public ResponseEntity<CmMeasurements.Binding> bind(@CurrentUser UUID userId,
        @Parameter(hidden = true) @RequestAttribute(name = UserAuthInterceptor.ATTR_CM_SESSION_ID, required = false) UUID cmSessionId,
        @RequestHeader(name = CmDevices.KEY_HEADER, required = false) String deviceKey, @RequestBody BindBody body) {
        return privateResponse(reports.bind(userId, cmSessionId, body.deviceSn(), body.scanId(), body.memberId(), deviceKey));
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
        @RequestParam(required = false) String infoId, @RequestParam(defaultValue = "1") int page,
        @RequestParam(defaultValue = "20") int pageSize) {
        requirePlatform(actor);
        return privateResponse(reports.adminList(userId, deviceSn, infoId, page, pageSize));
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
