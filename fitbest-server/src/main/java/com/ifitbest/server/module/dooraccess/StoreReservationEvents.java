package com.ifitbest.server.module.dooraccess;

import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

@Component
class StoreReservationEvents {
    private static final DateTimeFormatter HIK_TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
    private final JdbcTemplate db;
    private final DoorAccessService access;
    private final DoorAccessCloud cloud;
    private final TransactionTemplate transactions;
    private final ReservationBilling billing;

    StoreReservationEvents(JdbcTemplate db, DoorAccessService access, DoorAccessCloud cloud,
                           TransactionTemplate transactions, ReservationBilling billing) {
        this.billing = billing;
        this.db = db;
        this.access = access;
        this.cloud = cloud;
        this.transactions = transactions;
    }

    private record Passage(OffsetDateTime time, String reference) {}

    boolean markEntered(Map<String, Object> booking) {
        UUID id = (UUID) booking.get("id");
        var target = access.first("""
            SELECT s.org_id,m.remote_team,m.remote_person FROM gyms s
            JOIN door_access_members m ON m.org_id=s.org_id AND m.user_id=?
            WHERE s.id=? AND m.remote_person IS NOT NULL
            """, booking.get("user_id"), booking.get("gym_id"));
        if (target == null || !cloud.enabled()) return false;
        var opens = StoreReservations.time(booking, "opens_at");
        var ends = StoreReservations.time(booking, "ends_at");
        var now = OffsetDateTime.now(ZoneOffset.UTC);
        var to = ends.isBefore(now) ? ends : now;
        if (!to.isAfter(opens)) return false;
        var zone = ZoneId.of((String) booking.get("timezone"));
        var devices = db.queryForList("SELECT device_id FROM door_access_grants WHERE reservation_id=? ORDER BY device_id",
            UUID.class,id);
        Passage earliest = null;
        for (UUID device : devices) {
            var match = passage(booking, target, device, opens, ends, to, zone);
            if (match != null && (earliest == null || match.time().isBefore(earliest.time()))) earliest = match;
        }
        if (earliest == null) return false;
        if (db.update("""
            UPDATE store_reservations SET entered_at=?,entry_reference=?,state='confirmed'
            WHERE id=? AND state<>'cancelled' AND entered_at IS NULL
            """, earliest.time(), earliest.reference(), id) == 1) {
            billing.settle(id, earliest.time(), false);
            if ("cancel_pending".equals(booking.get("state")) && ends.isAfter(now)) {
                db.update("UPDATE door_access_grants g SET allowed=true,state='queued'," + DoorAccessService.RESET
                    + " WHERE reservation_id=? AND NOT allowed AND EXISTS (SELECT 1 FROM users WHERE id=g.user_id AND status='active')"
                    + " AND EXISTS(SELECT 1 FROM gyms s JOIN door_access_members m ON m.org_id=s.org_id WHERE s.id=g.gym_id"
                    + " AND m.user_id=g.user_id AND (m.face_id IS NOT NULL OR m.card_id IS NOT NULL))", id);
            }
        }
        return true;
    }

    private Passage passage(Map<String, Object> booking, Map<String, Object> target, UUID device,
                            OffsetDateTime opens, OffsetDateTime ends, OffsetDateTime to, ZoneId zone) {
        Passage earliest = null;
        try {
            var site = cloud.site((UUID) booking.get("gym_id"), (UUID) target.get("org_id"), device, null);
            if (!site.authTeamNo().equals(target.get("remote_team"))) return null;
            String door = cloud.permissionTarget(site);
            String entrance = door.equals(site.deviceSerial()) ? door + "-1" : door;
            String person = (String) target.get("remote_person");
            String from = opens.atZoneSameInstant(zone).format(HIK_TIME);
            String until = to.atZoneSameInstant(zone).format(HIK_TIME);
            for (int page = 1; page <= 5; page++) {
                var response = cloud.reservationEvents(site, door, person, from, until, page);
                var events = response.path("data");
                if (!events.isArray()) break;
                for (var event : events) {
                    String serial = event.path("deviceSerial").asText();
                    int kind = event.path("accessType").asInt();
                    String reference = event.path("originId").asText();
                    if (!person.equals(event.path("personNo").asText())
                        || !(serial.equals(site.deviceSerial()) || serial.equals(entrance))
                        || event.path("authResult").asInt() != 1 || (kind != 2 && kind != 4)
                        || reference.isBlank() || reference.length() > 128) continue;
                    var time = eventTime(event.path("gmtCreate").asText(), zone);
                    if (time == null || time.isBefore(opens) || !time.isBefore(ends) || time.isAfter(to)) continue;
                    if (earliest != null && !time.isBefore(earliest.time())) continue;
                    var owner = access.first("""
                        SELECT b.id FROM store_reservations b JOIN door_access_grants g ON g.reservation_id=b.id
                        WHERE b.user_id=? AND g.device_id=? AND (b.state<>'cancelled' OR b.entered_at IS NOT NULL)
                          AND b.opens_at<=? AND b.ends_at>?
                        ORDER BY (b.starts_at<=?) DESC,b.starts_at,b.id LIMIT 1
                        """, booking.get("user_id"), device, time, time, time);
                    if (owner != null && booking.get("id").equals(owner.get("id"))) earliest = new Passage(time, reference);
                }
                if (events.size() < 20 || page * 20 >= response.path("count").asInt(Integer.MAX_VALUE)) break;
            }
        } catch (DoorAccessCloud.Failure | IllegalStateException e) {
            // A failure on one entrance does not discard verified passages on the others.
        }
        return earliest;
    }

