package com.ifitbest.server.module.locker;

import static com.ifitbest.server.common.error.BizException.badRequest;
import static com.ifitbest.server.common.error.BizException.conflict;
import static com.ifitbest.server.common.error.BizException.notFound;

import java.io.IOException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

@Service
class LockerDeviceControls {
    private static final int COMMAND_SECONDS = 9;
    private static final Set<LockerDeviceAction> SINGLE_BOX_ACTIONS = Set.of(
        LockerDeviceAction.OPEN, LockerDeviceAction.LOCK, LockerDeviceAction.UNLOCK);
    private final JdbcTemplate db;
    private final TransactionTemplate transactions;
    private final LockerGateway gateway;
    private final LockerDevicePhoto photos;
    private final ObjectMapper json;
    private final Set<String> approved;
    private final boolean sensitiveMqtt;

    LockerDeviceControls(JdbcTemplate db, TransactionTemplate transactions, LockerGateway gateway, LockerDevicePhoto photos,
                         ObjectMapper json,
                         @Value("${FITBEST_LOCKER_VERIFIED_DEVICE_ACTIONS:}") String approved,
                         @Value("${FITBEST_LOCKER_ALLOW_SENSITIVE_MQTT:false}") boolean sensitiveMqtt) {
        this.db = db;
        this.transactions = transactions;
        this.gateway = gateway;
        this.photos = photos;
        this.json = json;
        this.approved = Arrays.stream(approved.split(",")).map(String::strip).filter(value -> !value.isEmpty()).collect(Collectors.toUnmodifiableSet());
        if (this.approved.stream().anyMatch(value -> !value.matches("[A-Za-z0-9_-]+:[A-Z_]+"))) {
            throw new IllegalArgumentException("Invalid locker device action approval");
        }
        this.sensitiveMqtt = sensitiveMqtt;
    }

    record Input(UUID requestId, String action, List<Integer> locks, JsonNode payload, String note) {}
    record ActionInfo(String id, String label, boolean readOnly, boolean lockSelection, boolean photo,
                      String example, boolean enabled) {}
    record Result(UUID requestId, String state, Integer vendorCode, JsonNode data) {}
    private record Pending(String device, OffsetDateTime expires, Result existing) {}

    List<ActionInfo> actions(String device) {
        return Arrays.stream(LockerDeviceAction.values())
            .filter(action -> !gateway.skipsLockTelemetry(device) || SINGLE_BOX_ACTIONS.contains(action))
            .map(action -> new ActionInfo(action.name(), action.label,
            action.read, action.lockSelection, action == LockerDeviceAction.USER_FACE, action.example,
            available(action,device))).toList();
    }

    List<Map<String,Object>> audit(UUID gym) {
        return audit(gym,0);
    }

    List<Map<String,Object>> audit(UUID gym, int offset) {
        return audit(gym,null,null,offset,30);
    }

    List<Map<String,Object>> audit(UUID gym, UUID cabinet, String state, int offset, int limit) {
        return db.queryForList("""
            SELECT d.id,d.kind,result.state,d.lock_numbers,d.note,d.admin_id,d.started_at,d.completed_at,
              d.vendor_code,d.reconciled_at,d.reconciliation_note,c.id cabinet_id,c.name cabinet_name,
              to_char(d.started_at AT TIME ZONE g.timezone,'YYYY-MM-DD HH24:MI:SS') local_time
            FROM locker_device_operations d JOIN locker_cabinets c ON c.id=d.cabinet_id
            JOIN gyms g ON g.id=c.gym_id
            CROSS JOIN LATERAL (SELECT
              CASE WHEN d.state='pending' AND d.expires_at<=clock_timestamp() THEN 'unknown' ELSE d.state END state
            ) result
            WHERE c.gym_id=? AND (CAST(? AS uuid) IS NULL OR c.id=?)
              AND (CAST(? AS text) IS NULL OR result.state=?)
            ORDER BY d.started_at DESC,d.id DESC LIMIT ? OFFSET ?
            """,gym,cabinet,cabinet,state,state,limit,Math.max(0,offset));
    }

