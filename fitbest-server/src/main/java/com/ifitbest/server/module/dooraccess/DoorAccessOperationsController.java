package com.ifitbest.server.module.dooraccess;

import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.ifitbest.server.common.auth.AuthedAdmin;
import com.ifitbest.server.common.auth.CurrentAdmin;
import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.format.annotation.DateTimeFormat.ISO;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@AuthedAdmin
@RestController
@RequestMapping("/api/v1/admin/door-access/operations")
class DoorAccessOperationsController {
    private final DoorAccessOperations operations;

    DoorAccessOperationsController(DoorAccessOperations operations) { this.operations = operations; }

    @GetMapping("/application")
    ResponseEntity<Map<String, Object>> application(@CurrentAdmin AdminPayload actor) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(operations.application(actor));
    }

    @PutMapping("/application")
    void saveApplication(@CurrentAdmin AdminPayload actor, @RequestBody DoorAccessOperations.ApplicationInput input) {
        operations.saveApplication(actor, input);
    }

    @GetMapping("/teams")
    List<Map<String, Object>> teams(@CurrentAdmin AdminPayload actor) {
        return operations.organizations(actor);
    }

    @PutMapping("/teams/{org}")
    void saveTeam(@CurrentAdmin AdminPayload actor, @PathVariable UUID org, @RequestBody DoorAccessOperations.TeamInput input) {
        operations.saveTeam(actor, org, input);
    }

    @GetMapping("/teams/{org}/devices")
    Map<String, Object> vendorDevices(@CurrentAdmin AdminPayload actor, @PathVariable UUID org,
        @RequestParam(defaultValue = "1") int page) {
        return operations.vendorDevices(actor, org, page);
    }

    @GetMapping("/devices")
    List<Map<String, Object>> devices(@CurrentAdmin AdminPayload actor) { return operations.devices(actor); }

    @PostMapping("/devices")
    Map<String, UUID> createDevice(@CurrentAdmin AdminPayload actor, @RequestBody DoorAccessOperations.DeviceInput input) {
        return Map.of("id", operations.saveDevice(actor, null, input));
    }

    @PutMapping("/devices/{device}")
    Map<String, UUID> saveDevice(@CurrentAdmin AdminPayload actor, @PathVariable UUID device,
        @RequestBody DoorAccessOperations.DeviceInput input) {
        return Map.of("id", operations.saveDevice(actor, device, input));
    }

    @GetMapping("/devices/{device}/points")
    List<Map<String, Object>> points(@CurrentAdmin AdminPayload actor, @PathVariable UUID device) { return operations.points(actor, device); }

    @GetMapping("/devices/{device}/connectivity")
    Map<String, Object> connectivity(@CurrentAdmin AdminPayload actor, @PathVariable UUID device) {
        return operations.connectivity(actor, device);
    }

    @PostMapping("/devices/{device}/points")
    Map<String, UUID> createPoint(@CurrentAdmin AdminPayload actor, @PathVariable UUID device,
        @RequestBody DoorAccessOperations.PointInput input) {
        return Map.of("id", operations.savePoint(actor, device, null, input));
    }

    @PutMapping("/devices/{device}/points/{point}")
    Map<String, UUID> savePoint(@CurrentAdmin AdminPayload actor, @PathVariable UUID device, @PathVariable UUID point,
        @RequestBody DoorAccessOperations.PointInput input) {
        return Map.of("id", operations.savePoint(actor, device, point, input));
    }

    record GrantControl(boolean granted) {}
    record Command(String command, String controlType) {}

    @GetMapping("/operators")
    List<Map<String, Object>> operators(@CurrentAdmin AdminPayload actor) { return operations.operators(actor); }

    @PutMapping("/operators/{id}")
    void setOperator(@CurrentAdmin AdminPayload actor, @PathVariable UUID id, @RequestBody GrantControl input) {
        operations.setOperator(actor, id, input.granted());
    }

    @GetMapping("/permissions")
    Map<String, Boolean> permissions(@CurrentAdmin AdminPayload actor) { return Map.of("canControl", operations.canControl(actor)); }

    @PostMapping("/devices/{device}/points/{point}/control")
    Map<String, Object> control(@CurrentAdmin AdminPayload actor, @PathVariable UUID device, @PathVariable UUID point,
        @RequestBody Command input) {
        return operations.control(actor, device, point, input.command(), input.controlType());
    }

    @GetMapping("/passages")
    ResponseEntity<Map<String, Object>> passages(@CurrentAdmin AdminPayload actor, @RequestParam UUID deviceId,
        @RequestParam(required = false) UUID pointId,
        @RequestParam @DateTimeFormat(iso = ISO.DATE_TIME) LocalDateTime from,
        @RequestParam @DateTimeFormat(iso = ISO.DATE_TIME) LocalDateTime to,
        @RequestParam(defaultValue = "1") int page) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(operations.passages(actor, deviceId, pointId, from, to, page));
    }

    @GetMapping("/activity")
    ResponseEntity<List<Map<String, Object>>> activity(@CurrentAdmin AdminPayload actor, @RequestParam String category,
        @RequestParam(required = false) UUID deviceId,
        @RequestParam(required = false) @DateTimeFormat(iso = ISO.DATE_TIME) OffsetDateTime from,
        @RequestParam(required = false) @DateTimeFormat(iso = ISO.DATE_TIME) OffsetDateTime to,
        @RequestParam(defaultValue = "1") int page) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(operations.activity(actor, deviceId, category, from, to, page));
    }
}
