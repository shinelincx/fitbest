package com.ifitbest.server.module.dooraccess;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.ifitbest.server.common.auth.AuthedAdmin;
import com.ifitbest.server.common.auth.CurrentAdmin;
import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import org.springframework.web.bind.annotation.*;

@AuthedAdmin
@RestController
@RequestMapping("/api/v1/admin/membership/gyms/{gym}")
class MembershipCardChangesController {
    private final MembershipCardChanges changes;

    MembershipCardChangesController(MembershipCardChanges changes) {
        this.changes = changes;
    }

    @GetMapping("/changes")
    List<Map<String, Object>> changes(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym,
                                      @RequestParam(defaultValue = "0") int offset) {
        return changes.list(actor, gym, offset);
    }

    @GetMapping("/cards/{card}/impact")
    List<Map<String, Object>> impact(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym, @PathVariable UUID card) {
        return changes.impact(actor, gym, card);
    }

    @GetMapping("/member-options")
    List<Map<String, Object>> members(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym,
            @RequestParam(defaultValue = "") String search, @RequestParam(defaultValue = "false") boolean forTransfer,
            @RequestParam(defaultValue = "false") boolean enabledOnly, @RequestParam(defaultValue = "0") int offset) {
        return changes.members(actor, gym, search, forTransfer, enabledOnly, offset);
    }

    @PostMapping("/cards/{card}/changes")
    Map<String, UUID> request(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym, @PathVariable UUID card,
                              @RequestBody MembershipCardChanges.Request input) {
        return Map.of("id", changes.request(actor, gym, card, input));
    }

    @PostMapping("/changes/{id}/review")
    void review(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym, @PathVariable UUID id,
                @RequestBody MembershipCardChanges.Review input) {
        changes.review(actor, gym, id, input);
    }

    @PostMapping("/changes/{id}/refund")
    void refund(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym, @PathVariable UUID id,
                @RequestBody MembershipCardChanges.Receipt input) {
        changes.confirmRefund(actor, gym, id, input);
    }
}
