package com.ifitbest.server.module.dooraccess;

import static com.ifitbest.server.common.error.BizException.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class MembershipCardChanges {
    record Request(UUID operationId, UUID memberId, String kind, String reason, UUID targetMemberId, LocalDate newEndsOn) {}
    record Review(Boolean approved, BigDecimal approvedAmount) {}
    record Receipt(BigDecimal actualAmount, String receipt) {}

    private static final Set<String> KINDS = Set.of("stop", "resume", "extend", "transfer", "refund");
    private static final Set<String> BLOCKING = Set.of("stop", "transfer", "refund");
    private final JdbcTemplate db;
    private final DoorAccessService access;
    private final ReservationCardChanges reservations;

    private final DoorMemberProfiles profiles;

    MembershipCardChanges(JdbcTemplate db, DoorAccessService access, ReservationCardChanges reservations, DoorMemberProfiles profiles) {
        this.db = db;
        this.access = access;
        this.reservations = reservations;
        this.profiles = profiles;
    }

    List<Map<String, Object>> list(AdminPayload actor, UUID gym, int offset) {
        access.gym(actor, gym);
        return db.queryForList("""
            SELECT r.*,c.name AS card_name,m.name AS member_name,t.name AS target_name,
                a.name AS requester,v.name AS reviewer,f.name AS refund_operator
            FROM membership_card_changes r JOIN membership_cards c ON c.id=r.card_id
            JOIN door_member_profiles m ON m.id=r.member_id LEFT JOIN door_member_profiles t ON t.id=r.target_member_id
            JOIN admin_users a ON a.id=r.requested_by LEFT JOIN admin_users v ON v.id=r.reviewed_by
            LEFT JOIN admin_users f ON f.id=r.refunded_by WHERE c.gym_id=?
            ORDER BY (r.state='pending') DESC,r.requested_at DESC,r.id LIMIT 50 OFFSET ?
            """, gym, Math.max(0, offset));
    }

    List<Map<String, Object>> impact(AdminPayload actor, UUID gym, UUID id) {
        access.gym(actor, gym);
        card(gym, id, false);
        return reservations.impact(id);
    }

    List<Map<String, Object>> members(AdminPayload actor, UUID gym, String search, boolean forTransfer, boolean enabledOnly, int offset) {
        UUID org = (UUID) access.gym(actor, gym).get("org_id");
        return db.queryForList("""
            SELECT m.id,m.name,g.name AS gym_name FROM door_member_profiles m JOIN gyms g ON g.id=m.gym_id
            WHERE m.org_id=? AND (? OR m.gym_id=? OR (? AND lower(m.name)=lower(?)))
              AND (? OR m.enabled) AND strpos(lower(m.name),lower(?))>0
            ORDER BY m.name,m.id LIMIT 50 OFFSET ?
            """, org, !"gym_admin".equals(actor.role()), gym, forTransfer, search.strip(),
            !(forTransfer || enabledOnly), search.strip(), Math.max(offset,0));
    }

    @Transactional
    public UUID request(AdminPayload actor, UUID gym, UUID id, Request input) {
        UUID org = (UUID) access.gym(actor, gym).get("org_id");
        if (input.operationId() == null || input.memberId() == null || input.kind() == null || !KINDS.contains(input.kind())) {
            throw badRequest("请指定卡务类型、会员及操作编号");
        }
        String reason = required(input.reason(), "办理原因");
        var card = card(gym, id, true);
        var replay = access.first("SELECT * FROM membership_card_changes WHERE id=?", input.operationId());
        if (replay != null) {
            if (!id.equals(replay.get("card_id")) || !input.memberId().equals(replay.get("member_id")) ||
                !UUID.fromString(actor.aid()).equals(replay.get("requested_by")) || !input.kind().equals(replay.get("kind")) ||
                !reason.equals(replay.get("reason")) || !Objects.equals(input.targetMemberId(), replay.get("target_member_id")) ||
                !Objects.equals(input.newEndsOn(), date(replay, "new_ends_on"))) throw conflict("操作编号已被其他申请使用");
            return input.operationId();
        }
        if (!input.memberId().equals(card.get("member_id"))) throw conflict("持卡人已变化，请刷新");
        profiles.requireEnabledMember(org, input.memberId(), "持卡会员不存在");
        if (access.first("SELECT id FROM membership_card_changes WHERE card_id=? AND state='pending'", id) != null) {
            throw conflict("这张卡已有待审批申请");
        }
        if ("refunded".equals(card.get("state"))) throw conflict("该卡已退卡");
        if (("stop".equals(input.kind()) && !"active".equals(card.get("state"))) ||
            ("resume".equals(input.kind()) && !"stopped".equals(card.get("state")))) throw conflict("当前卡状态不支持该操作");
        var oldEnd = date(card, "ends_on");
        if ("extend".equals(input.kind())) {
            if (oldEnd == null || input.newEndsOn() == null || !input.newEndsOn().isAfter(oldEnd)) {
                throw badRequest("请选择晚于原到期日的新到期日");
            }
        } else if (input.newEndsOn() != null) throw badRequest("仅延期申请可设置新到期日");
        if ("transfer".equals(input.kind())) {
            if (input.targetMemberId() == null || input.memberId().equals(input.targetMemberId())) {
                throw badRequest("请选择发卡组织内的另一位会员");
            }
            profiles.requireEnabledMember(org, input.targetMemberId(), "请选择发卡组织内的另一位会员");
        } else if (input.targetMemberId() != null) throw badRequest("仅转让申请可指定受让人");
        int inserted = db.update("""
            INSERT INTO membership_card_changes(id,card_id,member_id,kind,reason,requested_by,target_member_id,old_ends_on,new_ends_on)
            VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING
            """, input.operationId(), id, input.memberId(), input.kind(), reason, UUID.fromString(actor.aid()),
            input.targetMemberId(), oldEnd, input.newEndsOn());
        if (inserted == 0) throw conflict("操作编号已被其他申请使用");
        if (BLOCKING.contains(input.kind())) {
            db.update("UPDATE membership_cards SET pending_change=true WHERE id=?", id);
            reservations.notifyAffected(id);
        }
        return input.operationId();
    }

    @Transactional
    public void review(AdminPayload actor, UUID gym, UUID request, Review input) {
        UUID org = (UUID) access.gym(actor, gym).get("org_id");
        if (!"super".equals(actor.role()) && !("org_admin".equals(actor.role()) && org.toString().equals(actor.orgId()))) {
            throw forbidden("仅组织管理员可审批卡务");
        }
        if (input.approved() == null) throw badRequest("请选择审批结果");
        var row = lockRequest(gym, request);
        var reviewer = UUID.fromString(actor.aid());
        var kind = (String) row.get("kind");
        var amount = input.approved() && "refund".equals(kind) ? money(input.approvedAmount()) : null;
        if (amount == null && input.approvedAmount() != null) throw badRequest("仅同意退卡时可填写核准金额");
        String decision = input.approved() ? "approved" : "rejected";
        if (!"pending".equals(row.get("state"))) {
            if (decision.equals(row.get("state")) && Objects.equals(amount, row.get("approved_amount"))) return;
            throw conflict("该申请已经审批");
        }
        UUID card = (UUID) row.get("card_id");
        if (input.approved()) {
            profiles.requireEnabledMember(org, (UUID) row.get("member_id"), "持卡会员不存在");
            if (row.get("target_member_id") instanceof UUID target) {
                profiles.requireEnabledMember(org, target, "受让会员不存在");
            }
            if (BLOCKING.contains(kind)) reservations.prepareApproval(card);
            switch (kind) {
                case "stop" -> db.update("UPDATE membership_cards SET state='stopped' WHERE id=?", card);
                case "resume" -> db.update("UPDATE membership_cards SET state='active' WHERE id=?", card);
                case "extend" -> db.update("UPDATE membership_cards SET ends_on=? WHERE id=?", row.get("new_ends_on"), card);
                case "transfer" -> db.update("UPDATE membership_cards SET member_id=? WHERE id=?", row.get("target_member_id"), card);
                case "refund" -> db.update("UPDATE membership_cards SET state='refunded' WHERE id=?", card);
                default -> throw new IllegalStateException("未知卡务类型");
            }
        }
        db.update("UPDATE membership_cards SET pending_change=false WHERE id=?", card);
        db.update("UPDATE membership_card_changes SET state=?,reviewed_by=?,reviewed_at=now(),approved_amount=? WHERE id=?",
            decision, reviewer, amount, request);
    }

    @Transactional
    public void confirmRefund(AdminPayload actor, UUID gym, UUID request, Receipt input) {
        access.gym(actor, gym);
        var row = lockRequest(gym, request);
        if (!"approved".equals(row.get("state")) || !"refund".equals(row.get("kind"))) throw conflict("退卡申请尚未核准");
        var paid = money(input.actualAmount());
        String receipt = required(input.receipt(), "退款凭据");
        if (row.get("refunded_at") != null) {
            if (paid.equals(row.get("actual_amount")) && receipt.equals(row.get("refund_receipt"))) return;
            throw conflict("退款已登记，请核对原记录");
        }
        if (paid.compareTo((BigDecimal) row.get("approved_amount")) > 0) throw badRequest("实退金额超过核准金额");
        db.update("UPDATE membership_card_changes SET actual_amount=?,refund_receipt=?,refunded_at=now(),refunded_by=? WHERE id=?",
            paid, receipt, UUID.fromString(actor.aid()), request);
    }

    private Map<String, Object> card(UUID gym, UUID id, boolean lock) {
        var row = access.first("SELECT * FROM membership_cards WHERE id=? AND gym_id=?" + (lock ? " FOR UPDATE" : ""), id, gym);
        if (row == null) throw notFound("会员卡不存在或不在经办范围");
        return row;
    }

    private Map<String, Object> lockRequest(UUID gym, UUID request) {
        var row = access.first("""
            SELECT r.card_id FROM membership_card_changes r JOIN membership_cards c ON c.id=r.card_id
            WHERE r.id=? AND c.gym_id=? FOR UPDATE OF c
            """, request, gym);
        if (row == null) throw notFound("卡务申请不存在或不在经办范围");
        return access.first("SELECT * FROM membership_card_changes WHERE id=? FOR UPDATE", request);
    }

    private static LocalDate date(Map<String, Object> row, String field) {
        var value = (java.sql.Date) row.get(field);
        return value == null ? null : value.toLocalDate();
    }

    private static BigDecimal money(BigDecimal value) {
        if (value == null || value.signum() < 0 || value.stripTrailingZeros().scale() > 2 ||
            value.compareTo(new BigDecimal("1000000000000")) >= 0) throw badRequest("请填写有效金额，最多两位小数");
        return value.setScale(2);
    }

    private static String required(String value, String label) {
        if (value == null || value.isBlank() || value.strip().length() > 400) throw badRequest("请填写" + label + "，最多 400 字");
        return value.strip();
    }
}
