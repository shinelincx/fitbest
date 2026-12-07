package com.ifitbest.server.module.dooraccess;

import static com.ifitbest.server.common.error.BizException.badRequest;
import static com.ifitbest.server.common.error.BizException.conflict;
import static com.ifitbest.server.common.error.BizException.notFound;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class ReservationBillingReviews {
    record Evidence(String evidence, OffsetDateTime occurredAt) {}
    record Review(Boolean approved) {}
    record Confirmation(Boolean confirmed) {}

    private final JdbcTemplate db;
    private final StoreReservations bookings;
    private final ReservationBilling billing;
    private final DoorAccessService access;

    ReservationBillingReviews(JdbcTemplate db, StoreReservations bookings, ReservationBilling billing, DoorAccessService access) {
        this.db = db;
        this.bookings = bookings;
        this.billing = billing;
        this.access = access;
    }

    List<Map<String,Object>> queue(AdminPayload actor, UUID gym) {
        bookings.scopedGym(actor,gym,false,false);
        return db.queryForList("""
            SELECT b.id AS booking_id,b.gym_id,g.name AS gym_name,b.starts_at,b.ends_at,b.entered_at,b.entry_reference,
                   m.name AS member_name,c.name AS card_name,t.kind AS benefit_kind,h.amount,
                   coalesce(r.state,CASE WHEN h.state='held' THEN 'awaiting_verification' ELSE 'unverified' END) AS review_state,
                   r.evidence,r.occurred_at,r.submitted_at
            FROM store_reservations b JOIN gyms g ON g.id=b.gym_id JOIN membership_reservations h ON h.booking_id=b.id
            JOIN door_member_profiles m ON m.id=h.member_id JOIN membership_cards c ON c.id=h.card_id
            JOIN membership_benefits t ON t.id=h.benefit_id LEFT JOIN membership_late_reviews r ON r.booking_id=b.id
            WHERE b.gym_id=? AND (h.state='unverified' OR r.booking_id IS NOT NULL OR
                (h.state='held' AND b.ends_at<=now() AND b.entered_at IS NULL))
            ORDER BY CASE WHEN r.state IS NULL OR r.state='submitted' THEN 0 ELSE 1 END,b.ends_at DESC
            """, gym);
    }

    @Transactional
    public Map<String,Object> submit(AdminPayload actor, UUID id, Evidence input) {
        var row = bookings.adminBooking(actor,id);
        String evidence = input.evidence()==null ? "" : input.evidence().strip();
        var occurred = input.occurredAt();
        if (evidence.isEmpty() || evidence.length()>1000 || occurred==null
            || occurred.isBefore(StoreReservations.time(row,"opens_at")) || !occurred.isBefore(StoreReservations.time(row,"ends_at"))
            || occurred.isAfter(OffsetDateTime.now())) throw badRequest("请填写入场窗口内的通行时间和可核对的证据");
        var previous = access.first("SELECT evidence,occurred_at FROM membership_late_reviews WHERE booking_id=?",id);
        if (previous!=null) {
            if (evidence.equals(previous.get("evidence")) && occurred.isEqual(StoreReservations.time(previous,"occurred_at"))) return bookings.booking(id);
            throw conflict("该预约已有核对记录");
        }
        int changed = db.update("""
            INSERT INTO membership_late_reviews(booking_id,evidence,occurred_at,submitted_by)
            SELECT booking_id,?,?,? FROM membership_reservations WHERE booking_id=? AND state='unverified'
            """,evidence,occurred,UUID.fromString(actor.aid()),id);
        if (changed!=1) throw conflict("该预约未进入迟到核对");
        return bookings.booking(id);
    }

    @Transactional
    public Map<String,Object> review(AdminPayload actor, UUID id, Review input) {
        var row = bookings.adminBooking(actor,id);
        bookings.scopedGym(actor,(UUID)row.get("gym_id"),true,false);
        if (input.approved()==null) throw badRequest("请选择审核结果");
        var review = requireReview(id);
        String state = input.approved() ? "approved" : "declined";
        if (state.equals(review.get("state")) && review.get("reviewed_by")!=null) return bookings.booking(id);
        if (!"submitted".equals(review.get("state"))) throw conflict("该凭据已完成审核");
        db.update("UPDATE membership_late_reviews SET state=?,reviewed_by=?,reviewed_at=now() WHERE booking_id=?",
            state,UUID.fromString(actor.aid()),id);
        if (input.approved()) {
            ReservationBilling.notify(db,(UUID)row.get("user_id"),id,"请确认预约入场补扣",
                "门店已核验迟到的入场凭据，请在预约记录中核对原卡与原约定费用。");
        }
        return bookings.booking(id);
    }

    @Transactional
    public Map<String,Object> confirm(UUID user, UUID id, Confirmation input) {
        bookings.lockUser(user);
        var booking = access.first("SELECT gym_id FROM store_reservations WHERE user_id=? AND id=? FOR UPDATE",user,id);
        if (booking==null) throw notFound("预约不存在");
        bookings.requireEnabledMember(user, (UUID) booking.get("gym_id"));
        if (input.confirmed()==null) throw badRequest("请选择是否确认");
        var review = requireReview(id);
        if (review.get("confirmed_at")!=null) return bookings.booking(id);
        if (!"approved".equals(review.get("state"))) throw conflict("该凭据尚未获准补扣");
        var occurred = StoreReservations.time(review,"occurred_at");
        String state = "declined";
        if (input.confirmed()) {
            state = billing.settle(id,occurred,true) ? "settled" : "difference";
            if ("settled".equals(state)) {
                db.update("UPDATE store_reservations SET entered_at=coalesce(entered_at,?),state='confirmed' WHERE id=?",occurred,id);
            }
        }
        db.update("UPDATE membership_late_reviews SET state=?,confirmed_at=now() WHERE booking_id=?",state,id);
        return bookings.booking(id);
    }

    private Map<String,Object> requireReview(UUID id) {
        var row = access.first("SELECT * FROM membership_late_reviews WHERE booking_id=? FOR UPDATE",id);
        if (row==null) throw conflict("请先提交迟到入场凭据");
        return row;
    }
}
