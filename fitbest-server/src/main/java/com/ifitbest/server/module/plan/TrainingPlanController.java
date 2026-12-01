package com.ifitbest.server.module.plan;

import java.nio.charset.StandardCharsets;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.ifitbest.server.common.auth.Authed;
import com.ifitbest.server.common.auth.CurrentUser;
import com.ifitbest.server.common.error.BizException;

@Authed
@RestController
@RequestMapping("/api/v1/training-plan")
public class TrainingPlanController {
    private static final int MAX_STATE_BYTES = 12 * 1024 * 1024;
    private final JdbcTemplate jdbc;
    private final ObjectMapper json;

    public TrainingPlanController(JdbcTemplate jdbc, ObjectMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    public record Document(JsonNode state, long rev) {}
    public record Edit(Long baseRev, JsonNode state) {}
    public record Revision(long rev) {}

    @GetMapping
    public Document read(@CurrentUser UUID userId) {
        return jdbc.query("SELECT revision, state::text FROM training_plan_state WHERE user_id = ?", rows -> {
            if (!rows.next()) return new Document(null, 0);
            try {
                return new Document(json.readTree(rows.getString(2)), rows.getLong(1));
            } catch (JsonProcessingException e) {
                throw new IllegalStateException("Invalid persisted training plan", e);
            }
        }, userId);
    }

    @GetMapping("/revision")
    public Revision revision(@CurrentUser UUID userId) {
        return jdbc.query("SELECT revision FROM training_plan_state WHERE user_id = ?",
            rows -> { return new Revision(rows.next() ? rows.getLong(1) : 0); }, userId);
    }

    @PutMapping
    public ResponseEntity<Document> write(@CurrentUser UUID userId, @RequestBody Edit edit) {
        if (edit.baseRev() == null || edit.baseRev() < 0 || edit.baseRev() == Long.MAX_VALUE || !(edit.state() instanceof ObjectNode input)
            || !input.path("routines").isArray() || !input.path("workouts").isArray()
            || !input.path("customEx").isArray()) {
            throw BizException.badRequest("训练计划数据或修订号有误");
        }
        ObjectNode state = input.deepCopy();
        state.remove("active");
        long revision = edit.baseRev() + 1;
        state.put("_rev", revision);
        String encoded = state.toString();
        if (encoded.getBytes(StandardCharsets.UTF_8).length > MAX_STATE_BYTES) {
            throw new BizException(413, "训练计划数据过大");
        }
        int changed = edit.baseRev() == 0
            ? jdbc.update("""
                INSERT INTO training_plan_state (user_id, revision, state) VALUES (?, 1, CAST(? AS jsonb))
                ON CONFLICT (user_id) DO NOTHING
                """, userId, encoded)
            : jdbc.update("""
                UPDATE training_plan_state SET state = CAST(? AS jsonb), revision = revision + 1
                WHERE user_id = ? AND revision = ?
                """, encoded, userId, edit.baseRev());
        if (changed == 0) return ResponseEntity.status(HttpStatus.CONFLICT).body(read(userId));
        return ResponseEntity.ok(new Document(state, revision));
    }
}