    Result execute(UUID admin, UUID gym, UUID cabinet, Input input, LockerDevicePhoto.Image image) {
        if (input == null || input.requestId() == null) throw badRequest("缺少设备操作请求标识");
        LockerDeviceAction action = action(input.action());
        var parameters = action.parse(input.payload(),input.locks());
        String device = cabinet(gym,cabinet).get("device_key").toString();
        if (!available(action,device)) throw conflict("当前柜机尚未启用此设备操作");
        if (action.read) return reply(input.requestId(),gateway.requestPayload(device,input.requestId(),"GET",
            action.path,parameters.payload(),Instant.now().plusSeconds(5)),true);

        String note = note(input.note());
        if ((action == LockerDeviceAction.USER_FACE) != (image != null)) throw badRequest("请提交厂家接口支持的头像文件");
        Pending pending;
        try {
            pending = transactions.execute(status -> begin(admin,gym,cabinet,input.requestId(),action,parameters.locks(),note));
        } catch (DuplicateKeyException duplicate) {
            throw conflict("设备操作请求标识已使用，请刷新审计记录");
        }
        if (pending.existing() != null) return pending.existing();
        JsonNode response = null;
        try {
            if (Instant.now().isBefore(pending.expires().toInstant())) {
                if (image != null) {
                    response = photos.upload(pending.device(),parameters.payload().path("userId").asText(),image,pending.expires().toInstant());
                } else {
                    response = gateway.requestPayload(pending.device(),input.requestId(),"POST",action.path,
                        parameters.payload(),pending.expires().toInstant());
                }
            }
        } catch (RuntimeException ignored) {
            // The command may have reached the cabinet. Preserve the unknown outcome.
        }
        var result = reply(input.requestId(),response,false);
        int settled = db.update("""
            UPDATE locker_device_operations SET state=?,vendor_code=?,completed_at=clock_timestamp()
            WHERE id=? AND state='pending'
            """,result.state(),result.vendorCode(),result.requestId());
        return settled == 0 ? new Result(input.requestId(),"unknown",null,null) : result;
    }

    private Pending begin(UUID admin, UUID gym, UUID cabinet, UUID id, LockerDeviceAction action, List<Integer> locks, String note) {
        lockGym(gym);
        var row = cabinet(gym,cabinet);
        var existing = db.queryForList("""
            SELECT cabinet_id,admin_id,kind,lock_numbers,vendor_code,
              CASE WHEN state='pending' AND expires_at<=clock_timestamp() THEN 'unknown' ELSE state END state
            FROM locker_device_operations WHERE id=?
            """,id);
        String target = locks.stream().map(String::valueOf).collect(Collectors.joining(","));
        if (!existing.isEmpty()) {
            var prior = existing.get(0);
            if (!cabinet.equals(prior.get("cabinet_id")) || !admin.equals(prior.get("admin_id"))
                    || !action.name().equals(prior.get("kind")) || !target.equals(prior.get("lock_numbers"))) {
                throw conflict("设备操作请求标识已使用");
            }
            return new Pending(null,null,new Result(id,(String)prior.get("state"),(Integer)prior.get("vendor_code"),null));
        }
        String device = row.get("device_key").toString();
        if (!available(action,device)) throw conflict("当前柜机尚未启用此设备操作");
        boolean skipLockTelemetry = gateway.skipsLockTelemetry(device);
        if (skipLockTelemetry && locks.size() != 1) throw badRequest("此柜机每次只能操作一个箱格");
        if (Boolean.TRUE.equals(row.get("enabled"))) throw conflict("执行设备维护前请暂停该柜机的新存物");
        Boolean active = db.queryForObject("""
            SELECT EXISTS(SELECT 1 FROM locker_uses u JOIN locker_compartments b ON b.id=u.compartment_id
              WHERE b.cabinet_id=? AND u.ended_at IS NULL)
            """,Boolean.class,cabinet);
        if (Boolean.TRUE.equals(active)) throw conflict("柜机还有未结束的储物使用");
        if (unresolved(cabinet)) throw conflict("上一条设备指令仍待核实");
        for (int lock : locks) {
            var observed = db.queryForList("""
                SELECT present,dedicated,vendor_occupied,vendor_state,unlocked,door_closed,
                   coalesce(observed_at>=clock_timestamp()-make_interval(secs => ?),false) inventory_fresh,
                   coalesce(lock_observed_at>=clock_timestamp()-make_interval(secs => ?),false) lock_fresh
                FROM locker_compartments WHERE cabinet_id=? AND lock_no=?
                """,LockerObservations.FRESH_SECONDS,LockerObservations.FRESH_SECONDS,cabinet,lock);
            if (observed.isEmpty() || !Boolean.TRUE.equals(observed.get(0).get("present"))) {
                throw conflict("操作目标含未同步的锁号");
            }
            var box = observed.get(0);
            if ((action == LockerDeviceAction.BIND_BOXES || action == LockerDeviceAction.ADD_USERS)
                    && Boolean.TRUE.equals(box.get("dedicated"))) throw conflict("柜机本地用户不能绑定 Fitbest 专用箱格");
            if (action.lockSelection) {
                if (!Boolean.TRUE.equals(box.get("inventory_fresh")) || !Boolean.FALSE.equals(box.get("vendor_occupied"))) {
                    throw conflict("请先同步并核实目标箱格空置");
                }
                if (skipLockTelemetry) {
                    if (action != LockerDeviceAction.UNLOCK && !row.get("free_state").equals(box.get("vendor_state"))) {
                        throw conflict("柜机未报告目标箱格空闲");
                    }
                } else if (!Boolean.TRUE.equals(box.get("lock_fresh"))
                        || !Boolean.TRUE.equals(box.get("door_closed")) || box.get("unlocked") == null) {
                    throw conflict("请先核实目标箱格的锁状态和门位");
                }
            }
        }
        OffsetDateTime limit = db.queryForObject("SELECT clock_timestamp()",OffsetDateTime.class).plusSeconds(COMMAND_SECONDS);
        db.update("""
            INSERT INTO locker_device_operations(id,cabinet_id,kind,state,admin_id,lock_numbers,note,expires_at)
            VALUES(?,?,?,'pending',?,?,?,?)
            """,id,cabinet,action.name(),admin,target,note,limit);
        return new Pending(device,limit,null);
    }

