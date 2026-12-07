package com.ifitbest.server.module.dooraccess;

import static com.ifitbest.server.common.error.BizException.badRequest;
import static com.ifitbest.server.common.error.BizException.conflict;
import static com.ifitbest.server.common.error.BizException.forbidden;
import static com.ifitbest.server.common.error.BizException.notFound;

import java.time.LocalDate;
import java.math.BigDecimal;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class StoreReservations {
    record Period(LocalTime start, LocalTime end, int capacity) {}
    record WeekPeriod(int day, LocalTime start, LocalTime end, int capacity) {
        Period period() { return new Period(start, end, capacity); }
    }
    record DateException(LocalDate date, List<Period> periods) {}
    record Rule(boolean enabled, UUID deviceId, int daysAhead, Integer cutoffMinutes, int earlyMinutes,
                List<WeekPeriod> weekly, List<DateException> exceptions) {}
    record Gym(UUID id, UUID orgId, String name, String address, String timezone, String status) {}

    private static final String BOOKING_FIELDS = """
        b.id,b.gym_id,b.starts_at,b.ends_at,b.opens_at,b.timezone,b.cutoff_minutes,b.entered_at,
        CASE WHEN b.state='confirmed' AND b.ends_at<=now() THEN 'finished' ELSE b.state END AS state,
        b.cancel_reason,s.name AS gym_name,d.name AS entrance_name,g.state AS door_state,
        EXISTS (SELECT 1 FROM door_member_profiles p WHERE p.org_id=s.org_id AND p.user_id=b.user_id AND NOT p.enabled)
            AS member_disabled,
        g.face_state,g.card_state,g.failure,b.notified_at,h.benefit_id,h.amount AS booked_amount,
        h.state AS billing_state,mc.name AS membership_name,mb.kind AS benefit_kind,lr.state AS review_state,
        lr.occurred_at AS evidence_time
        """;
    private static final String BOOKING_FROM = """
        FROM store_reservations b JOIN gyms s ON s.id=b.gym_id JOIN door_access_devices d ON d.id=b.device_id
        JOIN door_access_grants g ON g.reservation_id=b.id
        LEFT JOIN membership_reservations h ON h.booking_id=b.id
        LEFT JOIN membership_cards mc ON mc.id=h.card_id
        LEFT JOIN membership_benefits mb ON mb.id=h.benefit_id
        LEFT JOIN membership_late_reviews lr ON lr.booking_id=b.id
        """;
    private static final String BOOKING = "SELECT " + BOOKING_FIELDS + BOOKING_FROM;
    private static final String ADMIN_BOOKING = """
        SELECT u.nickname,(SELECT left(i.identifier,3)||'****'||right(i.identifier,4)
                            FROM user_identities i WHERE i.user_id=u.id AND i.type='phone'
                              AND i.verified_at IS NOT NULL LIMIT 1) AS phone_hint,
        """ + BOOKING_FIELDS + BOOKING_FROM + " JOIN users u ON u.id=b.user_id";

    private final JdbcTemplate db;
    private final ObjectMapper json;

    private final DoorAccessService access;
    private final DoorAccessCloud cloud;
    private final StoreReservationEvents events;
    private final ReservationBilling billing;
    private final DoorMemberProfiles profiles;

    StoreReservations(JdbcTemplate db, ObjectMapper json, DoorAccessService access, DoorAccessCloud cloud, StoreReservationEvents events,
                      ReservationBilling billing, DoorMemberProfiles profiles) {
        this.billing = billing;
        this.profiles = profiles;
        this.access = access;
        this.cloud = cloud;
        this.events = events;
        this.db = db;
        this.json = json;
    }

    Rule rule(AdminPayload actor, UUID gym) {
        scopedGym(actor, gym, false, false);
        return rule(gym);
    }

    private Rule rule(UUID gym) {
        return db.query("SELECT * FROM store_reservation_rules WHERE gym_id=?", (rs, row) -> new Rule(
            rs.getBoolean("enabled"), rs.getObject("device_id", UUID.class), rs.getInt("days_ahead"),
            rs.getObject("cutoff_minutes", Integer.class), rs.getInt("early_minutes"),
            decode(rs.getString("weekly"), new TypeReference<List<WeekPeriod>>() {}),
            decode(rs.getString("exceptions"), new TypeReference<List<DateException>>() {})), gym)
            .stream().findFirst().orElseGet(() -> new Rule(false, null, 7, null, 0, List.of(), List.of()));
    }

    @Transactional
    public Rule saveRule(AdminPayload actor, UUID id, Rule rule) {
        return saveRule(actor, id, rule, null);
    }

    @Transactional
    public Rule saveRule(AdminPayload actor, UUID id, Rule rule, String section) {
        var gym = scopedGym(actor, id, true, true);
        Rule current = rule(id);
        if (section != null) {
            rule = switch (section) {
                case "rules" -> new Rule(rule.enabled(), rule.deviceId(), rule.daysAhead(),
                    rule.cutoffMinutes(), rule.earlyMinutes(), current.weekly(), current.exceptions());
                case "schedule" -> new Rule(current.enabled(), current.deviceId(), current.daysAhead(),
                    current.cutoffMinutes(), current.earlyMinutes(), rule.weekly(), current.exceptions());
                case "exceptions" -> new Rule(current.enabled(), current.deviceId(), current.daysAhead(),
                    current.cutoffMinutes(), current.earlyMinutes(), current.weekly(), rule.exceptions());
                default -> throw conflict("预约配置类型无效");
            };
        }
        validate(rule);
        if (rule.deviceId() != null) {
            var devices = db.queryForList("""
                SELECT c.min_lead_minutes,c.early_entry_verified FROM door_access_devices d
                JOIN door_access_teams t ON t.org_id=d.org_id AND t.auth_team_no=d.auth_team_no AND t.enabled
                LEFT JOIN store_reservation_device_checks c ON c.device_id=d.id AND c.gym_id=d.gym_id AND c.team=t.auth_team_no
                  AND c.timezone=? AND c.app_revision=?
                WHERE d.id=? AND d.gym_id=? AND d.org_id=? AND d.enabled AND d.managed
                """, gym.timezone(), cloud.reservationApplicationRevision(), rule.deviceId(), id, gym.orgId());
            if (devices.isEmpty()) throw conflict("请选择本门店已绑定且启用的门禁设备");
            var check = devices.get(0);
            if (rule.enabled() && (check.get("min_lead_minutes") == null
                || rule.cutoffMinutes() - rule.earlyMinutes() < (Integer) check.get("min_lead_minutes"))) {
                throw conflict("入口未通过时间窗验收，或预约截止早于设备所需准备时间");
            }
            if (rule.enabled() && rule.earlyMinutes() > 0 && !Boolean.TRUE.equals(check.get("early_entry_verified"))) {
                throw conflict("入口尚未通过提前入场验收");
            }
        }
        if (rule.enabled() && (!"active".equals(gym.status()) || !cloud.enabled())) {
            throw conflict("请先启用门店和门禁应用");
        }
        if (!Objects.equals(rule.deviceId(), current.deviceId()) && Boolean.TRUE.equals(
            db.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM store_reservations WHERE gym_id=? AND state<>'cancelled' AND ends_at>now())
                """, Boolean.class, id))) {
            throw conflict("请先处理使用原入口的已确认预约");
        }
        db.update("""
            INSERT INTO store_reservation_rules(gym_id,device_id,enabled,days_ahead,cutoff_minutes,early_minutes,weekly,exceptions)
            VALUES(?,?,?,?,?,?,?::jsonb,?::jsonb)
            ON CONFLICT(gym_id) DO UPDATE SET device_id=excluded.device_id,enabled=excluded.enabled,
                  days_ahead=excluded.days_ahead,cutoff_minutes=excluded.cutoff_minutes,early_minutes=excluded.early_minutes,
                  weekly=excluded.weekly,exceptions=excluded.exceptions
            """, id, rule.deviceId(), rule.enabled(), rule.daysAhead(), rule.cutoffMinutes(), rule.earlyMinutes(),
            encode(rule.weekly()), encode(rule.exceptions()));
        access.record(actor, gym.orgId(), id, "reservation.rules.save", id,
            Map.of("enabled", rule.enabled(), "daysAhead", rule.daysAhead(), "earlyMinutes", rule.earlyMinutes(),
                "cutoffMinutes", Objects.toString(rule.cutoffMinutes(), ""), "deviceId", Objects.toString(rule.deviceId(), "")));
        return rule(id);
    }


    record Selection(UUID gymId, OffsetDateTime startsAt, OffsetDateTime endsAt, UUID benefitId, BigDecimal quotedAmount) {}
    record Slot(OffsetDateTime startsAt, OffsetDateTime endsAt, OffsetDateTime opensAt,
                OffsetDateTime cutoffAt, int remaining, boolean bookable, List<ReservationBilling.Option> cards, String cardIssue) {}
    record SlotRange(OffsetDateTime start, OffsetDateTime end, int capacity) {}
    record Availability(String eligibility, List<Slot> slots) {}

    List<Map<String, Object>> openGyms() {
        UUID revision = cloud.reservationApplicationRevision();
        if (revision == null) return List.of();
        return db.queryForList("""
            SELECT s.id, s.name, s.address, s.timezone, o.name AS org_name FROM gyms s JOIN orgs o ON o.id=s.org_id
            JOIN store_reservation_rules r ON r.gym_id=s.id
            JOIN door_access_devices d ON d.id=r.device_id AND d.gym_id=s.id AND d.org_id=s.org_id AND d.enabled AND d.managed
            JOIN door_access_teams t ON t.org_id=d.org_id AND t.auth_team_no=d.auth_team_no AND t.enabled
            JOIN store_reservation_device_checks c ON c.device_id=d.id AND c.gym_id=d.gym_id AND c.team=t.auth_team_no
              AND c.timezone=s.timezone AND c.app_revision=?
            WHERE s.status='active' AND r.enabled AND c.min_lead_minutes<=r.cutoff_minutes-r.early_minutes
              AND (r.early_minutes=0 OR c.early_entry_verified) ORDER BY s.name,s.id
            """, revision);
    }

    UUID openOrganization(UUID gymId) {
        var gym = gym(gymId, false);
        requireAvailable(gym, rule(gymId));
        return gym.orgId();
    }

    Availability availability(UUID user, UUID gymId) {
        var gym = gym(gymId, false);
        var rule = rule(gymId);
        requireAvailable(gym, rule, true);
        var now = OffsetDateTime.now(ZoneOffset.UTC);
        var slots = ranges(gym, rule, now);
        var occupied = db.query("""
            SELECT starts_at,ends_at,count(*) FROM store_reservations
            WHERE gym_id=? AND state<>'cancelled' AND ends_at>?
            GROUP BY starts_at,ends_at
            """, (rs, row) -> new SlotRange(rs.getObject(1, OffsetDateTime.class),
                rs.getObject(2, OffsetDateTime.class), rs.getInt(3)), gymId, now);
        boolean disabled = profiles.isDisabled(gym.orgId(), user);
        String eligibility = disabled ? "member_disabled" : eligibility(user, gym.orgId());
        List<ReservationBilling.Option> options = disabled ? List.of() : billing.options(user, gymId, null);
        String unavailable = disabled ? DoorMemberProfiles.DISABLED_MESSAGE
            : options.isEmpty() ? billing.missingEntitlement(user,gymId) : null;
        return new Availability(eligibility, slots.stream().filter(slot -> slot.start().isAfter(now)).map(slot -> {
            int remaining = remaining(slot, occupied);
            var deadline = slot.start().minusMinutes(rule.cutoffMinutes());
            var cards = ReservationBilling.covering(options, slot.start(), slot.end(), gym.timezone());
            return new Slot(slot.start(), slot.end(), slot.start().minusMinutes(rule.earlyMinutes()), deadline,
                remaining, remaining > 0 && now.isBefore(deadline) && "ready".equals(eligibility) && !cards.isEmpty(), cards,
                cards.isEmpty() ? (unavailable != null ? unavailable : ReservationBilling.shortfall(options,slot.start(),slot.end(),gym.timezone())) : null);
        }).toList());
    }

    List<Map<String, Object>> mine(UUID user) {
        return db.queryForList(BOOKING + " WHERE b.user_id=? ORDER BY b.starts_at DESC LIMIT 100", user);
    }

    Map<String,Object> mine(UUID user, UUID booking) {
        var row = access.first(BOOKING + " WHERE b.id=? AND b.user_id=?",booking,user);
        if (row==null) throw notFound("预约不存在");
        return row;
    }

    record CardSelection(UUID benefitId, BigDecimal quotedAmount) {}

    private Map<String,Object> changeableBooking(UUID user, UUID id) {
        var row = access.first("""
            SELECT b.*,h.benefit_id,h.amount,h.state AS billing_state FROM store_reservations b
            LEFT JOIN membership_reservations h ON h.booking_id=b.id WHERE b.id=? AND b.user_id=? FOR UPDATE OF b
            """,id,user);
        if (row==null) throw notFound("预约不存在");
        requireEnabledMember(user, (UUID) row.get("gym_id"));
        if (!"confirmed".equals(row.get("state")) || !"held".equals(row.get("billing_state"))
            || !time(row,"opens_at").isAfter(OffsetDateTime.now())) throw conflict("仅可在入场窗口开启前更换已预占的会员卡");
        return row;
    }

    @Transactional
    public List<ReservationBilling.Option> replacementCards(UUID user, UUID id) {
        lockUser(user);
        var row = changeableBooking(user,id);
        return ReservationBilling.covering(billing.options(user,(UUID)row.get("gym_id"),null), time(row,"starts_at"),
            time(row,"ends_at"), (String)row.get("timezone")).stream()
            .filter(option -> !option.benefitId().equals(row.get("benefit_id"))).toList();
    }

    @Transactional
    public Map<String,Object> changeCard(UUID user, UUID id, CardSelection selection) {
        lockUser(user);
        var row = changeableBooking(user,id);
        if (row.get("benefit_id").equals(selection.benefitId())) {
            if (selection.quotedAmount()==null || selection.quotedAmount().compareTo((BigDecimal)row.get("amount"))!=0)
                throw conflict("入场报价已更新，请重新确认");
            return booking(id);
        }
        billing.release(id,false);
        db.update("DELETE FROM membership_reservations WHERE booking_id=? AND state='released'",id);
        billing.hold(id,user,(UUID)row.get("gym_id"),time(row,"starts_at"),time(row,"ends_at"),(String)row.get("timezone"),
            selection.benefitId(),selection.quotedAmount());
        return booking(id);
    }

    @Transactional
    public Map<String, Object> create(UUID user, Selection selection) {
        if (selection.gymId() == null || selection.startsAt() == null || selection.endsAt() == null) throw badRequest("请选择门店及预约时段");
        db.queryForObject("SELECT pg_advisory_xact_lock_shared(1161943131)", (rs, row) -> Boolean.TRUE);
        lockUser(user);
        var gym = gym(selection.gymId(), true);
        profiles.requireEnabledForUser(gym.orgId(), user);
        var start = selection.startsAt().withOffsetSameInstant(ZoneOffset.UTC);
        var existing = access.first("""
            SELECT b.id,b.ends_at,h.benefit_id,h.amount FROM store_reservations b
            LEFT JOIN membership_reservations h ON h.booking_id=b.id
            WHERE b.user_id=? AND b.gym_id=? AND b.starts_at=? AND b.state<>'cancelled'
            """, user, gym.id(), start);
        if (existing != null) {
            if (!selection.endsAt().isEqual(time(existing, "ends_at"))) throw conflict("该时段与已有预约时间不同");
            if (existing.get("benefit_id")!=null && (!existing.get("benefit_id").equals(selection.benefitId())
                || selection.quotedAmount()==null || selection.quotedAmount().compareTo((BigDecimal)existing.get("amount"))!=0)) {
                throw conflict("该时段已有使用其他权益或报价的预约，请在预约记录中核对或换卡");
            }
            return booking((UUID) existing.get("id"));
        }
        var rule = rule(gym.id());
        requireAvailable(gym, rule, true);
        var now = OffsetDateTime.now(ZoneOffset.UTC);
        var slot = ranges(gym, rule, now).stream().filter(s -> s.start().equals(start) && s.end().isEqual(selection.endsAt())).findFirst()
            .orElseThrow(() -> conflict("此预约时段当前不可用"));
        if (!now.isBefore(start.minusMinutes(rule.cutoffMinutes()))) throw conflict("该时段已过预约截止时间");
        var credentials = access.reservationCredentials(gym.orgId(), user);
        if (access.phone(user) == null || !credentials.present()) throw conflict("请先录入可用的人脸或请门店关联门禁卡");

        if (Boolean.TRUE.equals(db.queryForObject("""
            SELECT EXISTS(SELECT 1 FROM store_reservations
                WHERE user_id=? AND state<>'cancelled' AND starts_at<? AND ends_at>?)
            """, Boolean.class, user, slot.end(), slot.start()))) throw conflict("与已有门店预约时段重叠");
        var occupied = db.query("""
            SELECT starts_at,ends_at,count(*) FROM store_reservations
            WHERE gym_id=? AND state<>'cancelled' AND starts_at<? AND ends_at>?
            GROUP BY starts_at,ends_at
            """, (rs, row) -> new SlotRange(rs.getObject(1, OffsetDateTime.class),
                rs.getObject(2, OffsetDateTime.class), rs.getInt(3)), gym.id(), slot.end(), slot.start());
        if (remaining(slot, occupied) == 0) throw conflict("该时段已满或排班已更新");
        UUID id = UUID.randomUUID();
        db.update("""
            INSERT INTO store_reservations(id,user_id,gym_id,device_id,starts_at,ends_at,opens_at,timezone,cutoff_minutes)
            VALUES(?,?,?,?,?,?,?,?,?)
            """, id, user, gym.id(), rule.deviceId(), start, slot.end(), start.minusMinutes(rule.earlyMinutes()),
            gym.timezone(), rule.cutoffMinutes());
        access.attachReservationCredentials(gym.orgId(), user, credentials);
        billing.hold(id,user,gym.id(),slot.start(),slot.end(),gym.timezone(),selection.benefitId(),selection.quotedAmount());
        db.update("""
            INSERT INTO door_access_grants(id,user_id,gym_id,device_id,reservation_id,allowed,expires_at,face_state,card_state)
            VALUES (?,?,?,?,?,true,?,?,?)
            """, id, user, gym.id(), rule.deviceId(), id, slot.end(),
            credentials.face() == null ? null : "queued", credentials.card() == null ? null : "queued");
        return booking(id);
    }

    @Transactional
    public Map<String, Object> cancel(UUID user, UUID id) {
        lockUser(user);
        var row = access.first("SELECT * FROM store_reservations WHERE id=? AND user_id=? FOR UPDATE", id, user);
        if (row == null) throw notFound("预约不存在");
        requireEnabledMember(user, (UUID) row.get("gym_id"));
        if ("cancelled".equals(row.get("state"))) return booking(id);
        if (row.get("entered_at") != null) throw conflict("已经入场不能取消");
        var now = OffsetDateTime.now(ZoneOffset.UTC);
        if (!now.isBefore(time(row, "opens_at")) && events.markEntered(row)) return booking(id);
        if ("cancel_pending".equals(row.get("state"))) return booking(id);
        if (!now.isBefore(time(row, "starts_at"))) throw conflict("预约时段已开始");
        if (!now.isBefore(time(row, "opens_at"))) {
            db.update("UPDATE store_reservations SET state='cancel_pending',cancellation_requested_at=now() WHERE id=?", id);
        } else {
            db.update("UPDATE store_reservations SET state='cancelled',cancelled_at=now(),cancel_reason='用户取消' WHERE id=?", id);
            billing.release(id, false);
        }
        revoke(id);
        return booking(id);
    }

    private void revoke(UUID id) {
        db.update("UPDATE door_access_grants g SET allowed=false,state='revoking'," + DoorAccessService.RESET
            + " WHERE reservation_id=? AND (allowed OR state NOT IN ('revoking','revoked'))", id);
    }

    Map<String, Object> booking(UUID id) {
        return access.first(BOOKING + " WHERE b.id=?", id);
    }

    void requireEnabledMember(UUID user, UUID gymId) {
        profiles.requireEnabledForUser(gym(gymId, false).orgId(), user);
    }

    void lockUser(UUID user) {
        if (access.first("SELECT id FROM users WHERE id=? AND status='active' FOR UPDATE", user) == null) {
            throw forbidden("账号已停用");
        }
    }

    private String eligibility(UUID user, UUID org) {
        if (access.phone(user) == null) return "phone_required";
        if (access.reservationCredentials(org, user).present()) return "ready";
        if (access.first("""
            SELECT id FROM door_access_requests WHERE org_id=? AND user_id=? AND state='pending' LIMIT 1
            """, org, user) != null) return "pending";
        return "credential_required";
    }

    private void requireAvailable(Gym gym, Rule rule) {
        requireAvailable(gym, rule, false);
    }

    private void requireAvailable(Gym gym, Rule rule, boolean lock) {
        if (!"active".equals(gym.status()) || !rule.enabled()) throw conflict("该门店暂未开放预约");
        var revision = cloud.reservationApplicationRevision();
        if (revision == null || access.first("""
            SELECT d.id FROM door_access_devices d JOIN door_access_teams t
              ON t.org_id=d.org_id AND t.auth_team_no=d.auth_team_no AND t.enabled
            JOIN store_reservation_device_checks c ON c.device_id=d.id AND c.gym_id=d.gym_id AND c.team=t.auth_team_no
              AND c.timezone=? AND c.app_revision=?
            WHERE d.id=? AND d.gym_id=? AND d.org_id=? AND d.enabled AND d.managed
              AND c.min_lead_minutes<=? AND (?=0 OR c.early_entry_verified)
            """ + (lock ? " FOR SHARE OF d,t" : ""), gym.timezone(), revision, rule.deviceId(), gym.id(), gym.orgId(), rule.cutoffMinutes() - rule.earlyMinutes(), rule.earlyMinutes()) == null) {
            throw conflict("该门店预约入口暂不可用");
        }
    }

    private static List<SlotRange> ranges(Gym gym, Rule rule, OffsetDateTime now) {
        var zone = ZoneId.of(gym.timezone());
        var today = now.atZoneSameInstant(zone).toLocalDate();
        var all = new ArrayList<SlotRange>();
        var closures = rule.exceptions().stream().filter(e -> e.periods().isEmpty()).map(DateException::date).toList();
        for (int i = -1; i <= rule.daysAhead(); i++) {
            var date = today.plusDays(i);
            var periods = rule.exceptions().stream().filter(e -> e.date().equals(date)).findFirst()
                .map(DateException::periods).orElseGet(() -> rule.weekly().stream()
                    .filter(p -> p.day() == date.getDayOfWeek().getValue()).map(WeekPeriod::period).toList());
            for (var period : periods) {
                var start = date.atTime(period.start());
                var end = (period.end().isBefore(period.start()) ? date.plusDays(1) : date).atTime(period.end());
                if (end.toLocalDate().isAfter(date) && !end.toLocalTime().equals(LocalTime.MIDNIGHT)
                    && closures.contains(end.toLocalDate())) continue;
                var starts = zone.getRules().getValidOffsets(start);
                var ends = zone.getRules().getValidOffsets(end);
                if (starts.size() != 1 || ends.size() != 1 || !starts.get(0).equals(ends.get(0))) continue;
                var a = start.atOffset(starts.get(0)).withOffsetSameInstant(ZoneOffset.UTC);
                var b = end.atOffset(ends.get(0)).withOffsetSameInstant(ZoneOffset.UTC);
                var opens = a.minusMinutes(rule.earlyMinutes()).atZoneSameInstant(zone);
                if (!opens.getOffset().equals(starts.get(0))
                    || zone.getRules().getValidOffsets(opens.toLocalDateTime()).size() != 1) continue;
                if (opens.toLocalDate().isBefore(date) && closures.contains(opens.toLocalDate())) continue;
                all.add(new SlotRange(a, b, period.capacity()));
            }
        }
        all.sort(Comparator.comparing(SlotRange::start));
        return all.stream().filter(slot -> {
            var date = slot.start().atZoneSameInstant(zone).toLocalDate();
            return !date.isBefore(today) && date.isBefore(today.plusDays(rule.daysAhead()))
                && all.stream().noneMatch(other -> other != slot && overlaps(slot, other));
        }).toList();
    }

    private static boolean overlaps(SlotRange a, SlotRange b) {
        return a.start().isBefore(b.end()) && a.end().isAfter(b.start());
    }

    private static int remaining(SlotRange slot, List<SlotRange> occupied) {
        int places = slot.capacity();
        for (var taken : occupied) {
            if (slot.start().isEqual(taken.start()) && slot.end().isEqual(taken.end())) places -= taken.capacity();
            else if (overlaps(slot, taken)) return 0;
        }
        return Math.max(0, places);
    }

    static OffsetDateTime time(Map<String, Object> row, String field) {
        Object value = row.get(field);
        if (value instanceof OffsetDateTime t) return t;
        return ((java.sql.Timestamp) value).toInstant().atOffset(ZoneOffset.UTC);
    }


    record DeviceCheck(UUID deviceId, int minLeadMinutes, boolean earlyEntryVerified, String evidence) {}
    record Closure(LocalDate date, String reason) {}
    record Cancellation(String reason, boolean verifiedNoEntry) {}

    List<Map<String, Object>> devices(AdminPayload actor, UUID gymId) {
        scopedGym(actor, gymId, false, false);
        return db.queryForList("""
            SELECT d.id,d.name,c.min_lead_minutes,c.early_entry_verified,c.verified_at
            FROM door_access_devices d JOIN door_access_teams t
              ON t.org_id=d.org_id AND t.auth_team_no=d.auth_team_no AND t.enabled
            JOIN gyms s ON s.id=d.gym_id
            LEFT JOIN store_reservation_device_checks c ON c.device_id=d.id AND c.gym_id=d.gym_id AND c.team=t.auth_team_no
              AND c.timezone=s.timezone AND c.app_revision=?
            WHERE d.gym_id=? AND d.enabled AND d.managed ORDER BY d.name,d.id
            """, cloud.reservationApplicationRevision(), gymId);
    }

    @Transactional
    public void verifyDevice(AdminPayload actor, UUID gymId, DeviceCheck check) {
        if (!"super".equals(actor.role())) throw forbidden("平台管理员负责登记设备验收");
        var gym = scopedGym(actor, gymId, true, true);
        if (check.deviceId() == null || check.minLeadMinutes() < 1 || check.minLeadMinutes() > 1440) {
            throw badRequest("请选择设备并填写验收测得的最短准备时间");
        }
        String evidence = requiredReason(check.evidence());
        UUID revision = cloud.reservationApplicationRevision();
        if (revision == null) throw conflict("当前海康应用未启用内部时间计划能力");
        DoorAccessCloud.Site site;
        try {
            site = cloud.site(gymId, gym.orgId(), check.deviceId(), null);
        } catch (IllegalStateException e) {
            throw conflict("请选择本门店已绑定且启用的门禁设备");
        }
        db.update("""
            INSERT INTO store_reservation_device_checks(device_id,evidence,min_lead_minutes,early_entry_verified,team,timezone,app_revision,gym_id)
            VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(device_id) DO UPDATE SET evidence=excluded.evidence,
             min_lead_minutes=excluded.min_lead_minutes,early_entry_verified=excluded.early_entry_verified,
             team=excluded.team,timezone=excluded.timezone,app_revision=excluded.app_revision,gym_id=excluded.gym_id,verified_at=now()
            """, check.deviceId(), evidence, check.minLeadMinutes(), check.earlyEntryVerified(),
            site.authTeamNo(), gym.timezone(), revision, gymId);
        access.record(actor, gym.orgId(), gymId, "reservation.device.verify", check.deviceId(),
            Map.of("evidence", evidence, "leadMinutes", check.minLeadMinutes(), "earlyEntryVerified", check.earlyEntryVerified()));
    }

    List<Map<String, Object>> list(AdminPayload actor, UUID gymId, LocalDate date, String state, String door, int offset) {
        scopedGym(actor, gymId, false, false);
        return db.queryForList(ADMIN_BOOKING + """
             WHERE b.gym_id=? AND (?::date IS NULL OR (b.starts_at AT TIME ZONE b.timezone)::date=?)
               AND (?::text IS NULL OR ?=CASE WHEN b.state='confirmed' AND b.ends_at<=now() THEN 'finished' ELSE b.state END)
               AND (?::text IS NULL OR ?=g.state)
             ORDER BY b.starts_at DESC,b.id LIMIT 100 OFFSET ?
            """, gymId, date, date, state, state, door, door, Math.max(0, offset));
    }

    List<Map<String, Object>> impact(AdminPayload actor, UUID gymId, LocalDate date) {
        if (date == null) throw badRequest("请选择闭店日期");
        scopedGym(actor, gymId, true, false);
        return impacted(gymId, date);
    }

    private List<Map<String, Object>> impacted(UUID gymId, LocalDate date) {
        return db.queryForList(ADMIN_BOOKING + """
             WHERE b.gym_id=? AND b.state<>'cancelled' AND b.ends_at>now()
               AND b.opens_at < ((?::date+1)::timestamp AT TIME ZONE b.timezone)
               AND b.ends_at > (?::date::timestamp AT TIME ZONE b.timezone)
             ORDER BY b.starts_at,b.id
            """, gymId, date, date);
    }

    @Transactional
    public Map<String, Integer> close(AdminPayload actor, UUID gymId, Closure input) {
        if (input.date() == null) throw badRequest("请选择闭店日期");
        String reason = requiredReason(input.reason());
        var gym = scopedGym(actor, gymId, true, true);
        var current = rule(gymId);
        var exceptions = new ArrayList<>(current.exceptions().stream().filter(e -> !input.date().equals(e.date())).toList());
        exceptions.add(new DateException(input.date(), List.of()));
        db.update("""
            INSERT INTO store_reservation_rules(gym_id,exceptions) VALUES(?,?::jsonb)
            ON CONFLICT(gym_id) DO UPDATE SET exceptions=excluded.exceptions
            """, gymId, encode(exceptions));
        int count = 0, pending = 0;
        for (var booking : impacted(gymId, input.date())) {
            UUID id = (UUID) booking.get("id");
            var row = access.first("SELECT * FROM store_reservations WHERE id=? FOR UPDATE", id);
            if (row.get("entered_at")!=null) continue;
            if (time(row,"opens_at").isAfter(OffsetDateTime.now())) {
                if (finishCancellation(row,reason)) count++;
            } else if (!events.markEntered(row)) {
                requestVerification(row,reason);
                pending++;
            }
        }
        access.record(actor, gym.orgId(), gymId, "reservation.gym.close", gymId,
            Map.of("date", input.date().toString(), "reason", reason, "count", count, "pending",pending));
        return Map.of("cancelled", count, "pending",pending);
    }

    @Transactional
    public Map<String, Object> cancelByAdmin(AdminPayload actor, UUID id, Cancellation input) {
        String reason = requiredReason(input.reason());
        var row = adminBooking(actor, id);
        var gym = scopedGym(actor, (UUID) row.get("gym_id"), false, false);
        if (row.get("entered_at")!=null || "cancelled".equals(row.get("state"))) return booking(id);
        if ("cancel_pending".equals(row.get("state"))) {
            if (events.markEntered(row)) return booking(id);
            if (!input.verifiedNoEntry() || access.first("""
                SELECT id FROM door_access_grants WHERE reservation_id=? AND state='revoked' AND NOT effective_allowed
                """, id) == null) {
                throw conflict("需核实未入场并等待设备确认撤权");
            }
        } else if (!time(row, "ends_at").isAfter(OffsetDateTime.now(ZoneOffset.UTC))) {
            throw conflict("预约时段已结束");
        } else if (!time(row,"opens_at").isAfter(OffsetDateTime.now())) {
            if (!events.markEntered(row)) {
                requestVerification(row,reason);
                access.record(actor,gym.orgId(),gym.id(),"reservation.cancel_pending",id,Map.of("reason",reason));
            }
            return booking(id);
        }
        if (finishCancellation(row, reason)) {
            access.record(actor, gym.orgId(), gym.id(), "reservation.cancel", id, Map.of("reason", reason, "verifiedNoEntry", input.verifiedNoEntry()));
        }
        return booking(id);
    }

    Map<String, Object> adminBooking(AdminPayload actor, UUID id) {
        var row = access.first("SELECT * FROM store_reservations WHERE id=? FOR UPDATE", id);
        if (row == null) throw notFound("预约不存在");
        scopedGym(actor, (UUID) row.get("gym_id"), false, false);
        return row;
    }

    private void requestVerification(Map<String,Object> row, String reason) {
        UUID id = (UUID)row.get("id");
        if (db.update("""
            UPDATE store_reservations SET state='cancel_pending',cancellation_requested_at=now(),cancel_reason=?
            WHERE id=? AND state='confirmed' AND entered_at IS NULL
            """,reason,id)==1) {
            revoke(id);
            notifyUser(db,(UUID)row.get("user_id"),id,"预约取消待核实",reason+"。门店正在核对入场，预占权益将在核实后处理。");
        }
    }

    @Transactional
    public Map<String, String> contact(AdminPayload actor, UUID id) {
        var row = adminBooking(actor, id);
        var gym = scopedGym(actor, (UUID) row.get("gym_id"), false, false);
        if (row.get("notified_at") == null && !"cancelled".equals(row.get("state"))) throw forbidden("仅在通知或取消处置时联系预约人");
        String phone = access.phone((UUID) row.get("user_id"));
        if (phone == null) throw notFound("该预约人没有可联系的已验证手机号");
        access.record(actor, gym.orgId(), gym.id(), "reservation.contact", id, Map.of());
        return Map.of("phone", phone);
    }

    @Transactional
    public void retry(AdminPayload actor, UUID id) {
        var row = adminBooking(actor, id);
        var gym = scopedGym(actor, (UUID) row.get("gym_id"), false, false);
        db.update("""
            UPDATE door_access_grants SET next_attempt=now() WHERE reservation_id=?
              AND state IN ('queued','syncing','partial','failed','revoking')
            """, id);
        access.record(actor, gym.orgId(), gym.id(), "reservation.retry", id, Map.of());
    }

    boolean finishCancellation(Map<String, Object> row, String reason) {
        UUID id = (UUID) row.get("id");
        if ("cancelled".equals(row.get("state"))) return false;
        db.update("UPDATE store_reservations SET state='cancelled',cancelled_at=now(),cancel_reason=? WHERE id=?", reason, id);
        billing.release(id, false);
        revoke(id);
        notifyUser(db, (UUID) row.get("user_id"), id, "预约已取消", reason);
        return true;
    }

    static void notifyUser(JdbcTemplate db, UUID user, UUID id, String title, String body) {
        db.update("""
            INSERT INTO notifications(id,user_id,type,title,body,link,created_at)
            VALUES(?,?,'store_reservation',?,?,?,now() AT TIME ZONE 'UTC')
            """, UUID.randomUUID(), user, title, body, "/profile/store-reservations?reservation=" + id);
    }

    @Transactional
    public Map<String,Object> noEntry(AdminPayload actor, UUID id, String reason) {
        reason = requiredReason(reason);
        var row = adminBooking(actor,id);
        if ("cancelled".equals(row.get("state"))) return booking(id);
        if (row.get("entered_at")!=null || time(row,"ends_at").isAfter(OffsetDateTime.now())
            || access.first("SELECT booking_id FROM membership_late_reviews WHERE booking_id=?",id)!=null)
            throw conflict("仅可确认已结束、尚无入场或补扣凭据的预约");
        if (events.markEntered(row)) return booking(id);
        finishCancellation(row,reason);
        db.update("UPDATE membership_reservations SET state='released' WHERE booking_id=? AND state='unverified'",id);
        var gym = gym((UUID)row.get("gym_id"),false);
        access.record(actor,gym.orgId(),gym.id(),"reservation.no_entry",id,Map.of("reason",reason));
        return booking(id);
    }

    private static String requiredReason(String value) {
        if (value == null || value.isBlank() || value.length() > 240) throw badRequest("请填写不超过 240 字的理由或验收记录");
        return value.strip();
    }

    Gym scopedGym(AdminPayload actor, UUID id, boolean write, boolean lock) {
        if (!List.of("super", "org_admin", "gym_admin").contains(actor.role())
            || (write && "gym_admin".equals(actor.role()))) throw forbidden("无权管理预约规则");
        var gym = gym(id, lock);
        if (!"super".equals(actor.role()) && (!gym.orgId().toString().equals(actor.orgId())
            || ("gym_admin".equals(actor.role()) && !id.toString().equals(actor.gymId())))) {
            throw notFound("门店不存在或不在管理范围");
        }
        return gym;
    }

    private Gym gym(UUID id, boolean lock) {
        return db.query("SELECT id,org_id,name,address,timezone,status FROM gyms WHERE id=?" + (lock ? " FOR UPDATE" : ""),
            (rs, row) -> new Gym(id, rs.getObject("org_id", UUID.class), rs.getString("name"),
                rs.getString("address"), rs.getString("timezone"), rs.getString("status")), id).stream().findFirst()
            .orElseThrow(() -> notFound("门店不存在"));
    }

    private static void validate(Rule rule) {
        if (rule.daysAhead() < 1 || rule.daysAhead() > 31 || rule.earlyMinutes() < 0 || rule.earlyMinutes() > 120
            || (rule.cutoffMinutes() != null && (rule.cutoffMinutes() < 0 || rule.cutoffMinutes() > 1440))
            || rule.weekly() == null || rule.weekly().size() > 70 || rule.exceptions() == null || rule.exceptions().size() > 90) {
            throw badRequest("请检查预约范围、提前量和排班");
        }
        if (rule.enabled() && (rule.deviceId() == null || rule.cutoffMinutes() == null
            || (rule.weekly().isEmpty() && rule.exceptions().isEmpty()))) throw badRequest("开放预约前请填写截止、排班和指定入口");
        if (rule.weekly().stream().anyMatch(p -> p == null || p.day() < 1 || p.day() > 7)
            || rule.exceptions().stream().anyMatch(e -> e == null || e.date() == null || e.periods() == null)) {
            throw badRequest("请检查排班的星期和日期");
        }
        if (rule.exceptions().stream().map(DateException::date).distinct().count() != rule.exceptions().size()) {
            throw badRequest("日期例外不可重复");
        }
        for (int day = 1; day <= 7; day++) {
            int weekday = day;
            validatePeriods(rule.weekly().stream().filter(p -> p.day() == weekday).map(WeekPeriod::period).toList());
        }
        rule.exceptions().forEach(e -> validatePeriods(e.periods()));
    }

    private static void validatePeriods(List<Period> periods) {
        if (periods.size() > 20 || periods.stream().anyMatch(p -> p == null || p.start() == null || p.end() == null
            || p.start().equals(p.end()) || p.start().getSecond() != 0 || p.end().getSecond() != 0
            || p.start().getNano() != 0 || p.end().getNano() != 0 || p.capacity() < 1 || p.capacity() > 1000)) {
            throw badRequest("预约时段需填写有效起止和容量");
        }
        var sorted = new ArrayList<>(periods);
        sorted.sort(Comparator.comparing(Period::start));
        for (int i = 1; i < sorted.size(); i++) {
            var previous = sorted.get(i - 1);
            if (previous.end().isBefore(previous.start()) || previous.end().isAfter(sorted.get(i).start())) {
                throw badRequest("预约时段不能重叠");
            }
        }
    }

    private <T> T decode(String value, TypeReference<T> type) {
        try { return json.readValue(value, type); }
        catch (JsonProcessingException e) { throw new IllegalStateException("无法读取预约排班", e); }
    }

    private String encode(Object value) {
        try { return json.writeValueAsString(value); }
        catch (JsonProcessingException e) { throw new IllegalArgumentException("预约排班格式无效", e); }
    }
}