    @Scheduled(fixedDelayString = "${FITBEST_RESERVATION_MONITOR_MS:15000}",
               initialDelayString = "${FITBEST_RESERVATION_MONITOR_MS:15000}")
    void monitor() {
        transactions.executeWithoutResult(tx -> billing.expireUnverified());
        transactions.executeWithoutResult(tx -> {
            var row = access.first("""
                SELECT b.id,b.user_id,s.name,b.starts_at,b.timezone,n.available_method
                FROM store_reservations b JOIN gyms s ON s.id=b.gym_id
                """ + StoreReservations.BOOKING_GRANTS + """
                CROSS JOIN LATERAL (
                    SELECT CASE
                        WHEN g.face_state='active' AND g.card_state IN ('queued','syncing','failed')
                           AND (g.card_state='failed' OR g.state='failed' OR b.opens_at<=now()) THEN '刷脸'
                        WHEN g.card_state='active' AND g.face_state IN ('queued','syncing','failed')
                           AND (g.face_state='failed' OR g.state='failed' OR b.opens_at<=now()) THEN '刷卡'
                    END AS available_method
                ) n
                WHERE b.state='confirmed' AND b.entered_at IS NULL AND b.ends_at>now()
                  AND (
                    (b.partial_notice_at IS NULL AND n.available_method IS NOT NULL)
                    OR (b.notified_at IS NULL AND g.face_state IS DISTINCT FROM 'active'
                        AND g.card_state IS DISTINCT FROM 'active'
                        AND (g.state IN ('failed','revoking','revoked') OR b.opens_at<=now()))
                  )
                ORDER BY b.opens_at LIMIT 1 FOR UPDATE OF b SKIP LOCKED
                """);
            if (row == null) return;
            UUID id = (UUID) row.get("id");
            String method = (String) row.get("available_method");
            String start = StoreReservations.time(row, "starts_at")
                .atZoneSameInstant(ZoneId.of((String) row.get("timezone")))
                .format(DateTimeFormatter.ofPattern("M月d日 HH:mm"));
            String booking = row.get("name") + " " + start + " 的预约";
            StoreReservations.notifyUser(db, (UUID) row.get("user_id"), id,
                method == null ? "预约门禁暂未就绪" : "预约部分门禁凭证下发失败",
                method == null ? booking + "仍有效，请联系门店工作人员协助入场。"
                    : booking + "仍有效，可使用" + method + "入场。");
            db.update(method == null ? "UPDATE store_reservations SET notified_at=now() WHERE id=?"
                : "UPDATE store_reservations SET partial_notice_at=now() WHERE id=?", id);
        });
        if (!cloud.enabled()) return;
        transactions.executeWithoutResult(tx -> {
            var row = access.first("""
                SELECT * FROM store_reservations WHERE state IN ('confirmed','cancel_pending')
                  AND entered_at IS NULL AND opens_at<=now() AND ends_at>now()-interval '1 day'
                  AND cancel_check_after<=now()
                ORDER BY (state='cancel_pending') DESC,cancel_check_after LIMIT 1 FOR UPDATE SKIP LOCKED
                """);
            if (row != null && !markEntered(row)) {
                db.update("UPDATE store_reservations SET cancel_check_after=now()+interval '1 minute' WHERE id=?", row.get("id"));
            }
        });
    }

    private static OffsetDateTime eventTime(String text, ZoneId zone) {
        try {
            return OffsetDateTime.parse(text);
        } catch (DateTimeParseException ignored) {
            try {
                var local = LocalDateTime.parse(text, HIK_TIME);
                var offsets = zone.getRules().getValidOffsets(local);
                return offsets.size() == 1 ? local.atOffset(offsets.get(0)) : null;
            } catch (DateTimeParseException e) {
                return null;
            }
        }
    }
}
