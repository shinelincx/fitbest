package com.ifitbest.server.module.locker;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.ifitbest.server.common.auth.Authed;
import com.ifitbest.server.common.auth.AuthedAdmin;
import com.ifitbest.server.common.auth.CurrentAdmin;
import com.ifitbest.server.common.auth.CurrentUser;
import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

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
                            @RequestParam(defaultValue="0") int offset) {
        return lockers.adminView(admin,gym,offset);
    }

    @PostMapping("/cabinets")
    @ResponseStatus(HttpStatus.CREATED)
    Map<String,UUID> register(@CurrentAdmin AdminPayload admin, @PathVariable UUID gym,
                              @RequestBody StoreLockers.CabinetInput input) {
        return Map.of("id",lockers.register(admin,gym,input));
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
