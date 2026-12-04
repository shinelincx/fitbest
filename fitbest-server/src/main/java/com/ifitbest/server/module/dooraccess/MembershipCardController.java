package com.ifitbest.server.module.dooraccess;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.fasterxml.jackson.databind.JsonNode;
import com.ifitbest.server.common.auth.*;
import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import org.springframework.web.bind.annotation.*;

@RestController
@AuthedAdmin
@RequestMapping("/api/v1/admin/membership/gyms/{gym}")
class MembershipCardController {
    private final MembershipCards cards;
    private final MembershipExpiry expiry;

    MembershipCardController(MembershipCards cards, MembershipExpiry expiry) {
        this.cards = cards;
        this.expiry = expiry;
    }

    @GetMapping("/products")
    List<JsonNode> products(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym) {
        return cards.products(actor,gym);
    }

    @PostMapping("/products")
    Map<String,UUID> create(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym, @RequestBody MembershipCards.Product product) {
        return cards.saveProduct(actor,gym,null,product);
    }

    @PutMapping("/products/{id}")
    Map<String,UUID> product(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym, @PathVariable UUID id,
                             @RequestBody MembershipCards.Product product) {
        return cards.saveProduct(actor,gym,id,product);
    }

    @GetMapping("/cards")
    List<JsonNode> cards(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym, @RequestParam(required=false) UUID memberId,
                         @RequestParam(defaultValue="0") int offset) {
        return cards.cards(actor,gym,memberId,offset);
    }

    @PostMapping("/cards")
    Map<String,UUID> issue(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym, @RequestBody MembershipCards.Issue issue) {
        return cards.issue(actor,gym,issue);
    }

    @PostMapping("/cards/{id}/recharges")
    Map<String,UUID> recharge(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym, @PathVariable UUID id,
                              @RequestBody MembershipCards.Recharge recharge) {
        return cards.recharge(actor,gym,id,recharge);
    }

    @PostMapping("/cards/{id}/lessons")
    Map<String,UUID> lesson(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym, @PathVariable UUID id,
                            @RequestBody MembershipCards.Lesson lesson) {
        return cards.lesson(actor,gym,id,lesson);
    }

    @GetMapping("/entries")
    List<JsonNode> entries(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym,
                           @RequestParam(required=false) UUID memberId, @RequestParam(required=false) UUID cardId,
                           @RequestParam(defaultValue="0") int offset) {
        return cards.entries(actor,gym,memberId,cardId,offset);
    }

    @GetMapping("/expiry-contacts")
    List<Map<String,Object>> contacts(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym,
                                      @RequestParam(defaultValue="0") int offset) {
        return expiry.contacts(actor,gym,offset);
    }

    @GetMapping("/entry-price")
    MembershipCards.Price price(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym) {
        return cards.price(actor,gym);
    }

    @PutMapping("/entry-price")
    void price(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym, @RequestBody MembershipCards.Price price) {
        cards.setPrice(actor,gym,price);
    }
}

@RestController
@Authed
@RequestMapping("/api/v1/me/membership")
class MemberCardsController {
    private final MembershipCards service;

    MemberCardsController(MembershipCards service) {
        this.service = service;
    }

    @GetMapping("/cards")
    List<JsonNode> mine(@CurrentUser UUID user, @RequestParam(defaultValue="0") int offset) {
        return service.mine(user,offset);
    }

    @GetMapping("/entries")
    List<JsonNode> entries(@CurrentUser UUID user, @RequestParam(required=false) UUID cardId,
                           @RequestParam(defaultValue="0") int offset) {
        return service.myEntries(user,cardId,offset);
    }

    @GetMapping("/changes")
    List<JsonNode> changes(@CurrentUser UUID user, @RequestParam(defaultValue="0") int offset) {
        return service.myChanges(user,offset);
    }
}
