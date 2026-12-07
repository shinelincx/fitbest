package com.ifitbest.server.module.locker;

import static com.ifitbest.server.common.error.BizException.badRequest;
import static com.ifitbest.server.common.error.BizException.conflict;
import static com.ifitbest.server.common.error.BizException.forbidden;
import static com.ifitbest.server.common.error.BizException.notFound;

import java.io.IOException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.multipart.MultipartFile;

import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;

@Service
class StoreLockers {
    private static final int OPEN_SECONDS = 7;
    private static final String ONLINE = """
        c.last_seen_at >= clock_timestamp() - make_interval(secs => %d)
        """.formatted(LockerObservations.FRESH_SECONDS).strip();

    private static final String GYM_OPEN = """
        g.status='active' AND NOT EXISTS (
          SELECT 1 FROM store_reservation_rules rule CROSS JOIN LATERAL jsonb_array_elements(rule.exceptions) e(item)
          WHERE rule.gym_id=g.id AND e.item->>'date'=to_char(clock_timestamp() AT TIME ZONE g.timezone,'YYYY-MM-DD')
            AND e.item->>'closed' IS NULL AND e.item->'periods'='[]'::jsonb)
        AND NOT EXISTS (
          SELECT 1 FROM store_reservation_rules rule CROSS JOIN LATERAL jsonb_array_elements(rule.closures) c(item)
          WHERE rule.gym_id=g.id
            AND clock_timestamp() AT TIME ZONE g.timezone >= (c.item->>'start')::timestamp
            AND clock_timestamp() AT TIME ZONE g.timezone < (c.item->>'end')::timestamp)
        """.strip();

    private static final String BOXES = """
        SELECT b.id,b.lock_no,c.id cabinet_id,c.name cabinet_name,c.contact,c.enabled,c.verified,c.last_seen_at,c.device_key,
          coalesce(%s,false) online,(%s) gym_active,
          b.vendor_state,b.vendor_occupied,b.unlocked,b.door_closed,b.observed_at,b.lock_observed_at,
          b.dedicated,b.present,b.vendor_box_name,b.vendor_box_id,
          u.id use_id,u.user_id,u.started_at,u.reservation_id,p.nickname,
          coalesce(%s AND b.dedicated AND b.present
             AND b.observed_at>=clock_timestamp()-make_interval(secs => %d)
             AND b.vendor_state=c.free_state AND b.vendor_occupied=false,false) inventory_ready,
          coalesce(b.lock_observed_at>=clock_timestamp()-make_interval(secs => %d)
             AND b.unlocked=false AND b.door_closed=true,false) lock_ready,
          o.kind last_kind,
          CASE WHEN o.state='pending' AND o.expires_at<=clock_timestamp() THEN 'unknown' ELSE o.state END last_result
        FROM locker_compartments b JOIN locker_cabinets c ON c.id=b.cabinet_id
        JOIN gyms g ON g.id=c.gym_id
        LEFT JOIN locker_uses u ON u.compartment_id=b.id AND u.ended_at IS NULL
        LEFT JOIN users p ON p.id=u.user_id
        LEFT JOIN LATERAL (SELECT kind,state,expires_at FROM locker_operations
                           WHERE use_id=u.id ORDER BY started_at DESC,id DESC LIMIT 1) o ON true
        WHERE c.gym_id=?
        """.formatted(ONLINE, GYM_OPEN, ONLINE, LockerObservations.FRESH_SECONDS, LockerObservations.FRESH_SECONDS);

    private static final String OWNED = """
        SELECT u.id,u.gym_id,u.compartment_id,u.reservation_id,u.ended_at,u.end_reason,c.id cabinet_id,
          c.device_key,c.verified,b.lock_no,coalesce(%s,false) online,(%s) gym_active
        FROM locker_uses u JOIN locker_compartments b ON b.id=u.compartment_id
        JOIN locker_cabinets c ON c.id=b.cabinet_id JOIN gyms g ON g.id=u.gym_id WHERE u.id=? AND u.user_id=?
        """.formatted(ONLINE,GYM_OPEN);

    private final JdbcTemplate db;
    private final TransactionTemplate transaction;
    private final LockerGateway gateway;
    private final LockerObservations observations;
    private final LockerDeviceControls controls;

    StoreLockers(JdbcTemplate db, TransactionTemplate transaction, LockerGateway gateway, LockerObservations observations,
                 LockerDeviceControls controls) {
        this.db = db;
        this.transaction = transaction;
        this.gateway = gateway;
        this.observations = observations;
        this.controls = controls;
    }

    record CabinetInput(String name, String deviceKey, String freeState, String contact, List<Integer> locks) {}
    record CabinetMode(boolean verified, boolean enabled) {}
    record Assistance(String note, boolean identityVerified, boolean release) {}
    record CommandResult(UUID useId, UUID requestId, String result) {}
    private record Window(UUID reservation, OffsetDateTime end) {}
    private record Command(UUID id, UUID use, UUID gym, UUID user, UUID reservation, String device, int lock,
                           String kind, String state, OffsetDateTime deadline, boolean dispatch) {}

