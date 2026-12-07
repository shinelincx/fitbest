package com.ifitbest.server.module.locker;

import java.io.IOException;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.ifitbest.server.common.auth.Authed;
import com.ifitbest.server.common.auth.AuthedAdmin;
import com.ifitbest.server.common.auth.CurrentAdmin;
import com.ifitbest.server.common.auth.CurrentUser;
import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/v1/me/lockers")
@Authed
class LockerController {
    private final StoreLockers lockers;

    LockerController(StoreLockers lockers) {
        this.lockers = lockers;
    }

    record OpenRequest(UUID requestId) {}

    @GetMapping
    List<Map<String,Object>> gyms(@CurrentUser UUID user) {
        return lockers.gyms(user);
    }

    @GetMapping("/gyms/{gym}")
    Map<String,Object> boxes(@CurrentUser UUID user, @PathVariable UUID gym) {
        return lockers.mobile(user,gym);
    }

    @PostMapping("/gyms/{gym}/boxes/{box}/deposit")
    StoreLockers.CommandResult deposit(@CurrentUser UUID user, @PathVariable UUID gym, @PathVariable UUID box,
                                        @RequestBody OpenRequest input) {
        return lockers.deposit(user,gym,box,input.requestId());
    }

    @PostMapping("/uses/{use}/add")
    StoreLockers.CommandResult add(@CurrentUser UUID user, @PathVariable UUID use, @RequestBody OpenRequest input) {
        return lockers.reopen(user,use,input.requestId(),"add");
    }

    @PostMapping("/uses/{use}/pickup")
    StoreLockers.CommandResult pickup(@CurrentUser UUID user, @PathVariable UUID use, @RequestBody OpenRequest input) {
        return lockers.reopen(user,use,input.requestId(),"pickup");
    }

    @PostMapping("/uses/{use}/finish")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void finish(@CurrentUser UUID user, @PathVariable UUID use) {
        lockers.finish(user,use);
    }
}

@RestController
@RequestMapping("/api/v1/admin/lockers/gyms/{gym}")
@AuthedAdmin
class LockerAdminController {
    private final StoreLockers lockers;

    LockerAdminController(StoreLockers lockers) {
        this.lockers = lockers;
    }

    @GetMapping
    Map<String,Object> view(@CurrentAdmin AdminPayload admin, @PathVariable UUID gym,
                            @RequestParam(defaultValue="0") int offset,
                            @RequestParam(defaultValue="0") int deviceOffset,
                            @RequestParam(defaultValue="0") int auditOffset,
                            @RequestParam(defaultValue="true") boolean includeHistory) {
        return lockers.adminView(admin,gym,offset,deviceOffset,auditOffset,includeHistory);
    }

    @GetMapping("/operations")
    StoreLockers.ActivityPage activities(@CurrentAdmin AdminPayload admin, @PathVariable UUID gym,
                                        @RequestParam(required=false) UUID cabinet,
                                        @RequestParam(required=false) Integer box,
                                        @RequestParam(defaultValue="0") int offset) {
        return lockers.activities(admin,gym,cabinet,box,offset);
    }

    @GetMapping("/audit")
    StoreLockers.ActivityPage audit(@CurrentAdmin AdminPayload admin, @PathVariable UUID gym,
                                   @RequestParam(required=false) UUID cabinet,
                                   @RequestParam(required=false) String state,
                                   @RequestParam(defaultValue="0") int offset) {
        return lockers.deviceAudit(admin,gym,cabinet,state,offset);
    }

    @PostMapping("/cabinets")
    @ResponseStatus(HttpStatus.CREATED)
    Map<String,UUID> register(@CurrentAdmin AdminPayload admin, @PathVariable UUID gym,
                              @RequestBody StoreLockers.CabinetInput input) {
        return Map.of("id",lockers.register(admin,gym,input));
    }

    @PutMapping("/cabinets/{cabinet}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void edit(@CurrentAdmin AdminPayload admin, @PathVariable UUID gym, @PathVariable UUID cabinet,
              @RequestBody StoreLockers.CabinetInput input) {
        lockers.edit(admin,gym,cabinet,input);
    }

    @PostMapping("/cabinets/{cabinet}/sync")
    LockerObservations.SyncResult sync(@CurrentAdmin AdminPayload admin, @PathVariable UUID gym,
                                       @PathVariable UUID cabinet) {
        return lockers.sync(admin,gym,cabinet);
    }

    record RecordRange(LocalDate start, LocalDate end, int page) {}

    @PostMapping("/cabinets/{cabinet}/records/sync")
    LockerObservations.RecordsResult syncRecords(@CurrentAdmin AdminPayload admin, @PathVariable UUID gym,
                                                  @PathVariable UUID cabinet, @RequestBody RecordRange range) {
        return lockers.syncDeviceRecords(admin,gym,cabinet,range.start(),range.end(),range.page());
    }

    @GetMapping("/cabinets/{cabinet}/actions")
    List<LockerDeviceControls.ActionInfo> actions(@CurrentAdmin AdminPayload admin, @PathVariable UUID gym,
                                                   @PathVariable UUID cabinet) {
        return lockers.deviceActions(admin,gym,cabinet);
    }

    @PostMapping("/cabinets/{cabinet}/actions")
    LockerDeviceControls.Result execute(@CurrentAdmin AdminPayload admin, @PathVariable UUID gym,
                                        @PathVariable UUID cabinet, @RequestBody LockerDeviceControls.Input input) {
        return lockers.deviceAction(admin,gym,cabinet,input,null);
    }

    @PostMapping(value="/cabinets/{cabinet}/actions/photo", consumes=MediaType.MULTIPART_FORM_DATA_VALUE)
    LockerDeviceControls.Result upload(@CurrentAdmin AdminPayload admin, @PathVariable UUID gym,
                                        @PathVariable UUID cabinet, @RequestPart("input") LockerDeviceControls.Input input,
                                        @RequestPart("file") MultipartFile file) throws IOException {
        return lockers.devicePhoto(admin,gym,cabinet,input,file);
    }

    record Reconciliation(String note, boolean onsiteVerified) {}

    @PostMapping("/cabinets/{cabinet}/actions/{request}/reconcile")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void reconcile(@CurrentAdmin AdminPayload admin, @PathVariable UUID gym, @PathVariable UUID cabinet,
                   @PathVariable UUID request, @RequestBody Reconciliation input) {
        lockers.reconcileDeviceAction(admin,gym,cabinet,request,input.note(),input.onsiteVerified());
    }

    @PutMapping("/cabinets/{cabinet}/mode")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void mode(@CurrentAdmin AdminPayload admin, @PathVariable UUID gym, @PathVariable UUID cabinet,
              @RequestBody StoreLockers.CabinetMode mode) {
        lockers.mode(admin,gym,cabinet,mode);
    }

    @PostMapping("/uses/{use}/assist")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void assist(@CurrentAdmin AdminPayload admin, @PathVariable UUID gym, @PathVariable UUID use,
                @RequestBody StoreLockers.Assistance input) {
        lockers.assist(admin,gym,use,input);
    }
}
