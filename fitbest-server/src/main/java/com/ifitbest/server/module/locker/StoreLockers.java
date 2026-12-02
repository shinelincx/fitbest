package com.ifitbest.server.module.locker;

import static com.ifitbest.server.common.error.BizException.badRequest;
import static com.ifitbest.server.common.error.BizException.conflict;
import static com.ifitbest.server.common.error.BizException.forbidden;
import static com.ifitbest.server.common.error.BizException.notFound;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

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
            AND e.item->'periods'='[]'::jsonb)
        """.strip();

    private static final String BOXES = """
        SELECT b.id,b.lock_no,c.id cabinet_id,c.name cabinet_name,c.contact,c.enabled,c.verified,c.last_seen_at,
          coalesce(%s,false) online,(%s) gym_active,
          b.vendor_state,b.vendor_occupied,b.unlocked,b.door_closed,b.observed_at,
          u.id use_id,u.user_id,u.started_at,u.reservation_id,p.nickname,
          coalesce(%s AND b.vendor_state=c.free_state AND b.vendor_occupied=false
             AND b.unlocked=false AND b.door_closed=true,false) ready,
          o.kind last_kind,
          CASE WHEN o.state='pending' AND o.expires_at<=clock_timestamp() THEN 'unknown' ELSE o.state END last_result
        FROM locker_compartments b JOIN locker_cabinets c ON c.id=b.cabinet_id
        JOIN gyms g ON g.id=c.gym_id
        LEFT JOIN locker_uses u ON u.compartment_id=b.id AND u.ended_at IS NULL
        LEFT JOIN users p ON p.id=u.user_id
        LEFT JOIN LATERAL (SELECT kind,state,expires_at FROM locker_operations
                           WHERE use_id=u.id ORDER BY started_at DESC,id DESC LIMIT 1) o ON true
        WHERE c.gym_id=?
        """.formatted(ONLINE, GYM_OPEN, ONLINE);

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

    StoreLockers(JdbcTemplate db, TransactionTemplate transaction, LockerGateway gateway, LockerObservations observations) {
        this.db = db;
        this.transaction = transaction;
        this.gateway = gateway;
        this.observations = observations;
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
            AND (c.enabled OR u.user_id=?) ORDER BY c.name,c.id,b.lock_no
            """, gym, user);
        List<MobileBox> boxes = rows.stream().map(row -> {
            boolean mine = user.equals(row.get("user_id"));
            boolean connected = gateway.configured() && yes(row.get("verified")) && yes(row.get("online"));
            String state = mine ? "mine" : row.get("use_id") != null ? "occupied"
                : connected && yes(row.get("ready")) && yes(row.get("gym_active")) ? "available" : "unavailable";
            return new MobileBox(id(row,"id"), (String) row.get("cabinet_name"), (Integer) row.get("lock_no"), state,
                mine ? id(row,"use_id") : null, connected, yes(row.get("gym_active")), (String) row.get("contact"),
                mine ? (String) row.get("last_kind") : null, mine ? (String) row.get("last_result") : null);
        }).toList();
        return Map.of("gym", place, "canStore", inside, "boxes", boxes);
    }

    record MobileBox(UUID id, String cabinet, int lockNo, String state, UUID useId, boolean online,
                     boolean gymActive, String contact, String lastKind, String lastResult) {}

    CommandResult deposit(UUID user, UUID gym, UUID box, UUID requestId) {
        requireRequest(requestId);
        Command command = action(() -> {
            lockGym(gym);
            Command existing = previous(user, requestId, "deposit", box, null);
            if (existing != null) return existing;
            Window window = window(user, gym);
            var row = one(BOXES + " AND b.id=?", "箱格不存在", gym, box);
            if (!gateway.configured() || !yes(row.get("verified")) || !yes(row.get("enabled"))
                    || !yes(row.get("gym_active")) || !yes(row.get("ready")) || row.get("use_id") != null) {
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
            if (!gateway.configured() || !yes(owned.get("verified")) || !yes(owned.get("online"))) {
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
        if (now().isBefore(command.deadline()) && allowedAtDispatch(command)) {
            int lock = command.lock();
            var reply = gateway.request(command.device(),command.id(),"POST","/box/open",
                Map.of("type",0,"boxList",List.of(lock),"startLock",lock,"endLock",lock),command.deadline().toInstant());
            state = "unknown";
            if (reply != null && reply.path("code").isIntegralNumber()) {
                Boolean opened = LockerObservations.bool(reply,"doorOpened");
                int code = reply.path("code").asInt();
                if (code == 0 && Boolean.TRUE.equals(opened)) state = "opened";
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
        if (!yes(owned.get("verified")) || !observations.refresh(id(owned,"cabinet_id"),(String) owned.get("device_key"))) {
            throw conflict("暂未核实关门，请关门后重试或联系门店");
        }
        transaction.executeWithoutResult(status -> {
            lockGym(id(owned,"gym_id"));
            var current = one(OWNED,"储物记录不存在",use,user);
            if ("picked_up".equals(current.get("end_reason"))) return;
            active(current);
            idle(use);
            boolean closed = yes(db.queryForObject("""
                SELECT coalesce((
                  SELECT o.kind='pickup' AND o.state='opened' AND b.door_closed IS TRUE AND b.unlocked IS FALSE
                     AND b.observed_at>o.completed_at
                  FROM locker_operations o JOIN locker_uses u ON u.id=o.use_id
                  JOIN locker_compartments b ON b.id=u.compartment_id
                  WHERE o.use_id=? ORDER BY o.started_at DESC,o.id DESC LIMIT 1
                ),false)
                """,Boolean.class,use));
            if (!closed) throw conflict("暂未核实取物开门及关门，请关门后重试或联系门店");
            end(use,"picked_up");
            audit(use,"finish",null,null);
        });
    }

    Map<String,Object> adminView(AdminPayload admin, UUID gym, int offset) {
        scope(admin,gym,false);
        var cabinets = db.queryForList("""
            SELECT c.id,c.name,c.device_key,c.free_state,c.contact,c.enabled,c.verified,c.last_seen_at,coalesce(%s,false) online
            FROM locker_cabinets c WHERE c.gym_id=? ORDER BY c.name,c.id
            """.formatted(ONLINE),gym);
        var boxes = db.queryForList(BOXES + " ORDER BY c.name,c.id,b.lock_no",gym);
        var operations = db.queryForList("""
            SELECT o.id,o.use_id,o.kind,
              CASE WHEN o.state='pending' AND o.expires_at<=clock_timestamp() THEN 'unknown' ELSE o.state END state,
              o.started_at,o.completed_at,o.admin_id,o.note,c.name cabinet_name,b.lock_no,p.nickname,u.user_id,u.ended_at
            FROM locker_operations o JOIN locker_uses u ON u.id=o.use_id
            JOIN locker_compartments b ON b.id=u.compartment_id JOIN locker_cabinets c ON c.id=b.cabinet_id
            JOIN users p ON p.id=u.user_id WHERE u.gym_id=?
            ORDER BY o.started_at DESC,o.id DESC LIMIT 30 OFFSET ?
            """,gym,Math.max(0,offset));
        return Map.of("mqttConfigured",gateway.configured(),"cabinets",cabinets,"boxes",boxes,"operations",operations);
    }

    UUID register(AdminPayload admin, UUID gym, CabinetInput input) {
        scope(admin,gym,true);
        String name = text(input.name(),100,"柜机名称");
        String device = text(input.deviceKey(),80,"设备标识");
        String free = text(input.freeState(),40,"空闲状态值");
        String contact = text(input.contact(),160,"门店协助联系方式");
        if (!device.matches("[A-Za-z0-9_-]+")) throw badRequest("设备标识仅可使用字母、数字、下划线和短横");
        List<Integer> numbers = input.locks();
        if (numbers == null || numbers.isEmpty() || numbers.size()>200 ||
                numbers.stream().anyMatch(no -> no == null || no<1 || no>999999999) ||
                numbers.stream().distinct().count()!=numbers.size()) throw badRequest("请输入不重复的专用箱格锁号");
        return action(() -> {
            UUID cabinet = UUID.randomUUID();
            db.update("INSERT INTO locker_cabinets(id,gym_id,name,device_key,free_state,contact) VALUES(?,?,?,?,?,?)",
                cabinet,gym,name,device,free,contact);
            numbers.forEach(n -> db.update("INSERT INTO locker_compartments(id,cabinet_id,lock_no) VALUES(?,?,?)",
                UUID.randomUUID(),cabinet,n));
            return cabinet;
        });
    }

    void mode(AdminPayload admin, UUID gym, UUID cabinet, CabinetMode mode) {
        scope(admin,gym,true);
        if (mode.enabled() && (!mode.verified() || !gateway.configured())) {
            throw conflict("完成设备联调并配置 MQTT 后，才能开放存物");
        }
        transaction.executeWithoutResult(status -> {
            lockGym(gym);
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