    List<Map<String, Object>> gyms(UUID user) {
        return db.queryForList("""
            SELECT g.id,g.name,g.timezone, (%s) AND EXISTS (
                SELECT 1 FROM store_reservations r WHERE r.user_id=? AND r.gym_id=g.id
                  AND r.state='confirmed' AND r.opens_at<=clock_timestamp() AND clock_timestamp()<r.ends_at
            ) can_store
            FROM gyms g WHERE EXISTS (SELECT 1 FROM locker_cabinets c WHERE c.gym_id=g.id)
              AND (EXISTS (SELECT 1 FROM store_reservations r WHERE r.user_id=? AND r.gym_id=g.id
                       AND r.state='confirmed' AND r.ends_at>clock_timestamp())
                   OR EXISTS (SELECT 1 FROM locker_uses u WHERE u.user_id=? AND u.gym_id=g.id AND u.ended_at IS NULL))
            ORDER BY g.name,g.id
            """.formatted(GYM_OPEN), user, user, user);
    }

    Map<String, Object> mobile(UUID user, UUID gym) {
        Map<String, Object> place = gyms(user).stream().filter(row -> gym.equals(row.get("id"))).findFirst()
            .orElseThrow(() -> notFound("该门店暂无可查看的储物服务"));
        boolean inside = yes(place.get("can_store"));
        var rows = db.queryForList(BOXES + """
            AND (c.enabled AND b.dedicated OR u.user_id=?) ORDER BY c.name,c.id,b.lock_no
            """, gym, user);
        List<MobileBox> boxes = rows.stream().map(row -> {
            boolean mine = user.equals(row.get("user_id"));
            String device = (String) row.get("device_key");
            boolean connected = remoteOpenConfigured(device) && yes(row.get("verified")) && yes(row.get("online"));
            String state = mine ? "mine" : row.get("use_id") != null ? "occupied"
                : connected && boxReady(row) && yes(row.get("gym_active")) ? "available" : "unavailable";
            return new MobileBox(id(row,"id"), (String) row.get("cabinet_name"), (Integer) row.get("lock_no"), state,
                mine ? id(row,"use_id") : null, connected, yes(row.get("gym_active")), (String) row.get("contact"),
                mine ? (String) row.get("last_kind") : null, mine ? (String) row.get("last_result") : null,
                !gateway.skipsLockTelemetry(device));
        }).toList();
        return Map.of("gym", place, "canStore", inside, "boxes", boxes);
    }

    record MobileBox(UUID id, String cabinet, int lockNo, String state, UUID useId, boolean online,
                     boolean gymActive, String contact, String lastKind, String lastResult, boolean lockTelemetry) {}

    private boolean boxReady(Map<String,Object> row) {
        return yes(row.get("inventory_ready"))
            && (gateway.skipsLockTelemetry((String)row.get("device_key")) || yes(row.get("lock_ready")));
    }

