package com.ifitbest.server.module.dooraccess;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.ifitbest.server.common.auth.Authed;
import com.ifitbest.server.common.auth.CurrentUser;
import com.ifitbest.server.common.auth.AuthedAdmin;
import com.ifitbest.server.common.auth.CurrentAdmin;
import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/admin/store-reservations")
@AuthedAdmin
class StoreReservationController {
    private final StoreReservations reservations;

    private final ReservationBillingReviews billingReviews;

    StoreReservationController(StoreReservations reservations, ReservationBillingReviews billingReviews) {
        this.billingReviews = billingReviews;
        this.reservations = reservations;
    }

    @GetMapping("/gyms/{gym}/billing-reviews")
    List<Map<String,Object>> billingQueue(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym) {
        return billingReviews.queue(actor,gym);
    }

    @PostMapping("/{id}/billing-evidence")
    Map<String,Object> evidence(@CurrentAdmin AdminPayload actor, @PathVariable UUID id, @RequestBody ReservationBillingReviews.Evidence input) {
        return billingReviews.submit(actor,id,input);
    }

    @PostMapping("/{id}/billing-review")
    Map<String,Object> review(@CurrentAdmin AdminPayload actor, @PathVariable UUID id, @RequestBody ReservationBillingReviews.Review input) {
        return billingReviews.review(actor,id,input);
    }

    @GetMapping("/gyms/{gym}")
    StoreReservations.Rule rule(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym) {
        return reservations.rule(actor, gym);
    }

    @PutMapping("/gyms/{gym}")
    StoreReservations.Rule saveRule(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym,
                                   @RequestBody StoreReservations.Rule rule,
                                   @RequestParam(name = "section", required = false) String section) {
        return reservations.saveRule(actor, gym, rule, section);
    }

    @GetMapping("/gyms/{gym}/devices")
    List<Map<String, Object>> devices(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym) {
        return reservations.devices(actor, gym);
    }

    @GetMapping("/gyms/{gym}/schedule")
    StoreReservations.WeekSchedule schedule(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym,
                                             @RequestParam(required=false) LocalDate week) {
        return reservations.schedule(actor,gym,week);
    }

    @GetMapping("/gyms/{gym}/date-exception/{date}")
    StoreReservations.DateSchedule dateSchedule(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym,
                                                 @PathVariable @DateTimeFormat(iso=DateTimeFormat.ISO.DATE) LocalDate date) {
        return reservations.dateSchedule(actor, gym, date);
    }

    @PutMapping("/gyms/{gym}/date-exception/{date}")
    StoreReservations.Rule saveDateException(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym,
                                              @PathVariable @DateTimeFormat(iso=DateTimeFormat.ISO.DATE) LocalDate date,
                                              @RequestBody StoreReservations.DateException input) {
        return reservations.saveDateException(actor, gym, date, input);
    }

    @DeleteMapping("/gyms/{gym}/date-exception/{date}")
    StoreReservations.Rule removeDateException(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym,
                                                @PathVariable @DateTimeFormat(iso=DateTimeFormat.ISO.DATE) LocalDate date) {
        return reservations.saveDateException(actor, gym, date, null);
    }

    @GetMapping("/gyms/{gym}/bookings")
    List<Map<String, Object>> bookings(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym,
        @RequestParam(required=false) java.time.LocalDate date, @RequestParam(required=false) String state,
        @RequestParam(required=false) String door, @RequestParam(defaultValue="0") int offset) {
        return reservations.list(actor, gym, date, state, door, offset);
    }

    @GetMapping("/gyms/{gym}/closure")
    List<Map<String, Object>> impact(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym,
                                    @RequestParam(required=false) LocalDate date,
                                    @RequestParam(required=false) @DateTimeFormat(iso=DateTimeFormat.ISO.DATE_TIME) LocalDateTime start,
                                    @RequestParam(required=false) @DateTimeFormat(iso=DateTimeFormat.ISO.DATE_TIME) LocalDateTime end) {
        return reservations.impact(actor,gym,new StoreReservations.Closure(date,start,end,null));
    }

