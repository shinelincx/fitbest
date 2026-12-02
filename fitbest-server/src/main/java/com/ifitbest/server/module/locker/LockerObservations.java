package com.ifitbest.server.module.locker;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import jakarta.annotation.PreDestroy;

import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

@Component
class LockerObservations {
    static final int FRESH_SECONDS = 45;
    private final JdbcTemplate db;
    private final TransactionTemplate transaction;
    private final LockerGateway gateway;
    private final Set<UUID> polling = ConcurrentHashMap.newKeySet();
    private final java.util.concurrent.ExecutorService workers = Executors.newFixedThreadPool(4);

    LockerObservations(JdbcTemplate db, TransactionTemplate transaction, LockerGateway gateway) {
        this.db = db;
        this.transaction = transaction;
        this.gateway = gateway;
    }

    @Scheduled(fixedDelayString = "${FITBEST_LOCKER_POLL_MS:10000}", initialDelayString = "${FITBEST_LOCKER_POLL_MS:10000}")
    void refresh() {
        if (!gateway.configured()) return;
        db.query("SELECT id,device_key FROM locker_cabinets ORDER BY id",
            (rs, row) -> new Cabinet(rs.getObject("id", UUID.class), rs.getString("device_key")))
            .forEach(cabinet -> {
                if (!polling.add(cabinet.id())) return;
                workers.execute(() -> {
                    try {
                        refresh(cabinet.id(), cabinet.device());
                    } finally {
                        polling.remove(cabinet.id());
                    }
                });
            });
    }

    @PreDestroy
    void stop() {
        workers.shutdownNow();
    }

    private record Cabinet(UUID id, String device) {}

    boolean refresh(UUID cabinet, String device) {
        OffsetDateTime observed = db.queryForObject("SELECT clock_timestamp()", OffsetDateTime.class);
        var boxes = get(device, "/box/list", Instant.now().plusSeconds(3));
        var locks = get(device, "/lock/state", Instant.now().plusSeconds(3));
        if (boxes == null || locks == null) return false;

        transaction.executeWithoutResult(status -> {
            int updated = db.update("""
                UPDATE locker_cabinets SET last_seen_at=? WHERE id=? AND (last_seen_at IS NULL OR last_seen_at<?)
                """, observed, cabinet, observed);
            if (updated == 0) return;
            db.update("""
                UPDATE locker_compartments SET vendor_state=NULL,vendor_occupied=NULL,unlocked=NULL,door_closed=NULL,
                  observed_at=? WHERE cabinet_id=?
                """, observed, cabinet);
            boxes.forEach((number, box) -> {
                JsonNode lock = locks.get(number);
                if (lock == null || !box.path("state").isValueNode()) return;
                String state = box.path("state").asText();
                if (state.length() > 40 || state.isBlank()) return;
                JsonNode use = box.path("useUserId");
                Boolean occupied = use.isTextual() ? !use.asText().isBlank() : null;
                db.update("""
                    UPDATE locker_compartments SET vendor_state=?,vendor_occupied=?,unlocked=?,door_closed=?
                    WHERE cabinet_id=? AND lock_no=?
                    """, state, occupied, bool(lock, "unLock"), bool(lock, "doorClosed"), cabinet, number);
            });
        });
        return true;
    }

    private Map<Integer, JsonNode> get(String device, String path, Instant deadline) {
        JsonNode reply = gateway.request(device, UUID.randomUUID(), "GET", path, Map.of(), deadline);
        if (reply == null || !reply.path("code").isIntegralNumber() || reply.path("code").asInt() != 0
                || !reply.path("data").isArray()) return null;
        Map<Integer, JsonNode> data = new HashMap<>();
        for (JsonNode box : reply.path("data")) {
            String id = box.path("lockId").asText();
            if (!id.matches("[1-9][0-9]{0,8}") || data.putIfAbsent(Integer.parseInt(id), box) != null) return null;
        }
        return data;
    }

    static Boolean bool(JsonNode node, String property) {
        return node.path(property).isBoolean() ? node.path(property).booleanValue() : null;
    }
}
