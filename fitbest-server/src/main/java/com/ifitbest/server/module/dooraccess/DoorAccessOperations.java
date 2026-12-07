package com.ifitbest.server.module.dooraccess;

import static com.ifitbest.server.common.error.BizException.badRequest;
import static com.ifitbest.server.common.error.BizException.conflict;
import static com.ifitbest.server.common.error.BizException.forbidden;
import static com.ifitbest.server.common.error.BizException.notFound;

import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import com.ifitbest.server.infra.persistence.AdminUserRepo;
import com.ifitbest.server.module.admin.SystemAudit;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class DoorAccessOperations {
    record ApplicationInput(String appKey, String appSecret, String developerToken, boolean encrypted,
                            boolean enabled, Boolean internal, String appNo) {
        @Override public String toString() { return "DoorAccessApplication[protected]"; }
    }
    record TeamInput(String authTeamNo, String departmentNo, boolean enabled) {}
    record DeviceInput(UUID gymId, String serial, String name, boolean enabled, boolean managed, List<PointInput> points, UUID pointId) {}
    record PointInput(int doorNo, int channelNo, String name, boolean enabled) {}

    private static final DateTimeFormatter HIK_TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
    private final JdbcTemplate db;
    private final DoorAccessSettings settings;
    private final DoorAccessCloud cloud;
    private final AdminUserRepo admins;
    private final SystemAudit audit;

    DoorAccessOperations(JdbcTemplate db, DoorAccessSettings settings, DoorAccessCloud cloud,
                         AdminUserRepo admins, SystemAudit audit) {
        this.db = db;
        this.settings = settings;
        this.cloud = cloud;
        this.admins = admins;
        this.audit = audit;
    }

    Map<String, Object> application(AdminPayload actor) {
        platform(actor);
        return settings.status();
    }

    @Transactional
    public void saveApplication(AdminPayload actor, ApplicationInput input) {
        platform(actor);
        db.queryForObject("SELECT pg_advisory_xact_lock(1161943131)", (rs, n) -> Boolean.TRUE);
        db.queryForObject("SELECT pg_advisory_xact_lock(1161943120)", (rs, n) -> Boolean.TRUE);
        boolean previousInternal = cloud.internalApplication();
        boolean internal = input.internal() == null ? previousInternal : input.internal();
        boolean modeChanged = internal != previousInternal;
        boolean appKeyChanged = !cloud.compatibleAppKey(input.appKey());
        if ((!input.enabled() || modeChanged || appKeyChanged) && Boolean.TRUE.equals(db.queryForObject("""
            SELECT EXISTS (SELECT 1 FROM door_access_grants WHERE allowed OR effective_allowed OR state='revoking')
            """, Boolean.class))) throw conflict("请先处理仍有效或待撤销的门禁授权");
        if ((modeChanged || (internal && appKeyChanged))
            && first("SELECT org_id FROM door_access_teams WHERE enabled LIMIT 1") != null) {
            throw conflict("请先停用现有海康团队授权，再切换应用配置");
        }
        settings.save(new DoorAccessSettings.Credentials(input.appKey(), input.appSecret(),
            input.developerToken(), input.encrypted(), internal, input.appNo()), input.enabled());
        record(actor, UUID.fromString(actor.orgId()), null, "door.app.update", "1",
            Map.of("enabled", input.enabled(), "internal", internal));
    }

    List<Map<String, Object>> organizations(AdminPayload actor) {
        orgManager(actor, UUID.fromString(actor.orgId()));
        var organizations = db.queryForList("""
            SELECT o.id,o.name,t.auth_team_no,t.department_no,t.enabled
            FROM orgs o LEFT JOIN door_access_teams t ON t.org_id=o.id
            WHERE (? OR o.id=?) ORDER BY o.name
            """, isPlatform(actor), UUID.fromString(actor.orgId()));
        boolean internal = cloud.internalApplication();
        organizations.forEach(row -> row.put("internal", internal));
        return organizations;
    }

    @Transactional
    public void saveTeam(AdminPayload actor, UUID org, TeamInput input) {
        orgManager(actor, org);
        String team = identifier(input.authTeamNo(), "海康团队编号");
        db.queryForObject("SELECT pg_advisory_xact_lock(1161943120)", (rs, n) -> Boolean.TRUE);
        boolean internal = cloud.internalApplication();
        if (first("SELECT id FROM orgs WHERE id=? FOR UPDATE", org) == null) throw notFound("组织不存在");
        var before = first("SELECT auth_team_no,department_no FROM door_access_teams WHERE org_id=? FOR UPDATE", org);
        String rawDepartment = input.departmentNo();
        if (internal && !input.enabled() && (rawDepartment == null || rawDepartment.isBlank()) && before != null) {
            rawDepartment = (String) before.get("department_no");
        }
        String department = internal && input.enabled() && (rawDepartment == null || rawDepartment.isBlank())
            ? "" : identifier(rawDepartment, "部门编号");
        var legacy = before == null ? cloud.legacySites(org) : Map.<UUID, DoorAccessCloud.Site>of();
        boolean hasGrants = Boolean.TRUE.equals(db.queryForObject("""
            SELECT EXISTS (SELECT 1 FROM door_access_grants g JOIN gyms s ON s.id=g.gym_id
                WHERE s.org_id=? AND (g.allowed OR g.effective_allowed OR g.state='revoking'))
            """, Boolean.class, org));
        if (hasGrants && (!input.enabled() || (before != null && !team.equals(before.get("auth_team_no")))
            || legacy.values().stream().anyMatch(site -> !team.equals(site.authTeamNo())))) {
            throw conflict("请先处理该组织仍有效或待撤销的门禁授权");
        }
        if (first("SELECT org_id FROM door_access_teams WHERE auth_team_no=? AND org_id<>?", team, org) != null) {
            throw conflict("该海康团队已绑定其他组织");
        }
        if (input.enabled()) {
            if (internal && first("SELECT org_id FROM door_access_teams WHERE enabled AND org_id<>? LIMIT 1", org) != null) {
                throw conflict("内部自建应用只能启用其所属的一个海康团队");
            }
            String requestedDepartment = department;
            department = provider(() -> cloud.verifyTeam(team, requestedDepartment));
        }
        db.update("""
            INSERT INTO door_access_teams(org_id,auth_team_no,department_no,enabled) VALUES (?,?,?,?)
            ON CONFLICT (org_id) DO UPDATE SET auth_team_no=excluded.auth_team_no,
                department_no=excluded.department_no,enabled=excluded.enabled
            """, org, team, department, input.enabled());
        for (var entry : legacy.entrySet()) {
            if (!team.equals(entry.getValue().authTeamNo())) continue;
            db.update("""
                INSERT INTO door_access_devices(id,gym_id,org_id,auth_team_no,serial,name,enabled,managed)
                SELECT ?,s.id,s.org_id,?,?,left(s.name,100),true,true FROM gyms s WHERE s.id=? AND s.org_id=?
                ON CONFLICT (auth_team_no,serial) DO NOTHING
                """, UUID.randomUUID(), team, entry.getValue().deviceSerial(), entry.getKey(), org);
            db.update("""
                UPDATE door_access_grants g SET device_id=d.id FROM door_access_devices d
                WHERE g.gym_id=d.gym_id AND d.org_id=? AND d.auth_team_no=? AND d.serial=?
                  AND g.device_id IS NULL AND (g.remote_device IS NULL OR g.remote_device=d.serial)
                  AND NOT EXISTS (SELECT 1 FROM door_access_grants existing
                      WHERE existing.user_id=g.user_id AND existing.gym_id=g.gym_id AND existing.device_id=d.id)
                """, org, team, entry.getValue().deviceSerial());
        }
        record(actor, org, null, "door.team.update", org.toString(), Map.of("enabled", input.enabled()));
    }

    Map<String, Object> vendorDevices(AdminPayload actor, UUID org, int page) {
        orgManager(actor, org);
        var result = provider(() -> cloud.devices(team(org), Math.max(1, page)));
        List<Map<String, Object>> items = new ArrayList<>();
        for (var row : result.path("data")) {
            if (!row.path("deviceSerial").asText().isBlank()) items.add(Map.of(
                "serial", row.path("deviceSerial").asText(), "name", row.path("name").asText(),
                "model", row.path("model").asText(), "online", row.path("status").asInt(-1)));
        }
        return Map.of("items", items, "count", result.path("count").asLong(items.size()));
    }

    List<Map<String, Object>> devices(AdminPayload actor) {
        operator(actor);
        var devices = db.queryForList("""
            SELECT d.id,d.org_id,d.gym_id,d.serial,d.name,d.enabled,d.managed,s.name AS gym_name,s.timezone AS gym_timezone,
                   (t.enabled IS TRUE AND t.auth_team_no=d.auth_team_no) AS team_active
            FROM door_access_devices d JOIN gyms s ON s.id=d.gym_id
            LEFT JOIN door_access_teams t ON t.org_id=d.org_id
            WHERE (? OR (? AND d.org_id=?) OR d.gym_id=?) ORDER BY s.name,d.name
            """, isPlatform(actor), "org_admin".equals(actor.role()), UUID.fromString(actor.orgId()), gym(actor));
        var points = db.queryForList("""
            SELECT p.id,p.device_id,p.door_no,p.channel_no,p.name,p.enabled
            FROM door_access_points p JOIN door_access_devices d ON d.id=p.device_id
            WHERE p.archived_at IS NULL AND (? OR (? AND d.org_id=?) OR d.gym_id=?) ORDER BY p.door_no
            """, isPlatform(actor), "org_admin".equals(actor.role()), UUID.fromString(actor.orgId()), gym(actor));
        var byDevice = points.stream().collect(java.util.stream.Collectors.groupingBy(point -> point.get("device_id")));
        devices.forEach(device -> device.put("points", byDevice.getOrDefault(device.get("id"), List.of())));
        return devices;
    }

    @Transactional
    public UUID saveDevice(AdminPayload actor, UUID id, DeviceInput input) {
        var gym = first("SELECT id,org_id FROM gyms WHERE id=? AND status='active'", input.gymId());
        if (gym == null) throw notFound("营业门店不存在");
        UUID org = (UUID) gym.get("org_id");
        orgManager(actor, org);
        String team = team(org);
        String serial = identifier(input.serial(), "设备序列号");
        String name = name(input.name());
        if (input.points() != null && (input.points().size() != 1 || input.points().get(0) == null)) {
            throw badRequest("每台设备只可配置一个门点");
        }
        if (id == null) {
            var found = provider(() -> cloud.deviceInfo(team, serial));
            if (!serial.equals(found.path("deviceSerial").asText())) throw conflict("该设备未在授权团队设备中找到");
            id = UUID.randomUUID();
            int inserted = db.update("""
                INSERT INTO door_access_devices(id,gym_id,org_id,auth_team_no,serial,name,enabled,managed)
                VALUES (?,?,?,?,?,?,?,?) ON CONFLICT (auth_team_no,serial) DO NOTHING
                """, id, input.gymId(), org, team, serial, name, input.enabled(), input.managed());
            if (inserted == 0) throw conflict("该设备已经绑定门店");
            if (input.points() != null) savePoint(actor, id, null, input.points().get(0));
        } else {
            db.queryForList("SELECT id FROM door_access_devices WHERE id=? FOR UPDATE", id);
            var before = device(actor, id);
            if (!org.equals(before.get("org_id")) || !serial.equals(before.get("serial"))
                || !team.equals(before.get("auth_team_no"))) throw conflict("设备归属变更需重新绑定");
            boolean moves = !input.gymId().equals(before.get("gym_id"));
            if ((moves || !input.enabled() || !input.managed()) && hasOutstandingGrants(id, before)) {
                throw conflict("请先处理设备上仍有效或待撤销的授权");
            }
            if (input.points() != null) {
                var current = db.queryForList("""
                    SELECT id FROM door_access_points WHERE device_id=? AND archived_at IS NULL
                    """, UUID.class, id);
                UUID pointId = input.pointId();
                if (!current.isEmpty() && !current.contains(pointId)) throw conflict("请选择设备现有的门点");
                if (current.size() > 1) {
                    if (hasOutstandingGrants(id, before)) throw conflict("请先处理设备上仍有效或待撤销的授权");
                    db.update("""
                        UPDATE door_access_points SET enabled=false,archived_at=now()
                        WHERE device_id=? AND id<>? AND archived_at IS NULL
                        """, id, pointId);
                }
                savePoint(actor, id, pointId, input.points().get(0));
            }
            db.update("UPDATE door_access_devices SET gym_id=?,name=?,enabled=?,managed=? WHERE id=?",
                input.gymId(), name, input.enabled(), input.managed(), id);
        }
        record(actor, org, input.gymId(), "door.device.save", id.toString(), Map.of("deviceId", id));
        return id;
    }

    private boolean hasOutstandingGrants(UUID id, Map<String, Object> device) {
        return Boolean.TRUE.equals(db.queryForObject("""
            SELECT EXISTS (SELECT 1 FROM door_access_grants WHERE
                (device_id=? OR (gym_id=? AND remote_device=?))
                AND (allowed OR effective_allowed OR state='revoking'))
            """, Boolean.class, id, device.get("gym_id"), device.get("serial")));
    }

    List<Map<String, Object>> points(AdminPayload actor, UUID device) {
        device(actor, device);
        return db.queryForList("""
            SELECT id,door_no,channel_no,name,enabled,(archived_at IS NOT NULL) AS archived FROM door_access_points WHERE device_id=? ORDER BY door_no
            """, device);
    }

    Map<String, Object> connectivity(AdminPayload actor, UUID deviceId) {
        var device = device(actor, deviceId);
        String team = team((UUID) device.get("org_id"));
        if (!team.equals(device.get("auth_team_no"))) throw conflict("设备与当前海康团队的归属不一致");
        var info = provider(() -> cloud.deviceInfo(team, device.get("serial").toString()));
        return Map.of("online", info.path("status").asInt(-1), "model", info.path("model").asText(),
            "firmware", info.path("deviceVersion").asText());
    }

    @Transactional
    public UUID savePoint(AdminPayload actor, UUID deviceId, UUID pointId, PointInput input) {
        var device = device(actor, deviceId);
        UUID org = (UUID) device.get("org_id");
        orgManager(actor, org);
        if (input.doorNo() < 1 || input.channelNo() < 1) throw badRequest("门号和通道号必须为正整数");
        if (pointId == null) {
            db.queryForList("SELECT id FROM door_access_devices WHERE id=? FOR UPDATE", deviceId);
            if (first("SELECT id FROM door_access_points WHERE device_id=? AND archived_at IS NULL LIMIT 1", deviceId) != null) {
                throw conflict("设备已配置门点，请直接编辑");
            }
            pointId = UUID.randomUUID();
            int inserted = db.update("""
                INSERT INTO door_access_points(id,device_id,door_no,channel_no,name,enabled) VALUES (?,?,?,?,?,?)
                ON CONFLICT (device_id,door_no) DO NOTHING
                """, pointId, deviceId, input.doorNo(), input.channelNo(), name(input.name()), input.enabled());
            if (inserted == 0) throw conflict("设备已配置该门号");
        } else if (db.update("""
            UPDATE door_access_points SET name=?,channel_no=?,enabled=? WHERE id=? AND device_id=? AND door_no=? AND archived_at IS NULL
            """, name(input.name()), input.channelNo(), input.enabled(), pointId, deviceId, input.doorNo()) == 0) {
            throw conflict("门点不存在或门号已变更");
        }
        record(actor, org, (UUID) device.get("gym_id"), "door.point.save", pointId.toString(),
            Map.of("deviceId", deviceId, "doorNo", input.doorNo()));
        return pointId;
    }

    boolean canControl(AdminPayload actor) {
        return isPlatform(actor) || "org_admin".equals(actor.role()) || "gym_admin".equals(actor.role());
    }

    @Transactional
    public Map<String, Object> control(AdminPayload actor, UUID deviceId, UUID pointId, String command, String controlType) {
        var device = device(actor, deviceId, true);
        if (!List.of("open", "close", "alwaysOpen", "alwaysClose").contains(command == null ? "" : command)
            || (controlType != null && !List.of("monitor", "calling").contains(controlType))) throw badRequest("无效的控门参数");
        var point = first("""
            SELECT p.door_no,p.channel_no,p.name FROM door_access_points p
            WHERE p.id=? AND p.device_id=? AND p.enabled AND p.archived_at IS NULL
              AND NOT EXISTS (SELECT 1 FROM door_access_points other
                WHERE other.device_id=p.device_id AND other.id<>p.id AND other.archived_at IS NULL)
            """, pointId, deviceId);
        if (point == null || !Boolean.TRUE.equals(device.get("enabled")) || !Boolean.TRUE.equals(device.get("managed"))) {
            throw conflict("该门点未启用远程控门");
        }
        if (!cloud.enabled()) throw conflict("海康应用尚未启用");
        UUID gym = (UUID) device.get("gym_id");
        UUID org = (UUID) device.get("org_id");
        String team = team(org);
        if (!team.equals(device.get("auth_team_no"))) throw conflict("设备与当前海康团队的归属不一致");
        var lockAcquired = db.queryForObject("SELECT pg_try_advisory_xact_lock(hashtext(?))", Boolean.class, "door-control:" + pointId);
        if (!Boolean.TRUE.equals(lockAcquired)) throw conflict("该门点已有指令正在处理");
        String status;
        String trace = null;
        try {
            trace = cloud.control(team, device.get("serial").toString(), (int) point.get("door_no"),
                (int) point.get("channel_no"), command, controlType == null ? "monitor" : controlType);
            status = "accepted";
        } catch (DoorAccessCloud.Failure failure) {
            trace = Integer.toString(failure.code);
            status = List.of(160099, 160102, 160199).contains(failure.code) ? "unknown" : "failed";
        } catch (IllegalStateException failure) {
            status = "unknown";
        }
        String label = device.get("name") + " · " + point.get("name");
        db.update("""
            INSERT INTO door_access_activity(id,org_id,gym_id,device_id,admin_id,category,action,outcome,reference,target)
            VALUES (?,?,?,?,?,'control',?,?,?,?)
            """, UUID.randomUUID(), org, gym, deviceId, UUID.fromString(actor.aid()), command, status, trace,
            label.substring(0, Math.min(150, label.length())));
        var result = new LinkedHashMap<String, Object>();
        result.put("status", status);
        result.put("reference", trace);
        return result;
    }

    Map<String, Object> passages(AdminPayload actor, UUID deviceId, UUID pointId, LocalDateTime from, LocalDateTime to, int page) {
        var device = device(actor, deviceId);
        if (from == null || to == null || !to.isAfter(from)) {
            throw badRequest("结束时间必须晚于开始时间");
        }
        String team = team((UUID) device.get("org_id"));
        if (!team.equals(device.get("auth_team_no"))) throw conflict("设备与当前海康团队的归属不一致");
        String serial = device.get("serial").toString();
        String filter = serial;
        if (pointId != null) {
            var point = first("SELECT door_no FROM door_access_points WHERE id=? AND device_id=?", pointId, deviceId);
            if (point == null) throw notFound("门点不存在");
            filter += "-" + point.get("door_no");
        }
        String requested = filter;
        var response = provider(() -> cloud.events(team, List.of(requested), from.format(HIK_TIME), to.format(HIK_TIME), Math.max(1,page)));
        List<Map<String, Object>> items = new ArrayList<>();
        for (var row : response.path("data")) {
            String rowSerial = row.path("deviceSerial").asText();
            if (!(rowSerial.equals(requested) || (pointId == null && rowSerial.matches(java.util.regex.Pattern.quote(serial) + "-[0-9]+")))) continue;
            String person = row.path("personNo").asText(row.path("employeeNo").asText());
            items.add(Map.of("id", row.path("originId").asText(), "time", row.path("gmtCreate").asText(),
                "point", row.path("resourceName").asText(rowSerial), "person", mask(person),
                "method", row.path("accessTypeMsg").asText(), "result", row.path("authResultMsg").asText()));
        }
        return Map.of("items", items, "count", response.path("count").asLong(items.size()));
    }

    List<Map<String, Object>> activity(AdminPayload actor, UUID deviceId, String category, OffsetDateTime from, OffsetDateTime to, int page) {
        operator(actor);
        if (deviceId != null) device(actor, deviceId);
        if (from != null && to != null && to.isBefore(from)) throw badRequest("结束时间不能早于开始时间");
        if ("audit".equals(category)) {
            return db.queryForList("""
                SELECT a.id,a.action,a.created_at,s.name AS gym_name,u.name AS actor,a.target_id AS target
                FROM audit_logs a LEFT JOIN gyms s ON s.id=a.gym_id LEFT JOIN admin_users u ON u.id=a.admin_id
                WHERE a.action LIKE 'door.%'
                  AND (? OR (? AND a.org_id=?) OR a.gym_id=?)
                  AND (?::uuid IS NULL OR a.payload::text LIKE '%' || CAST(? AS text) || '%')
                  AND (?::timestamptz IS NULL OR a.created_at>=?)
                  AND (?::timestamptz IS NULL OR a.created_at<=?)
                ORDER BY a.created_at DESC LIMIT 50 OFFSET ?
                """, isPlatform(actor), "org_admin".equals(actor.role()), UUID.fromString(actor.orgId()), gym(actor),
                deviceId, deviceId, from, from, to, to, offset(page));
        }
        if (!List.of("control", "delivery").contains(category == null ? "" : category)) throw badRequest("无效的日志类型");
        return db.queryForList("""
            SELECT a.id,a.action,a.outcome,a.reference,a.target,a.created_at,s.name AS gym_name,u.name AS actor,
                   d.name AS device_name,p.nickname AS person_name
            FROM door_access_activity a LEFT JOIN gyms s ON s.id=a.gym_id LEFT JOIN admin_users u ON u.id=a.admin_id
            LEFT JOIN door_access_devices d ON d.id=a.device_id LEFT JOIN users p ON p.id=a.user_id
            WHERE a.category=? AND (? OR (? AND a.org_id=?) OR a.gym_id=?)
              AND (?::uuid IS NULL OR a.device_id=?)
              AND (?::timestamptz IS NULL OR a.created_at>=?)
              AND (?::timestamptz IS NULL OR a.created_at<=?)
            ORDER BY a.created_at DESC LIMIT 50 OFFSET ?
            """, category, isPlatform(actor), "org_admin".equals(actor.role()), UUID.fromString(actor.orgId()), gym(actor),
            deviceId, deviceId, from, from, to, to, offset(page));
    }

    private static int offset(int page) { return (Math.max(1, Math.min(20_000,page)) - 1) * 50; }

    private String team(UUID org) {
        var row = first("SELECT auth_team_no FROM door_access_teams WHERE org_id=? AND enabled", org);
        if (row == null) throw conflict("组织尚未配置有效的海康授权");
        return row.get("auth_team_no").toString();
    }

    private Map<String, Object> device(AdminPayload actor, UUID id) {
        return device(actor, id, false);
    }

    private Map<String, Object> device(AdminPayload actor, UUID id, boolean lock) {
        operator(actor);
        var device = first("SELECT * FROM door_access_devices WHERE id=?" + (lock ? " FOR SHARE" : ""), id);
        if (device == null || !(isPlatform(actor)
            || ("org_admin".equals(actor.role()) && device.get("org_id").toString().equals(actor.orgId()))
            || device.get("gym_id").equals(gym(actor)))) throw notFound("设备不在管理范围");
        return device;
    }

    private Map<String, Object> first(String sql, Object... args) {
        return db.queryForList(sql, args).stream().findFirst().orElse(null);
    }

    private void record(AdminPayload actor, UUID org, UUID gym, String action, String id, Map<String, ?> fields) {
        audit.record(admins.findById(UUID.fromString(actor.aid())).orElseThrow(), org, gym,
            action, "door_access", id, fields);
    }

    private static <T> T provider(java.util.function.Supplier<T> read) {
        try { return read.get(); }
        catch (DoorAccessCloud.Failure | IllegalStateException e) { throw conflict(e.getMessage()); }
    }

    private static String identifier(String input, String name) {
        if (input == null || !input.matches("[A-Za-z0-9_:-]{1,64}")) throw badRequest("请输入有效的" + name);
        return input;
    }

    private static String name(String input) {
        if (input == null || input.isBlank() || input.strip().length() > 100) throw badRequest("请输入 100 字以内的名称");
        return input.strip();
    }

    private static String mask(String person) {
        return person.isBlank() ? "" : "••••" + (person.length() < 5 ? "" : person.substring(person.length()-4));
    }

    private static UUID gym(AdminPayload actor) { return actor.gymId() == null ? null : UUID.fromString(actor.gymId()); }
    private static boolean isPlatform(AdminPayload actor) { return "super".equals(actor.role()); }
    private static void platform(AdminPayload actor) {
        if (!isPlatform(actor)) throw forbidden("仅平台管理员可配置应用");
    }
    private static void orgManager(AdminPayload actor, UUID org) {
        if (!isPlatform(actor) && !("org_admin".equals(actor.role()) && org.toString().equals(actor.orgId()))) {
            throw forbidden("无权管理该组织的海康配置");
        }
    }
    private void operator(AdminPayload actor) {
        if (!canControl(actor)) throw forbidden("无权管理门禁");
    }
}
