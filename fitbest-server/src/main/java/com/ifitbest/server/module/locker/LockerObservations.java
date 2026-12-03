package com.ifitbest.server.module.locker;

import java.io.IOException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PreDestroy;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

@Component
class LockerObservations {
    static final int FRESH_SECONDS = 45;
    private static final int RECORD_PAGE_SIZE = 10;
    private static final int MAX_RECORD_PAGES = 10;

    private final JdbcTemplate db;
    private final TransactionTemplate transaction;
    private final LockerGateway gateway;
    private final ObjectMapper json;
    private final Set<UUID> polling = ConcurrentHashMap.newKeySet();
    private final Set<UUID> pollingRecords = ConcurrentHashMap.newKeySet();
    private final java.util.concurrent.ExecutorService workers = Executors.newFixedThreadPool(4);

    LockerObservations(JdbcTemplate db, TransactionTemplate transaction, LockerGateway gateway, ObjectMapper json) {
        this.db = db;
        this.transaction = transaction;
        this.gateway = gateway;
        this.json = json;
    }

    @Scheduled(fixedDelayString = "${FITBEST_LOCKER_POLL_MS:10000}", initialDelayString = "${FITBEST_LOCKER_POLL_MS:10000}")
    void refresh() {
        schedule(polling, false);
    }

    @Scheduled(fixedDelayString = "${FITBEST_LOCKER_RECORD_POLL_MS:60000}", initialDelayString = "${FITBEST_LOCKER_RECORD_POLL_MS:60000}")
    void refreshDeviceRecords() {
        if (gateway.vendorProtocol()) schedule(pollingRecords, true);
    }

    private void schedule(Set<UUID> active, boolean withRecords) {
        if (!gateway.configured()) return;
        db.query("SELECT id,device_key FROM locker_cabinets ORDER BY id",
            (rs, row) -> new Cabinet(rs.getObject("id", UUID.class), rs.getString("device_key")))
            .forEach(cabinet -> {
                if (!active.add(cabinet.id())) return;
                workers.execute(() -> {
                    try {
                        if (withRecords) syncRecords(cabinet.id(), cabinet.device());
                        else refresh(cabinet.id(), cabinet.device());
                    } finally {
                        active.remove(cabinet.id());
                    }
                });
            });
    }

    @PreDestroy
    void stop() {
        workers.shutdownNow();
    }

    private record Cabinet(UUID id, String device) {}
    private record Read(JsonNode reply, JsonNode data, String error) {}
    record SyncResult(boolean connected, boolean boxes, boolean locks, boolean state, boolean records) {}
    record RecordsResult(int received, Integer nextPage, String error) {}

    boolean refresh(UUID cabinet, String device) {
        var result = observe(cabinet, device);
        return result.boxes() && (result.locks() || gateway.skipsLockTelemetry(device));
    }

    SyncResult sync(UUID cabinet, String device) {
        var result = observe(cabinet, device);
        boolean records = gateway.vendorProtocol() && syncRecords(cabinet, device);
        return new SyncResult(result.connected(), result.boxes(), result.locks(), result.state(), records);
    }

