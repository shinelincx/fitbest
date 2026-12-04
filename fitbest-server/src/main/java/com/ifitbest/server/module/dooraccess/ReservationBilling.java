package com.ifitbest.server.module.dooraccess;

import static com.ifitbest.server.common.error.BizException.conflict;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.UUID;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class ReservationBilling {
    private final JdbcTemplate db;

    ReservationBilling(JdbcTemplate db) {
        this.db = db;
    }

    record Option(UUID benefitId, UUID cardId, UUID memberId, String name, String kind,
                  LocalDate startsOn, LocalDate endsOn, BigDecimal available, BigDecimal amount) {
        boolean covers(LocalDate first, LocalDate last) {
            return !startsOn.isAfter(first) && (endsOn == null || !endsOn.isBefore(last))
                && amount != null && available.compareTo(amount) >= 0;
        }
    }

    List<Option> options(UUID user, UUID gym, UUID selected) {
        String extra = selected == null ? "" : " AND b.id=? FOR UPDATE OF c,b";
        Object[] args = selected == null ? new Object[]{gym, user, gym} : new Object[]{gym, user, gym, selected};
        String sql = """
            SELECT b.id,c.id AS card_id,c.member_id,c.name,b.kind,c.starts_on,c.ends_on,b.balance-b.held AS available,
                   CASE b.kind WHEN 'term' THEN 0 WHEN 'visit' THEN 1 ELSE p.price END AS amount
            FROM membership_cards c JOIN membership_benefits b ON b.card_id=c.id
            JOIN door_member_profiles m ON m.id=c.member_id
            LEFT JOIN membership_gym_prices p ON p.gym_id=?
            WHERE m.user_id=? AND ?=ANY(c.gym_ids) AND c.state='active' AND NOT c.pending_change
              AND b.kind IN ('term','visit','stored')
            """;
        return db.query(sql + (selected == null ? """
            ORDER BY CASE b.kind WHEN 'term' THEN 0 WHEN 'visit' THEN 1 ELSE 2 END,
              c.ends_on NULLS LAST,c.id,b.id
            """ : extra), (rs, row) -> new Option(rs.getObject("id", UUID.class), rs.getObject("card_id", UUID.class),
                rs.getObject("member_id", UUID.class), rs.getString("name"), rs.getString("kind"),
                rs.getObject("starts_on",LocalDate.class), rs.getObject("ends_on",LocalDate.class),
                rs.getBigDecimal("available"), rs.getBigDecimal("amount")), args);
    }

    static List<Option> covering(List<Option> options, OffsetDateTime start, OffsetDateTime end, String timezone) {
        var zone = ZoneId.of(timezone);
        var first = start.atZoneSameInstant(zone).toLocalDate();
        var last = end.minusNanos(1).atZoneSameInstant(zone).toLocalDate();
        return options.stream().filter(option -> option.covers(first,last)).toList();
    }

    String missingEntitlement(UUID user, UUID gym) {
        return db.queryForObject("""
            SELECT CASE WHEN count(*)=0 THEN '请先办理并关联会员卡'
              WHEN NOT bool_or(?=ANY(c.gym_ids)) THEN '会员卡未包含这家门店'
              WHEN NOT bool_or(c.state='active' AND NOT c.pending_change AND ?=ANY(c.gym_ids))
                THEN '适用于本店的会员卡已停用或正在办理变更'
              ELSE '课程权益不含普通场馆入场' END
            FROM membership_cards c JOIN door_member_profiles m ON m.id=c.member_id WHERE m.user_id=?
            """,String.class,gym,gym,user);
    }

    static String shortfall(List<Option> options, OffsetDateTime start, OffsetDateTime end, String timezone) {
        var zone = ZoneId.of(timezone);
        var first = start.atZoneSameInstant(zone).toLocalDate();
        var last = end.minusNanos(1).atZoneSameInstant(zone).toLocalDate();
        var inDate = options.stream().filter(o -> !o.startsOn().isAfter(first) && (o.endsOn()==null || !o.endsOn().isBefore(last))).toList();
        if (inDate.isEmpty()) return "卡有效期未覆盖整个预约时段";
        if (inDate.stream().allMatch(o -> o.amount()==null)) return "该门店尚未配置储值入场价";
        return "扣除其他预约的预占后，可用次数或余额不足";
    }

    void hold(UUID booking, UUID user, UUID gym, OffsetDateTime start, OffsetDateTime end,
              String timezone, UUID benefitId, BigDecimal quote) {
        if (benefitId == null) throw conflict("请选择适用于该门店和时段的有效会员卡");
        var selected = covering(options(user, gym, benefitId), start, end, timezone).stream().findFirst()
            .orElseThrow(() -> conflict("会员卡不适用、已停用，或可用次数或余额不足，请重新选卡"));
        if (quote == null || quote.compareTo(selected.amount()) != 0) throw conflict("入场报价已更新，请重新确认");
        db.update("UPDATE membership_benefits SET held=held+? WHERE id=?", selected.amount(), benefitId);
        db.update("""
            INSERT INTO membership_reservations(booking_id,card_id,member_id,benefit_id,amount)
            VALUES(?,?,?,?,?)
            """, booking,selected.cardId(),selected.memberId(),benefitId,selected.amount());
    }

    void release(UUID booking, boolean offline) {
        db.update("""
            WITH released AS (
              UPDATE membership_reservations SET state=? WHERE booking_id=? AND state='held' RETURNING benefit_id,amount
            ) UPDATE membership_benefits b SET held=b.held-r.amount FROM released r WHERE b.id=r.benefit_id
            """, offline ? "unverified" : "released", booking);
    }

    void expireUnverified() {
        var rows = db.queryForList("""
            SELECT s.id FROM store_reservations s JOIN membership_reservations h ON h.booking_id=s.id
            WHERE h.state='held' AND s.entered_at IS NULL AND s.ends_at<=now()-interval '24 hours'
            ORDER BY s.ends_at LIMIT 100 FOR UPDATE OF s SKIP LOCKED
            """, UUID.class);
        for (UUID id : rows) release(id, true);
    }

    boolean settle(UUID booking, OffsetDateTime occurred, boolean manual) {
        var rows = db.queryForList("""
            SELECT h.*,b.kind,c.name,m.user_id AS current_user,c.member_id AS current_member,c.state AS card_state,
                   s.user_id,s.gym_id,g.name AS gym_name,s.timezone,s.ends_at<=now()-interval '24 hours' AS overdue
            FROM membership_reservations h JOIN membership_cards c ON c.id=h.card_id
            JOIN membership_benefits b ON b.id=h.benefit_id JOIN door_member_profiles m ON m.id=c.member_id
            JOIN store_reservations s ON s.id=h.booking_id JOIN gyms g ON g.id=s.gym_id
            WHERE h.booking_id=? AND h.state=? FOR UPDATE OF h,c,b
            """, booking, manual ? "unverified" : "held");
        if (rows.isEmpty()) return false;
        var row = rows.get(0);
        if (!manual && Boolean.TRUE.equals(row.get("overdue"))) {
            release(booking,true);
            return false;
        }
        var amount = (BigDecimal) row.get("amount");
        if (!row.get("user_id").equals(row.get("current_user")) || !row.get("member_id").equals(row.get("current_member"))
            || "refunded".equals(row.get("card_state")) || (manual && !"active".equals(row.get("card_state")))) {
            if (manual) return false;
            throw conflict("原卡已变更，需登记差异处理");
        }
        BigDecimal reserved = manual ? BigDecimal.ZERO : amount;
        var remaining = db.query("""
            UPDATE membership_benefits SET balance=balance-?,held=held-?
            WHERE id=? AND balance-held+? >= ? RETURNING balance
            """, (rs,i) -> rs.getBigDecimal(1),amount,reserved,row.get("benefit_id"),reserved,amount);
        if (remaining.isEmpty()) {
            if (manual) return false;
            throw conflict("原卡额度不足，需登记差异处理");
        }
        db.update("UPDATE membership_reservations SET state='settled',settled_at=? WHERE booking_id=?", occurred,booking);
        if ("term".equals(row.get("kind"))) return true;
        String unit = "visit".equals(row.get("kind")) ? "次" : "元";
        String time = occurred.atZoneSameInstant(ZoneId.of((String) row.get("timezone")))
            .format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm"));
        String detail = "%s %s，%s扣除 %s %s，剩余 %s %s".formatted(row.get("gym_name"),time,row.get("name"),
            amount.toPlainString(),unit,remaining.get(0).toPlainString(),unit);
        db.update("""
            INSERT INTO membership_entries(id,card_id,member_id,gym_id,kind,benefit_id,delta,remaining,details,operation_id)
            VALUES(?,?,?,?,'admission',?,?,?,?,?)
            """, UUID.randomUUID(),row.get("card_id"),row.get("member_id"),row.get("gym_id"),row.get("benefit_id"),
            amount.negate(),remaining.get(0),detail,booking);
        notify(db,(UUID)row.get("user_id"),booking,"预约入场扣费",detail);
        return true;
    }

    static void notify(JdbcTemplate db, UUID user, UUID booking, String title, String detail) {
        db.update("""
            INSERT INTO notifications(id,user_id,type,title,body,link,created_at)
            VALUES(?,?,'membership',?,?,?,now() AT TIME ZONE 'UTC')
            """,UUID.randomUUID(),user,title,detail,"/profile/store-reservations?reservation="+booking);
    }
}