    CommandResult deposit(UUID user, UUID gym, UUID box, UUID requestId) {
        requireRequest(requestId);
        Command command = action(() -> {
            lockGym(gym);
            Command existing = previous(user, requestId, "deposit", box, null);
            if (existing != null) return existing;
            Window window = window(user, gym);
            var row = one(BOXES + " AND b.id=?", "箱格不存在", gym, box);
            if (!remoteOpenConfigured((String)row.get("device_key")) || !yes(row.get("verified")) || !yes(row.get("enabled"))
                    || !yes(row.get("gym_active")) || !boxReady(row) || row.get("use_id") != null) {
                throw conflict("箱格暂不可用，请刷新后选择其他箱格");
            }
            if (Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM locker_uses WHERE gym_id=? AND user_id=? AND ended_at IS NULL)
                """, Boolean.class, gym, user))) throw conflict("每家门店同时只能使用一个箱格");
            UUID use = UUID.randomUUID();
            db.update("INSERT INTO locker_uses(id,gym_id,compartment_id,user_id,reservation_id) VALUES(?,?,?,?,?)",
                use, gym, box, user, window.reservation());
            return prepare(requestId, use, gym, user, window, id(row,"cabinet_id"), (Integer) row.get("lock_no"), "deposit");
        });
        return execute(command);
    }

    CommandResult reopen(UUID user, UUID use, UUID requestId, String kind) {
        requireRequest(requestId);
        Command command = action(() -> {
            var owned = one(OWNED, "储物记录不存在", use, user);
            UUID gym = id(owned,"gym_id");
            lockGym(gym);
            Command existing = previous(user, requestId, kind, null, use);
            if (existing != null) return existing;
            owned = one(OWNED, "储物记录不存在", use, user);
            active(owned);
            idle(use);
            if (!yes(owned.get("gym_active"))) throw conflict("门店当前关闭，取物资格仍保留，请联系门店");
            if (!remoteOpenConfigured((String)owned.get("device_key")) || !yes(owned.get("verified")) || !yes(owned.get("online"))) {
                throw conflict("柜机暂不可远程开柜，请联系门店");
            }
            Window window = "add".equals(kind) ? window(user,gym) : null;
            return prepare(requestId, use, gym, user, window, id(owned,"cabinet_id"), (Integer) owned.get("lock_no"), kind);
        });
        return execute(command);
    }

    private Window window(UUID user, UUID gym) {
        return db.query("""
            SELECT r.id,r.ends_at FROM store_reservations r JOIN gyms g ON g.id=r.gym_id
            WHERE r.user_id=? AND r.gym_id=? AND r.state='confirmed' AND (%s)
              AND r.opens_at<=clock_timestamp() AND clock_timestamp()<r.ends_at
            ORDER BY r.ends_at LIMIT 1
            """.formatted(GYM_OPEN), (rs,i) -> new Window(rs.getObject(1,UUID.class),rs.getObject(2,OffsetDateTime.class)), user, gym)
            .stream().findFirst().orElseThrow(() -> conflict("当前不在该门店的存物窗口内"));
    }

    private Command prepare(UUID requestId, UUID use, UUID gym, UUID user, Window window, UUID cabinet, int number,
                            String kind) {
        String device = db.queryForObject("SELECT device_key FROM locker_cabinets WHERE id=?",String.class,cabinet);
        OffsetDateTime now = now();
        OffsetDateTime localDeadline = now.plusSeconds(OPEN_SECONDS);
        OffsetDateTime deadline = window != null && window.end().isBefore(localDeadline) ? window.end() : localDeadline;
        if (!now.isBefore(deadline)) throw conflict("存物窗口已经结束");
        db.update("""
            INSERT INTO locker_operations(id,use_id,kind,state,started_at,expires_at) VALUES(?,?,?,'pending',?,?)
            """, requestId,use,kind,now,deadline);
        return new Command(requestId,use,gym,user,window == null ? null : window.reservation(),device,number,
            kind,"pending",deadline,true);
    }

    private CommandResult execute(Command command) {
        if (!command.dispatch()) return new CommandResult(command.use(),command.id(),command.state());
        String state = "not_opened";
        if (remoteOpenConfigured(command.device()) && now().isBefore(command.deadline()) && allowedAtDispatch(command)) {
            int lock = command.lock();
            var reply = gateway.request(command.device(),command.id(),"POST","/box/open",
                Map.of("type",0,"boxList",List.of(lock),"startLock",lock,"endLock",lock),command.deadline().toInstant());
            state = "unknown";
            if (reply != null && reply.path("code").isIntegralNumber()) {
                Boolean opened = LockerObservations.bool(reply,"doorOpened");
                int code = reply.path("code").asInt();
                if (code == 0 && Boolean.TRUE.equals(opened)) state = "opened";
                if (code == 0 && opened == null && gateway.skipsLockTelemetry(command.device())) state = "acknowledged";
                if (code != 0 && Boolean.FALSE.equals(opened)) state = "not_opened";
            }
        }
        String result = state;
        transaction.executeWithoutResult(status -> {
            lockGym(command.gym());
            db.update("UPDATE locker_operations SET state=?,completed_at=clock_timestamp() WHERE id=? AND state='pending'",
                result, command.id());
            if ("not_opened".equals(result) && "deposit".equals(command.kind())) {
                db.update("""
                    UPDATE locker_uses SET ended_at=clock_timestamp(),end_reason='not_opened'
                    WHERE id=? AND ended_at IS NULL AND NOT EXISTS (
                      SELECT 1 FROM locker_operations WHERE use_id=? AND id<>?)
                    """, command.use(),command.use(),command.id());
            }
        });
        return new CommandResult(command.use(),command.id(),result);
    }

    private boolean allowedAtDispatch(Command command) {
        boolean cabinetReady = yes(db.queryForObject("""
            SELECT EXISTS (SELECT 1 FROM locker_cabinets c JOIN gyms g ON g.id=c.gym_id
              WHERE c.device_key=? AND c.verified AND (? OR c.enabled) AND (%s) AND (%s))
            """.formatted(GYM_OPEN,ONLINE),Boolean.class,command.device(),!"deposit".equals(command.kind())));
        if (!cabinetReady || command.reservation() == null) return cabinetReady;
        return yes(db.queryForObject("""
            SELECT EXISTS (SELECT 1 FROM store_reservations r JOIN gyms g ON g.id=r.gym_id
              WHERE r.id=? AND r.user_id=? AND r.gym_id=? AND (%s) AND r.state='confirmed'
                AND r.opens_at<=clock_timestamp() AND clock_timestamp()<r.ends_at)
            """.formatted(GYM_OPEN), Boolean.class, command.reservation(), command.user(), command.gym()));
    }

    private Command previous(UUID user, UUID request, String kind, UUID box, UUID use) {
        var rows = db.queryForList("""
            SELECT o.id,o.use_id,o.kind,u.user_id,u.compartment_id,
              CASE WHEN o.state='pending' AND o.expires_at<=clock_timestamp() THEN 'unknown' ELSE o.state END state
            FROM locker_operations o JOIN locker_uses u ON u.id=o.use_id WHERE o.id=?
            """,request);
        if (rows.isEmpty()) return null;
        var row = rows.get(0);
        if (!user.equals(row.get("user_id")) || !kind.equals(row.get("kind"))
                || (box != null && !box.equals(row.get("compartment_id")))
                || (use != null && !use.equals(row.get("use_id")))) throw conflict("请求标识已使用");
        return new Command(request,id(row,"use_id"),null,null,null,null,0,kind,(String) row.get("state"),null,false);
    }

    void finish(UUID user, UUID use) {
        var owned = one(OWNED,"储物记录不存在",use,user);
        if ("picked_up".equals(owned.get("end_reason"))) return;
        active(owned);
        String device = (String) owned.get("device_key");
        boolean skipLockTelemetry = gateway.skipsLockTelemetry(device);
        OffsetDateTime requestedAt = now();
        if (!yes(owned.get("verified")) || !observations.refresh(id(owned,"cabinet_id"),device)) {
            throw conflict(skipLockTelemetry ? "暂未获取箱格状态，请重试或联系门店" : "暂未核实关门，请关门后重试或联系门店");
        }
        transaction.executeWithoutResult(status -> {
            lockGym(id(owned,"gym_id"));
            var current = one(OWNED,"储物记录不存在",use,user);
            if ("picked_up".equals(current.get("end_reason"))) return;
            active(current);
            idle(use);
            boolean readyToRelease = yes(db.queryForObject("""
                SELECT coalesce((
                  SELECT o.kind='pickup' AND CASE WHEN ? THEN
                       o.state IN ('opened','acknowledged') AND b.present AND b.vendor_state=c.free_state
                       AND b.vendor_occupied IS FALSE AND b.observed_at>=? AND b.observed_at>o.completed_at
                       AND b.observed_at>=clock_timestamp()-make_interval(secs => ?)
                     ELSE o.state='opened' AND b.door_closed IS TRUE AND b.unlocked IS FALSE
                       AND b.lock_observed_at>o.completed_at
                     END
                  FROM locker_operations o JOIN locker_uses u ON u.id=o.use_id
                  JOIN locker_compartments b ON b.id=u.compartment_id
                  JOIN locker_cabinets c ON c.id=b.cabinet_id
                  WHERE o.use_id=? ORDER BY o.started_at DESC,o.id DESC LIMIT 1
                ),false)
                """,Boolean.class,skipLockTelemetry,requestedAt,LockerObservations.FRESH_SECONDS,use));
            if (!readyToRelease) throw conflict(skipLockTelemetry
                ? "暂未确认取物及箱格空闲，请刷新后重试或联系门店"
                : "暂未核实取物开门及关门，请关门后重试或联系门店");
            end(use,"picked_up");
            audit(use,"finish",null,null);
        });
    }

    Map<String,Object> adminView(AdminPayload admin, UUID gym, int offset) {
        return adminView(admin,gym,offset,0);
    }

    Map<String,Object> adminView(AdminPayload admin, UUID gym, int offset, int deviceOffset) {
        return adminView(admin,gym,offset,deviceOffset,0);
    }

    Map<String,Object> adminView(AdminPayload admin, UUID gym, int offset, int deviceOffset, int auditOffset) {
        return adminView(admin,gym,offset,deviceOffset,auditOffset,true);
    }

    Map<String,Object> adminView(AdminPayload admin, UUID gym, int offset, int deviceOffset, int auditOffset,
                                 boolean includeHistory) {
        scope(admin,gym,false);
        var cabinets = db.queryForList("""
            SELECT c.id,c.name,c.device_key,c.free_state,c.contact,c.enabled,c.verified,c.last_seen_at,
                c.inventory_at,c.inventory_error,c.device_state,c.device_state_at,c.device_state_error,
                c.lock_state_at,c.lock_state_error,c.records_at,c.records_error,coalesce(%s,false) online
            FROM locker_cabinets c WHERE c.gym_id=? ORDER BY c.name,c.id
            """.formatted(ONLINE),gym);
        for (var cabinet : cabinets) {
            String device = cabinet.get("device_key").toString();
            cabinet.put("lockTelemetry", !gateway.skipsLockTelemetry(device));
            cabinet.put("availableActions", controls.actions(device).stream()
                .filter(LockerDeviceControls.ActionInfo::enabled).map(LockerDeviceControls.ActionInfo::id).toList());
        }
        var boxes = db.queryForList(BOXES + " ORDER BY c.name,c.id,b.lock_no",gym);
        boxes.forEach(box -> box.put("ready",boxReady(box)));
        var overview = new HashMap<String,Object>(Map.of(
            "mqttConfigured",gateway.configured(),"vendorProtocol",gateway.vendorProtocol(),
            "writesConfigured",remoteWritesConfigured(),"cabinets",cabinets,"boxes",boxes,
            "timezone",db.queryForObject("SELECT timezone FROM gyms WHERE id=?",String.class,gym)));
        if (!includeHistory) return overview;
        var operations = db.queryForList("""
            SELECT o.id,o.use_id,o.kind,
              CASE WHEN o.state='pending' AND o.expires_at<=clock_timestamp() THEN 'unknown' ELSE o.state END state,
              o.started_at,o.completed_at,o.admin_id,o.note,c.name cabinet_name,b.lock_no,p.nickname,u.user_id,u.ended_at
            FROM locker_operations o JOIN locker_uses u ON u.id=o.use_id
            JOIN locker_compartments b ON b.id=u.compartment_id JOIN locker_cabinets c ON c.id=b.cabinet_id
            JOIN users p ON p.id=u.user_id WHERE u.gym_id=?
            ORDER BY o.started_at DESC,o.id DESC LIMIT 30 OFFSET ?
            """,gym,Math.max(0,offset));
        var deviceRecords = db.queryForList("""
            SELECT r.record_id,c.id cabinet_id,c.name cabinet_name,r.vendor_box_id,
              coalesce(r.lock_no,b.lock_no) lock_no,r.box_name,r.kind,r.verification,r.vendor_user_name,
              r.reported_time,r.imported_at
            FROM locker_device_records r JOIN locker_cabinets c ON c.id=r.cabinet_id
            LEFT JOIN LATERAL (
              SELECT min(lock_no) lock_no FROM locker_compartments b
              WHERE b.cabinet_id=c.id AND b.vendor_box_id=r.vendor_box_id HAVING count(*)=1
            ) b ON true
            WHERE c.gym_id=?
            ORDER BY r.reported_time DESC NULLS LAST,r.imported_at DESC,c.id,r.record_id LIMIT 30 OFFSET ?
            """, gym, Math.max(0,deviceOffset));
        overview.put("operations",operations);
        overview.put("deviceRecords",deviceRecords);
        overview.put("controlAudit",controls.audit(gym,auditOffset));
        return overview;
    }

    record ActivityPage(List<Map<String,Object>> items, boolean hasMore) {
        private static final int LIMIT = 30;

        static ActivityPage from(List<Map<String,Object>> rows) {
            return new ActivityPage(rows.subList(0,Math.min(rows.size(),LIMIT)),rows.size() > LIMIT);
        }
    }

    ActivityPage activities(AdminPayload admin, UUID gym, UUID cabinet, Integer box, int offset) {
        scope(admin,gym,false);
        String target = box == null ? null : box.toString();
        return ActivityPage.from(db.queryForList("""
            WITH requested AS (
              SELECT id,timezone,CAST(? AS uuid) cabinet_id,CAST(? AS text) target FROM gyms WHERE id=?
            ), cabinets AS (
              SELECT c.id,c.name,g.timezone,g.target FROM locker_cabinets c
              JOIN requested g ON g.id=c.gym_id WHERE g.cabinet_id IS NULL OR c.id=g.cabinet_id
            ), device_records AS (
              SELECT r.*,c.name,c.timezone,coalesce(r.lock_no,b.lock_no)::text box_no,
                CASE
                  WHEN r.reported_time ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}[ T][0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]+)?(Z|[+-][0-9]{2}:[0-9]{2})$'
                    AND pg_input_is_valid(r.reported_time,'timestamp with time zone')
                    THEN r.reported_time::timestamptz
                  WHEN r.reported_time ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}[ T][0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]+)?$'
                    AND pg_input_is_valid(r.reported_time,'timestamp without time zone')
                    THEN r.reported_time::timestamp AT TIME ZONE c.timezone
                END occurred_at
              FROM cabinets c JOIN locker_device_records r ON r.cabinet_id=c.id
              LEFT JOIN LATERAL (
                SELECT min(lock_no) lock_no FROM locker_compartments b
                WHERE b.cabinet_id=c.id AND b.vendor_box_id=r.vendor_box_id AND r.lock_no IS NULL HAVING count(*)=1
              ) b ON true
              WHERE c.target IS NULL OR coalesce(r.lock_no,b.lock_no)::text=c.target
            ), events AS (
              SELECT 'storage' source,o.id::text record_id,c.id cabinet_id,c.name cabinet_name,b.lock_no::text box_no,
                p.nickname actor,o.kind,
                CASE WHEN o.state='pending' AND o.expires_at<=clock_timestamp() THEN 'unknown' ELSE o.state END state,
                o.note detail,o.admin_id,o.started_at occurred_at,o.started_at sort_at,c.timezone
              FROM cabinets c JOIN locker_compartments b ON b.cabinet_id=c.id
              JOIN locker_uses u ON u.compartment_id=b.id JOIN locker_operations o ON o.use_id=u.id
              JOIN users p ON p.id=u.user_id
              WHERE c.target IS NULL OR b.lock_no::text=c.target
              UNION ALL
              SELECT 'device',r.record_id,r.cabinet_id,r.name,coalesce(r.box_no,r.box_name,r.vendor_box_id),
                r.vendor_user_name,r.kind,'recorded',r.verification,NULL,r.occurred_at,
                coalesce(r.occurred_at,r.imported_at),r.timezone
              FROM device_records r
              UNION ALL
              SELECT 'control',d.id::text,c.id,c.name,d.lock_numbers,NULL,d.kind,
                CASE WHEN d.state='pending' AND d.expires_at<=clock_timestamp() THEN 'unknown' ELSE d.state END,
                d.note,d.admin_id,d.started_at,d.started_at,c.timezone
              FROM cabinets c JOIN locker_device_operations d ON d.cabinet_id=c.id
              WHERE nullif(d.lock_numbers,'') IS NOT NULL
                AND (c.target IS NULL OR c.target=ANY(string_to_array(d.lock_numbers,',')))
            )
            SELECT source,record_id,cabinet_id,cabinet_name,box_no,actor,kind,state,detail,admin_id,
              to_char(occurred_at AT TIME ZONE timezone,'YYYY-MM-DD HH24:MI:SS') occurred_at
            FROM events ORDER BY sort_at DESC,source,cabinet_id,record_id LIMIT ? OFFSET ?
            """,cabinet,target,gym,ActivityPage.LIMIT+1,Math.max(0,offset)));
    }

    ActivityPage deviceAudit(AdminPayload admin, UUID gym, UUID cabinet, String state, int offset) {
        scope(admin,gym,false);
        return ActivityPage.from(controls.audit(gym,cabinet,state,offset,ActivityPage.LIMIT+1));
    }

    UUID register(AdminPayload admin, UUID gym, CabinetInput input) {
        scope(admin,gym,true);
        var config = validateConfig(input);
        return action(() -> {
            UUID cabinet = UUID.randomUUID();
            db.update("INSERT INTO locker_cabinets(id,gym_id,name,device_key,free_state,contact) VALUES(?,?,?,?,?,?)",
                cabinet,gym,config.name(),config.deviceKey(),config.freeState(),config.contact());
            saveDedicated(cabinet,config.locks());
            return cabinet;
        });
    }

    void edit(AdminPayload admin, UUID gym, UUID cabinet, CabinetInput input) {
        scope(admin,gym,true);
        var config = validateConfig(input);
        action(() -> {
            lockGym(gym);
            var current = one("""
                SELECT device_key,verified,enabled,last_seen_at,records_at,free_state,
                  EXISTS(SELECT 1 FROM locker_device_records r WHERE r.cabinet_id=locker_cabinets.id) has_records
                FROM locker_cabinets
                WHERE id=? AND gym_id=? FOR UPDATE
                ""","柜机不存在",cabinet,gym);
            if (!config.deviceKey().equals(current.get("device_key"))
                    && (current.get("last_seen_at") != null || current.get("records_at") != null
                        || yes(current.get("has_records")) || yes(current.get("verified")))) {
                throw conflict("已产生设备观察的柜机不能修改设备标识");
            }
            if (yes(current.get("enabled")) && !config.freeState().equals(current.get("free_state"))) {
                throw conflict("修改空闲状态值前请暂停存物");
            }
            if (input.locks() != null) {
                var prior = db.queryForList("""
                    SELECT lock_no FROM locker_compartments WHERE cabinet_id=? AND dedicated ORDER BY lock_no
                    """,Integer.class,cabinet);
                if (!prior.equals(config.locks())) {
                    var inUse = db.queryForList("""
                        SELECT b.lock_no FROM locker_compartments b JOIN locker_uses u ON u.compartment_id=b.id
                        WHERE b.cabinet_id=? AND u.ended_at IS NULL
                        """,Integer.class,cabinet);
                    if (!config.locks().containsAll(inUse)) throw conflict("不能移出正在使用的专用箱格");
                    if (yes(current.get("enabled"))) throw conflict("调整专用箱格前请暂停存物");
                    db.update("UPDATE locker_cabinets SET verified=false WHERE id=?",cabinet);
                    db.update("UPDATE locker_compartments SET dedicated=false WHERE cabinet_id=?",cabinet);
                    saveDedicated(cabinet,config.locks());
                }
            }
            db.update("UPDATE locker_cabinets SET name=?,device_key=?,free_state=?,contact=? WHERE id=? AND gym_id=?",
                config.name(),config.deviceKey(),config.freeState(),config.contact(),cabinet,gym);
            return null;
        });
    }

    LockerObservations.SyncResult sync(AdminPayload admin, UUID gym, UUID cabinet) {
        scope(admin,gym,false);
        var row = one("SELECT device_key FROM locker_cabinets WHERE id=? AND gym_id=?","柜机不存在",cabinet,gym);
        if (!gateway.configured()) throw conflict("尚未配置储物柜 MQTT 连接");
        return observations.sync(cabinet,(String) row.get("device_key"));
    }

    LockerObservations.RecordsResult syncDeviceRecords(AdminPayload admin, UUID gym, UUID cabinet,
                                                        LocalDate start, LocalDate end, int page) {
        scope(admin,gym,false);
        var row = one("SELECT device_key FROM locker_cabinets WHERE id=? AND gym_id=?","柜机不存在",cabinet,gym);
        if (!gateway.configured() || !gateway.vendorProtocol()) throw conflict("尚未配置厂家 MQTT 协议");
        boolean invalidRange = (start == null) != (end == null) ||
            start != null && end != null && (start.isAfter(end) || end.toEpochDay()-start.toEpochDay()>30);
        if (invalidRange || page < 0 || page > 10000) throw badRequest("请填写不超过 31 天的记录日期和有效页码");
        return observations.syncRecords(cabinet,(String) row.get("device_key"),start,end,page);
    }

    List<LockerDeviceControls.ActionInfo> deviceActions(AdminPayload admin, UUID gym, UUID cabinet) {
        scope(admin,gym,true);
        var row = one("SELECT device_key FROM locker_cabinets WHERE id=? AND gym_id=?","柜机不存在",cabinet,gym);
        return controls.actions((String) row.get("device_key"));
    }

    LockerDeviceControls.Result deviceAction(AdminPayload admin, UUID gym, UUID cabinet,
                                              LockerDeviceControls.Input input, LockerDevicePhoto.Image image) {
        scope(admin,gym,true);
        return controls.execute(UUID.fromString(admin.aid()),gym,cabinet,input,image);
    }

    LockerDeviceControls.Result devicePhoto(AdminPayload admin, UUID gym, UUID cabinet, LockerDeviceControls.Input input,
                                             MultipartFile file) throws IOException {
        scope(admin,gym,true);
        return controls.execute(UUID.fromString(admin.aid()),gym,cabinet,input,LockerDevicePhoto.Image.from(file));
    }

    void reconcileDeviceAction(AdminPayload admin, UUID gym, UUID cabinet, UUID request, String note, boolean verified) {
        scope(admin,gym,true);
        if (!verified) throw badRequest("请先现场核实设备状态和影响范围");
        controls.reconcile(UUID.fromString(admin.aid()),gym,cabinet,request,note);
    }

    private CabinetInput validateConfig(CabinetInput input) {
        String name = text(input.name(),100,"柜机名称");
        String device = text(input.deviceKey(),80,"设备标识");
        String free = text(input.freeState(),40,"空闲状态值");
        String contact = text(input.contact(),160,"门店协助联系方式");
        if (!device.matches("[A-Za-z0-9_-]+")) throw badRequest("设备标识仅可使用字母、数字、下划线和短横");
        List<Integer> numbers = input.locks() == null ? List.of() : input.locks();
        if (numbers.size()>200 ||
                numbers.stream().anyMatch(no -> no == null || no<1 || no>999999999) ||
                numbers.stream().distinct().count()!=numbers.size()) throw badRequest("请输入不重复的专用箱格锁号");
        return new CabinetInput(name,device,free,contact,numbers.stream().sorted().toList());
    }

    private void saveDedicated(UUID cabinet, List<Integer> locks) {
        locks.forEach(number -> db.update("""
            INSERT INTO locker_compartments(id,cabinet_id,lock_no,dedicated) VALUES(?,?,?,true)
            ON CONFLICT (cabinet_id,lock_no) DO UPDATE SET dedicated=true
            """, UUID.randomUUID(),cabinet,number));
    }

    private boolean remoteWritesConfigured() {
        return gateway.configured() && (!gateway.vendorProtocol() || gateway.deviceWritesEnabled());
    }

    private boolean remoteOpenConfigured(String device) {
        return remoteWritesConfigured() && (!gateway.vendorProtocol() || controls.openApproved(device));
    }

    void mode(AdminPayload admin, UUID gym, UUID cabinet, CabinetMode mode) {
        scope(admin,gym,true);
        if (mode.enabled() && (!mode.verified() || !remoteWritesConfigured())) {
            throw conflict("完成设备联调并配置 MQTT 后，才能开放存物");
        }
        transaction.executeWithoutResult(status -> {
            lockGym(gym);
            var row = one("SELECT device_key FROM locker_cabinets WHERE id=? AND gym_id=?","柜机不存在",cabinet,gym);
            String device = (String) row.get("device_key");
            if (mode.enabled() && !remoteOpenConfigured(device)) {
                throw conflict("该柜机的开箱操作尚未通过真机验收");
            }
            if (mode.enabled() && controls.unresolved(cabinet)) {
                throw conflict("请先核实该柜机未完成的设备指令");
            }
            if (mode.enabled() && gateway.vendorProtocol()) {
                boolean skipLockTelemetry = gateway.skipsLockTelemetry(device);
                boolean ready = yes(db.queryForObject("""
                    SELECT EXISTS (
                      SELECT 1 FROM locker_compartments b JOIN locker_cabinets c ON c.id=b.cabinet_id
                      WHERE b.cabinet_id=? AND b.dedicated AND b.present AND CASE WHEN ? THEN
                        b.vendor_state=c.free_state AND b.vendor_occupied IS FALSE
                        AND b.observed_at>=clock_timestamp()-make_interval(secs => ?)
                      ELSE b.unlocked IS NOT NULL AND b.door_closed IS NOT NULL
                        AND b.lock_observed_at>=clock_timestamp()-make_interval(secs => ?)
                      END)
                    """,Boolean.class,cabinet,skipLockTelemetry,LockerObservations.FRESH_SECONDS,LockerObservations.FRESH_SECONDS));
                if (!ready) throw conflict(skipLockTelemetry ? "待专用箱格同步空闲状态后再开放存物" : "待专用箱格取得有效门位和锁状态后再开放存物");
            }
            if (db.update("UPDATE locker_cabinets SET enabled=?,verified=? WHERE id=? AND gym_id=?",
                    mode.enabled(),mode.verified(),cabinet,gym) == 0) throw notFound("柜机不存在");
        });
    }

    void assist(AdminPayload admin, UUID gym, UUID use, Assistance request) {
        scope(admin,gym,false);
        String note = text(request.note(),300,"现场处置说明");
        if (!request.identityVerified()) throw badRequest("请先核验使用人身份与箱格");
        transaction.executeWithoutResult(status -> {
            lockGym(gym);
            var row = one("SELECT ended_at FROM locker_uses WHERE id=? AND gym_id=?","储物记录不存在",use,gym);
            active(row);
            idle(use);
            audit(use,"assist",UUID.fromString(admin.aid()),note);
            if (request.release()) end(use,"assisted");
        });
    }

    private void audit(UUID use, String kind, UUID admin, String note) {
        db.update("""
            INSERT INTO locker_operations(id,use_id,kind,state,admin_id,note,completed_at)
            VALUES(?,?,?,'recorded',?,?,clock_timestamp())
            """,UUID.randomUUID(),use,kind,admin,note);
    }

    private void end(UUID use, String reason) {
        db.update("UPDATE locker_uses SET ended_at=clock_timestamp(),end_reason=? WHERE id=?",reason,use);
    }

    private void scope(AdminPayload admin, UUID gym, boolean configure) {
        var row = one("SELECT org_id FROM gyms WHERE id=?","门店不存在",gym);
        boolean sameOrg = row.get("org_id").toString().equals(admin.orgId());
        if ("super".equals(admin.role()) || sameOrg && "org_admin".equals(admin.role())
            || !configure && sameOrg && "gym_admin".equals(admin.role()) && gym.toString().equals(admin.gymId())) return;
        throw forbidden("无此门店的储物柜权限");
    }

    private void lockGym(UUID gym) {
        db.query("SELECT pg_advisory_xact_lock(hashtextextended(?::text, 2801))",rs -> {},gym.toString());
    }

    private void idle(UUID use) {
        if (yes(db.queryForObject("""
            SELECT EXISTS(SELECT 1 FROM locker_operations WHERE use_id=? AND state IN ('pending','unknown')
                          AND expires_at>clock_timestamp())
            """, Boolean.class,use))) throw conflict("上一次开柜结果正在确认，请稍后刷新");
    }

    private void active(Map<String,Object> row) {
        if (row.get("ended_at") != null) throw conflict("本次储物使用已结束");
    }

    private void requireRequest(UUID id) {
        if (id == null) throw badRequest("缺少请求标识");
    }

    private <T> T action(java.util.function.Supplier<T> work) {
        try {
            return transaction.execute(status -> work.get());
        } catch (DuplicateKeyException duplicate) {
            throw conflict("设备标识、请求标识或箱格占用已存在，请刷新");
        }
    }

    private Map<String,Object> one(String sql, String missing, Object... args) {
        return db.queryForList(sql,args).stream().findFirst().orElseThrow(() -> notFound(missing));
    }

    private static UUID id(Map<String,Object> row, String key) { return (UUID) row.get(key); }
    private static boolean yes(Object value) { return Boolean.TRUE.equals(value); }
    private OffsetDateTime now() { return db.queryForObject("SELECT clock_timestamp()", OffsetDateTime.class); }

    private static String text(String input, int max, String name) {
        if (input == null || input.isBlank() || input.strip().length()>max) throw badRequest("请核对" + name);
        return input.strip();
    }
}