    private SyncResult observe(UUID cabinet, String device) {
        OffsetDateTime at = now();
        var boxReply = get(device, "/box/list", Map.of());
        boolean skipLockTelemetry = gateway.skipsLockTelemetry(device);
        var lockReply = skipLockTelemetry ? new Read(null, null, null) : get(device, "/lock/state", Map.of());
        var stateReply = gateway.vendorProtocol() ? get(device, "/cabinet/get/state", Map.of()) : new Read(null, null, null);
        var boxes = byLock(boxReply.data());
        var locks = byLock(lockReply.data());
        String deviceState = field(stateReply.data(), 100);
        boolean connected = boxReply.reply() != null || lockReply.reply() != null || stateReply.reply() != null;

        transaction.executeWithoutResult(status -> {
            int updated = db.update("""
                UPDATE locker_cabinets SET last_poll_at=?,
                  last_seen_at=CASE WHEN ? THEN ? ELSE last_seen_at END,
                  inventory_at=CASE WHEN ? THEN ? ELSE inventory_at END,inventory_error=?,
                  lock_state_at=CASE WHEN ? THEN NULL WHEN ? THEN ? ELSE lock_state_at END,lock_state_error=?,
                  device_state_at=CASE WHEN ? THEN ? ELSE device_state_at END,
                  device_state=CASE WHEN ? THEN ? ELSE device_state END,device_state_error=?
                WHERE id=? AND device_key=? AND (last_poll_at IS NULL OR last_poll_at<?)
                """, at, connected, at, boxes != null, at, missing(boxReply, boxes),
                skipLockTelemetry, locks != null, at, skipLockTelemetry ? null : missing(lockReply, locks), deviceState != null, at,
                deviceState != null, deviceState, stateReply.reply() == null && !gateway.vendorProtocol()
                    ? null : missing(stateReply, deviceState), cabinet, device, at);
            if (updated == 0) return;
            if (boxes != null) storeBoxes(cabinet, boxes, at, skipLockTelemetry);
            if (skipLockTelemetry) db.update("""
                UPDATE locker_compartments SET unlocked=NULL,door_closed=NULL,lock_observed_at=NULL
                WHERE cabinet_id=? AND (unlocked IS NOT NULL OR door_closed IS NOT NULL OR lock_observed_at IS NOT NULL)
                """,cabinet);
            if (locks != null) storeLocks(cabinet, locks, at);
        });
        return new SyncResult(connected, boxes != null, locks != null, deviceState != null, false);
    }

    private void storeBoxes(UUID cabinet, Map<Integer, JsonNode> boxes, OffsetDateTime at, boolean skipLockTelemetry) {
        db.update("""
            UPDATE locker_compartments SET present=false,vendor_state=NULL,vendor_occupied=NULL
            WHERE cabinet_id=?
            """, cabinet);
        boxes.forEach((number, box) -> {
            String state = field(box.path("state"), 40);
            JsonNode use = box.path("useUserId");
            Boolean occupied = use.isTextual() ? !use.asText().isBlank() : null;
            if (skipLockTelemetry && use.isNull()) occupied = false;
            String vendorId = field(box.path("boxId"), 120);
            String name = field(box.path("boxName"), 120);
            if (gateway.vendorProtocol()) {
                db.update("""
                    INSERT INTO locker_compartments(id,cabinet_id,lock_no,dedicated) VALUES(?,?,?,false)
                    ON CONFLICT (cabinet_id,lock_no) DO NOTHING
                    """, UUID.randomUUID(), cabinet, number);
            }
            db.update("""
                UPDATE locker_compartments SET present=true,vendor_box_id=?,vendor_box_name=?,
                  vendor_state=?,vendor_occupied=?,observed_at=? WHERE cabinet_id=? AND lock_no=?
                """, vendorId, name, state, occupied, at, cabinet, number);
        });
    }

    private void storeLocks(UUID cabinet, Map<Integer, JsonNode> locks, OffsetDateTime at) {
        db.update("""
            UPDATE locker_compartments SET unlocked=NULL,door_closed=NULL,lock_observed_at=?
            WHERE cabinet_id=?
            """, at, cabinet);
        locks.forEach((number, lock) -> db.update("""
            UPDATE locker_compartments SET unlocked=?,door_closed=? WHERE cabinet_id=? AND lock_no=?
            """, bool(lock, "unLock"), bool(lock, "doorClosed"), cabinet, number));
    }

    private boolean syncRecords(UUID cabinet, String device) {
        LocalDate day = db.queryForObject("""
            SELECT CASE WHEN c.records_at IS NOT NULL THEN (clock_timestamp() AT TIME ZONE g.timezone)::date END
            FROM locker_cabinets c JOIN gyms g ON g.id=c.gym_id WHERE c.id=?
            """, LocalDate.class, cabinet);
        return syncRecords(cabinet,device,day == null ? null : day.minusDays(1),day,0).error() == null;
    }

