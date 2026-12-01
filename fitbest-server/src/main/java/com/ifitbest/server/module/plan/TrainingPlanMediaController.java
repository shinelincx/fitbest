package com.ifitbest.server.module.plan;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Base64;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.ifitbest.server.common.auth.Authed;
import com.ifitbest.server.common.auth.CurrentUser;
import com.ifitbest.server.common.error.BizException;

@Authed
@RestController
@RequestMapping("/api/v1/training-plan/media")
public class TrainingPlanMediaController {
    private static final int MB = 1024 * 1024;
    private static final int PART_SIZE = MB / 2;
    private static final int QUOTA_MB = 200;
    private static final Map<String, Integer> SIZE_LIMITS = Map.of(
        "image/jpeg", 2 * MB, "image/png", 2 * MB, "image/webp", 2 * MB, "image/gif", 8 * MB,
        "video/mp4", 40 * MB, "video/quicktime", 40 * MB, "video/webm", 40 * MB);
    private final JdbcTemplate jdbc;

    public TrainingPlanMediaController(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record Hashes(List<String> hashes) {}
    public record Part(String data) {}
    public record Header(String mime, int size) {}
    public record Asset(String mime, int size, boolean complete) {
        int parts() { return (size + PART_SIZE - 1) / PART_SIZE; }
    }

    @PostMapping("/missing")
    public Map<String, Object> missing(@CurrentUser UUID user, @RequestBody Hashes body) {
        if (body.hashes() == null || body.hashes().size() > 200
            || body.hashes().stream().anyMatch(hash -> !validHash(hash))) {
            throw BizException.badRequest("媒体标识无效");
        }
        var present = new HashSet<>(jdbc.queryForList(
            "SELECT hash FROM training_plan_media WHERE user_id = ? AND complete", String.class, user));
        double usage = used(user) / (double) MB;
        return Map.of("missing", body.hashes().stream().filter(hash -> !present.contains(hash)).toList(),
            "usage", Map.of("usedMB", usage, "quotaMB", QUOTA_MB));
    }

    @PutMapping("/{hash}")
    @Transactional
    public Asset begin(@CurrentUser UUID user, @PathVariable String hash, @RequestBody Header body) {
        requireHash(hash);
        Integer limit = body.mime() == null ? null : SIZE_LIMITS.get(body.mime());
        if (limit == null) throw new BizException(415, "媒体格式无效");
        if (body.size() < 1 || body.size() > limit) throw new BizException(413, "媒体文件过大");
        jdbc.queryForObject("SELECT id FROM users WHERE id = ? FOR UPDATE", UUID.class, user);
        Asset previous = find(user, hash, false);
        if (previous != null) {
            if (previous.size() != body.size() || !previous.mime().equals(body.mime())) {
                throw BizException.conflict("同一媒体标识的格式或大小不一致");
            }
            return previous;
        }
        if (used(user) + body.size() > (long) QUOTA_MB * MB) throw new BizException(413, "媒体空间已满");
        jdbc.update("INSERT INTO training_plan_media (user_id, hash, mime, size) VALUES (?, ?, ?, ?)",
            user, hash, body.mime(), body.size());
        return new Asset(body.mime(), body.size(), false);
    }

    @PutMapping("/{hash}/{part}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void writePart(@CurrentUser UUID user, @PathVariable String hash, @PathVariable int part,
                          @RequestBody Part body) {
        Asset asset = find(user, hash, true);
        if (asset == null) throw BizException.notFound("媒体不存在");
        if (part < 0 || part >= asset.parts() || body.data() == null || body.data().length() > (PART_SIZE + 2) / 3 * 4) {
            throw BizException.badRequest("媒体分片无效");
        }
        byte[] bytes;
        try {
            bytes = Base64.getDecoder().decode(body.data());
        } catch (IllegalArgumentException e) {
            throw BizException.badRequest("媒体分片无效");
        }
        if (bytes.length != Math.min(PART_SIZE, asset.size() - part * PART_SIZE)) {
            throw BizException.badRequest("媒体分片长度有误");
        }
        if (!asset.complete()) jdbc.update("""
            INSERT INTO training_plan_media_part (user_id, hash, part, bytes) VALUES (?, ?, ?, ?)
            ON CONFLICT (user_id, hash, part) DO UPDATE SET bytes = EXCLUDED.bytes
            """, user, hash, part, bytes);
    }

    @PostMapping("/{hash}/complete")
    @Transactional
    public Map<String, Boolean> finish(@CurrentUser UUID user, @PathVariable String hash) {
        Asset asset = find(user, hash, true);
        if (asset == null) throw BizException.notFound("媒体不存在");
        if (asset.complete()) return Map.of("existed", true);
        MessageDigest digest = sha256();
        int parts = jdbc.query("""
            SELECT bytes FROM training_plan_media_part WHERE user_id = ? AND hash = ? ORDER BY part
            """, rows -> {
                int count = 0;
                while (rows.next()) { digest.update(rows.getBytes(1)); count++; }
                return count;
            }, user, hash);
        if (parts != asset.parts() || !HexFormat.of().formatHex(digest.digest()).equals(hash)) {
            throw BizException.badRequest("媒体分片不完整或校验失败");
        }
        jdbc.update("UPDATE training_plan_media SET complete = true WHERE user_id = ? AND hash = ?", user, hash);
        return Map.of("existed", false);
    }

    @GetMapping("/{hash}")
    public Asset read(@CurrentUser UUID user, @PathVariable String hash) {
        Asset asset = find(user, hash, false);
        if (asset == null || !asset.complete()) throw BizException.notFound("媒体不存在");
        return asset;
    }

    @GetMapping("/{hash}/{part}")
    public Part readPart(@CurrentUser UUID user, @PathVariable String hash, @PathVariable int part) {
        requireHash(hash);
        return jdbc.query("""
            SELECT p.bytes FROM training_plan_media_part p JOIN training_plan_media m USING (user_id, hash)
            WHERE p.user_id = ? AND p.hash = ? AND p.part = ? AND m.complete
            """, rows -> {
                if (!rows.next()) throw BizException.notFound("媒体不存在");
                return new Part(Base64.getEncoder().encodeToString(rows.getBytes(1)));
            }, user, hash, part);
    }

    private Asset find(UUID user, String hash, boolean lock) {
        requireHash(hash);
        String sql = "SELECT mime, size, complete FROM training_plan_media WHERE user_id = ? AND hash = ?";
        return jdbc.query(lock ? sql + " FOR UPDATE" : sql, rows ->
            rows.next() ? new Asset(rows.getString(1), rows.getInt(2), rows.getBoolean(3)) : null, user, hash);
    }

    private long used(UUID user) {
        return jdbc.queryForObject("SELECT COALESCE(SUM(size), 0) FROM training_plan_media WHERE user_id = ?", Long.class, user);
    }

    private static boolean validHash(String hash) { return hash != null && hash.matches("[0-9a-f]{64}"); }

    private static void requireHash(String hash) {
        if (!validHash(hash)) throw BizException.badRequest("媒体标识无效");
    }

    private static MessageDigest sha256() {
        try {
            return MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