    @PostMapping("/gyms/{gym}/closure")
    Map<String, Integer> close(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym,
                               @RequestBody StoreReservations.Closure input) {
        return reservations.close(actor, gym, input);
    }

    @PostMapping("/{id}/cancel")
    Map<String, Object> cancel(@CurrentAdmin AdminPayload actor, @PathVariable UUID id,
                               @RequestBody StoreReservations.Cancellation input) {
        var result = reservations.cancelByAdmin(actor, id, input);
        if (result.get("entered_at") != null && !"cancelled".equals(result.get("state"))) {
            throw com.ifitbest.server.common.error.BizException.conflict("已经入场不能取消");
        }
        return result;
    }

    @PostMapping("/{id}/contact")
    org.springframework.http.ResponseEntity<Map<String, String>> contact(@CurrentAdmin AdminPayload actor, @PathVariable UUID id) {
        return org.springframework.http.ResponseEntity.ok().cacheControl(org.springframework.http.CacheControl.noStore())
            .body(reservations.contact(actor, id));
    }

    @PostMapping("/{id}/retry")
    void retry(@CurrentAdmin AdminPayload actor, @PathVariable UUID id) {
        reservations.retry(actor, id);
    }

    @PostMapping("/{id}/no-entry")
    Map<String,Object> noEntry(@CurrentAdmin AdminPayload actor, @PathVariable UUID id,
                               @RequestBody StoreReservations.Cancellation input) {
        var result = reservations.noEntry(actor,id,input.reason());
        if (result.get("entered_at")!=null) throw com.ifitbest.server.common.error.BizException.conflict("已查到当次入场记录，请核对入场凭据");
        return result;
    }
}


@RestController
@RequestMapping("/api/v1/me/store-reservations")
@Authed
class StoreReservationUserController {
    private final StoreReservations reservations;

    private final ReservationBillingReviews billingReviews;

    StoreReservationUserController(StoreReservations reservations, ReservationBillingReviews billingReviews) {
        this.billingReviews = billingReviews;
        this.reservations = reservations;
    }

    @GetMapping("/{id}/cards")
    List<ReservationBilling.Option> cards(@CurrentUser UUID user, @PathVariable UUID id) {
        return reservations.replacementCards(user,id);
    }

    @GetMapping("/{id}")
    Map<String,Object> mine(@CurrentUser UUID user, @PathVariable UUID id) {
        return reservations.mine(user,id);
    }

    @PostMapping("/{id}/change-card")
    Map<String,Object> changeCard(@CurrentUser UUID user, @PathVariable UUID id, @RequestBody StoreReservations.CardSelection input) {
        return reservations.changeCard(user,id,input);
    }

    @PostMapping("/{id}/billing-confirmation")
    Map<String,Object> confirmBilling(@CurrentUser UUID user, @PathVariable UUID id, @RequestBody ReservationBillingReviews.Confirmation input) {
        return billingReviews.confirm(user,id,input);
    }

    @GetMapping("/gyms")
    List<Map<String, Object>> gyms() {
        return reservations.openGyms();
    }

    @GetMapping("/gyms/{gym}/slots")
    StoreReservations.Availability slots(@CurrentUser UUID user, @PathVariable UUID gym) {
        return reservations.availability(user, gym);
    }

    @GetMapping
    List<Map<String, Object>> mine(@CurrentUser UUID user) {
        return reservations.mine(user);
    }

    @PostMapping
    Map<String, Object> create(@CurrentUser UUID user, @RequestBody StoreReservations.Selection selection) {
        return reservations.create(user, selection);
    }

    @PostMapping("/{id}/cancel")
    Map<String, Object> cancel(@CurrentUser UUID user, @PathVariable UUID id) {
        var result = reservations.cancel(user, id);
        if (result.get("entered_at") != null) throw com.ifitbest.server.common.error.BizException.conflict("已经入场不能取消");
        return result;
    }
}