    RecordsResult syncRecords(UUID cabinet, String device, LocalDate start, LocalDate end, int firstPage) {
        Set<String> ids = new HashSet<>();
        String error = "记录超过本次同步范围";
        Integer next = firstPage + MAX_RECORD_PAGES;
        for (int page = firstPage; page < firstPage + MAX_RECORD_PAGES; page++) {
            var args = new LinkedHashMap<String,Object>();
            args.put("pageNO",Integer.toString(page));
            args.put("pageSize",Integer.toString(RECORD_PAGE_SIZE));
            if (start != null && end != null) {
                args.put("startTime",start.toString());
                args.put("endTime",end.toString());
            }
            var result = get(device, "/record/list", args);
            var data = result.data();
            if (data == null || !data.isArray()) {
                error = missing(result, null);
                next = null;
                break;
            }
            int count = ids.size();
            Boolean assigned = transaction.execute(status -> {
                var owner = db.queryForList("SELECT device_key FROM locker_cabinets WHERE id=? FOR UPDATE",String.class,cabinet);
                if (!owner.equals(java.util.List.of(device))) return false;
                for (JsonNode entry : data) {
                    String id = field(entry.path("recordId"), 120);
                    if (id != null && ids.add(id)) storeRecord(cabinet, id, entry);
                }
                return true;
            });
            if (!Boolean.TRUE.equals(assigned)) {
                return new RecordsResult(ids.size(),null,"柜机配置已变更，请重新同步");
            }
            if (ids.size() - count != data.size()) {
                error = "柜机返回重复或缺少记录编号";
                next = null;
                break;
            }
            if (data.size() < RECORD_PAGE_SIZE) {
                error = null;
                next = null;
                break;
            }
        }
        db.update("""
            UPDATE locker_cabinets SET records_at=CASE WHEN ? THEN clock_timestamp() ELSE records_at END,
              records_error=? WHERE id=? AND device_key=?
            """, error == null || !ids.isEmpty(), error, cabinet, device);
        return new RecordsResult(ids.size(),next,error);
    }

    private void storeRecord(UUID cabinet, String id, JsonNode entry) {
        db.update("""
            INSERT INTO locker_device_records(cabinet_id,record_id,vendor_box_id,lock_no,box_name,kind,
              verification,vendor_user_id,vendor_user_name,reported_time) VALUES(?,?,?,?,?,?,?,?,?,?)
            ON CONFLICT (cabinet_id,record_id) DO NOTHING
            """, cabinet, id, field(entry.path("boxId"), 120), lockId(entry), field(entry.path("boxName"), 120),
            field(entry.path("handleType"), 50), field(entry.path("verifyType"), 50), field(entry.path("userId"), 120),
            field(entry.path("userName"), 120), field(entry.path("handleTime"), 80));
    }

    private Read get(String device, String path, Map<String, Object> arguments) {
        JsonNode reply = gateway.request(device, UUID.randomUUID(), "GET", path, arguments, Instant.now().plusSeconds(3));
        if (reply == null) return new Read(null, null, "柜机查询无应答");
        if (!reply.path("code").isIntegralNumber()) return new Read(reply, null, "柜机回包缺少结果码");
        if (reply.path("code").asInt() != 0) {
            String message = reply.path("msg").asText();
            String error = message.contains("is not found") ? "当前固件未提供该接口" : "设备返回 " + reply.path("code").asText();
            return new Read(reply, null, error);
        }
        JsonNode data = reply.path("data");
        if (data.isTextual() && data.asText().stripLeading().startsWith("[")) {
            try {
                data = json.readTree(data.asText());
            } catch (IOException invalid) {
                return new Read(reply, null, "柜机回包数据格式有误");
            }
        }
        return new Read(reply, data, null);
    }

    private static Map<Integer, JsonNode> byLock(JsonNode data) {
        if (data == null || !data.isArray()) return null;
        var rows = new LinkedHashMap<Integer, JsonNode>();
        for (JsonNode row : data) {
            Integer lock = lockId(row);
            if (lock == null || rows.putIfAbsent(lock, row) != null) return null;
        }
        return rows;
    }

    private static String missing(Read result, Object parsed) {
        return parsed != null ? null : result.error() != null ? result.error() : "柜机回包数据格式有误";
    }

    private static Integer lockId(JsonNode row) {
        String id = row.path("lockId").asText();
        return id.matches("[1-9][0-9]{0,8}") ? Integer.parseInt(id) : null;
    }

    static String field(JsonNode value, int max) {
        if (value == null || value.isNull() || !value.isValueNode()) return null;
        String text = value.asText();
        return text.isBlank() || text.length() > max ? null : text;
    }

    static Boolean bool(JsonNode node, String property) {
        return node.path(property).isBoolean() ? node.path(property).booleanValue() : null;
    }

    private OffsetDateTime now() {
        return db.queryForObject("SELECT clock_timestamp()", OffsetDateTime.class);
    }
}