    boolean unresolved(UUID cabinet) {
        return Boolean.TRUE.equals(db.queryForObject("""
            SELECT EXISTS(SELECT 1 FROM locker_device_operations WHERE cabinet_id=? AND reconciled_at IS NULL
              AND state IN ('pending','unknown'))
            """,Boolean.class,cabinet));
    }

    void reconcile(UUID admin, UUID gym, UUID cabinet, UUID request, String note) {
        String reason = note(note);
        transactions.executeWithoutResult(status -> {
            lockGym(gym);
            cabinet(gym,cabinet);
            int count = db.update("""
                UPDATE locker_device_operations
                SET state='unknown',reconciled_at=clock_timestamp(),reconciled_by=?,reconciliation_note=?
                WHERE id=? AND cabinet_id=? AND reconciled_at IS NULL
                  AND (state='unknown' OR (state='pending' AND expires_at<=clock_timestamp()))
                """,admin,reason,request,cabinet);
            if (count == 0) throw conflict("该指令已核实或仍在等待设备回执");
        });
    }

    private boolean available(LockerDeviceAction action, String device) {
        if (!gateway.vendorProtocol() || !gateway.configured()) return false;
        if (gateway.skipsLockTelemetry(device) && !SINGLE_BOX_ACTIONS.contains(action)) return false;
        if (action.read) return true;
        if (!gateway.deviceWritesEnabled() || !approved.contains(device + ":" + action.name())) return false;
        if (action == LockerDeviceAction.USER_FACE) return photos.configured(device);
        return !action.sensitive() || sensitiveMqtt;
    }

    boolean openApproved(String device) {
        return available(LockerDeviceAction.OPEN,device);
    }

    private Result reply(UUID id, JsonNode response, boolean includeData) {
        JsonNode code = response == null ? null : response.path("code");
        if (code == null || !code.isIntegralNumber() || !code.canConvertToInt()) return new Result(id,"unknown",null,null);
        String state = code.intValue() == 0 ? "acknowledged" : "rejected";
        JsonNode data = includeData && code.intValue() == 0 ? visibleData(response.path("data")) : null;
        return new Result(id,state,code.intValue(),data);
    }

    private JsonNode visibleData(JsonNode data) {
        if (data.isTextual() && data.asText().length() <= 250_000) {
            try {
                data = json.readTree(data.asText());
            } catch (IOException invalid) {
                return null;
            }
        }
        return data != null && data.isContainerNode() ? redact(data.deepCopy()) : null;
    }

    private static JsonNode redact(JsonNode data) {
        if (data instanceof ObjectNode object) {
            var keys = object.fieldNames();
            while (keys.hasNext()) {
                String key = keys.next().toLowerCase(Locale.ROOT);
                if (Set.of("password","passwd","pwd","token","accesstoken","authorization","face","faceimage","handleimage").contains(key)) {
                    keys.remove();
                }
            }
            object.elements().forEachRemaining(LockerDeviceControls::redact);
        } else if (data instanceof ArrayNode list) {
            list.elements().forEachRemaining(LockerDeviceControls::redact);
        }
        return data != null && !data.isMissingNode() ? data : null;
    }

    private static LockerDeviceAction action(String key) {
        try {
            return LockerDeviceAction.valueOf(key);
        } catch (IllegalArgumentException | NullPointerException invalid) {
            throw badRequest("请选择已知的设备操作");
        }
    }

    private Map<String,Object> cabinet(UUID gym, UUID id) {
        return db.queryForList("SELECT device_key,enabled,free_state FROM locker_cabinets WHERE id=? AND gym_id=?",id,gym)
            .stream().findFirst().orElseThrow(() -> notFound("柜机不存在"));
    }

    private void lockGym(UUID gym) {
        db.query("SELECT pg_advisory_xact_lock(hashtextextended(?::text, 2801))",rs -> {},gym.toString());
    }

    private static String note(String value) {
        if (value == null || value.isBlank() || value.strip().length() > 300) throw badRequest("请填写设备操作原因或现场核实结果");
        return value.strip();
    }
}
