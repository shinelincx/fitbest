package com.ifitbest.server.module.plan;

import java.io.IOException;
import java.math.BigDecimal;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Consumer;
import java.util.regex.Pattern;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.ifitbest.server.common.auth.AuthedAdmin;
import com.ifitbest.server.common.auth.CurrentAdmin;
import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import com.ifitbest.server.common.error.BizException;
import com.ifitbest.server.infra.persistence.AdminUser;
import com.ifitbest.server.module.admin.SystemAdminService;
import com.ifitbest.server.module.admin.SystemAudit;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
public class PlatformTrainingContentController {
    private static final String ADMIN = "/api/v1/admin/system/training-content";
    private static final Pattern UUID = Pattern.compile("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}");
    private static final String OFFICIAL = "official-";
    private final JdbcTemplate jdbc;
    private final ObjectMapper json;
    private final SystemAdminService accounts;
    private final SystemAudit audit;
    private final Builtins builtins;

    public PlatformTrainingContentController(JdbcTemplate jdbc, ObjectMapper json, SystemAdminService accounts, SystemAudit audit)
            throws IOException {
        this.jdbc = jdbc;
        this.json = json;
        this.accounts = accounts;
        this.audit = audit;
        try (var stream = new ClassPathResource("platform-training-builtin.json").getInputStream()) {
            builtins = json.readValue(stream, Builtins.class);
        }
    }

    public record Builtins(Set<String> ids, Set<String> bodyParts, Set<String> equipment, Set<String> muscles) {}
    public record Entry(String id, long revision, JsonNode draft, JsonNode published, boolean active) {}
    public record Published(String id, JsonNode data, boolean active) {}
    public record Snapshot(List<Published> plans, List<Published> exercises) {}
    public record Draft(Long revision, JsonNode data) {}
    public record Publication(Long revision, Boolean active) {}
    public record Exercise(String name, String bodyPart, String equipment, String primaryMuscle, String description) {}
    public record Plan(String name, String description, List<Block> blocks) {}
    public record Block(String name, List<Integer> days, List<Target> exercises) {}
    public record Target(String id, Integer sets, Integer reps, BigDecimal kg, Integer seconds) {}

    @GetMapping("/api/v1/training-content")
    public ResponseEntity<Snapshot> browse() {
        var plans = new java.util.ArrayList<Published>();
        var exercises = new java.util.ArrayList<Published>();
        jdbc.query("""
            SELECT kind, id, published::text, active FROM platform_training_content
            WHERE active OR (kind = 'exercise' AND id LIKE 'official-%' AND published IS NOT NULL)
            ORDER BY id
            """, rows -> {
                var item = new Published(rows.getString(2), read(rows.getString(3)), rows.getBoolean(4));
                (rows.getString(1).equals("plan") ? plans : exercises).add(item);
            });
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(new Snapshot(plans, exercises));
    }

    @AuthedAdmin
    @GetMapping(ADMIN + "/{kind}")
    public ResponseEntity<List<Entry>> list(@CurrentAdmin AdminPayload payload, @PathVariable String kind) {
        platform(payload);
        requireKind(kind);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(jdbc.query("""
            SELECT id, revision, draft::text, published::text, active FROM platform_training_content
            WHERE kind = ? ORDER BY id
            """, entries(), kind));
    }

    @AuthedAdmin
    @Transactional
    @PutMapping(ADMIN + "/{kind}/{id}")
    public Entry save(@CurrentAdmin AdminPayload payload, @PathVariable String kind, @PathVariable String id,
                      @RequestBody Draft input) {
        AdminUser actor = platform(payload);
        validateId(kind, id);
        if (input.revision() == null || input.revision() < 0) throw BizException.badRequest("修订号无效");
        var normalized = normalize(kind, input.data(), false);
        if (kind.equals("exercise") && newExerciseId(id) && input.revision() > 0) {
            var current = find(kind, id, true);
            if (current.revision() == input.revision() && current.published() != null) {
                for (String field : List.of("bodyPart", "equipment", "primaryMuscle")) {
                    if (!current.published().path(field).equals(normalized.path(field))) {
                        throw BizException.badRequest("已发布动作的训练分类不可更改");
                    }
                }
            }
        }
        var data = normalized.toString();
        int changed = input.revision() == 0
            ? jdbc.update("""
                INSERT INTO platform_training_content (kind, id, revision, draft)
                VALUES (?, ?, 1, CAST(? AS jsonb)) ON CONFLICT (kind, id) DO NOTHING
                """, kind, id, data)
            : jdbc.update("""
                UPDATE platform_training_content SET draft = CAST(? AS jsonb), revision = revision + 1
                WHERE kind = ? AND id = ? AND revision = ?
                """, data, kind, id, input.revision());
        if (changed != 1) throw new BizException(409, "内容已更新，请重新加载后编辑");
        record(actor, "save", kind, id);
        return find(kind, id, false);
    }

    @AuthedAdmin
    @Transactional
    @PostMapping(ADMIN + "/{kind}/{id}/publication")
    public Entry publish(@CurrentAdmin AdminPayload payload, @PathVariable String kind, @PathVariable String id,
                         @RequestBody Publication input) {
        AdminUser actor = platform(payload);
        validateId(kind, id);
        if (input.revision() == null || input.active() == null) throw BizException.badRequest("缺少发布状态或修订号");
        Entry current = find(kind, id, true);
        if (current.revision() != input.revision()) throw new BizException(409, "内容已更新，请重新加载后操作");
        if (input.active()) {
            var data = normalize(kind, current.draft(), true).toString();
            jdbc.update("""
                UPDATE platform_training_content SET published = CAST(? AS jsonb), active = TRUE, revision = revision + 1
                WHERE kind = ? AND id = ?
                """, data, kind, id);
        } else {
            if (!current.active()) return current;
            jdbc.update("""
                UPDATE platform_training_content SET active = FALSE, revision = revision + 1 WHERE kind = ? AND id = ?
                """, kind, id);
        }
        record(actor, input.active() ? "publish" : "unpublish", kind, id);
        return find(kind, id, false);
    }

    private Entry find(String kind, String id, boolean lock) {
        return jdbc.query("""
            SELECT id, revision, draft::text, published::text, active FROM platform_training_content
            WHERE kind = ? AND id = ?
            """ + (lock ? " FOR UPDATE" : ""), entries(), kind, id).stream().findFirst()
            .orElseThrow(() -> BizException.notFound("找不到这条训练内容"));
    }

    private RowMapper<Entry> entries() {
        return (rows, index) -> new Entry(rows.getString(1), rows.getLong(2), read(rows.getString(3)),
            read(rows.getString(4)), rows.getBoolean(5));
    }

    private JsonNode read(String value) {
        try {
            return value == null ? null : json.readTree(value);
        } catch (IOException e) {
            throw new IllegalStateException("Invalid stored training content", e);
        }
    }

    private AdminUser platform(AdminPayload payload) {
        AdminUser actor = accounts.current(payload);
        SystemAdminService.requirePlatform(actor);
        return actor;
    }

    private void record(AdminUser actor, String operation, String kind, String id) {
        audit.record(actor, actor.getOrgId(), null, "platform_training_" + operation, "platform_training_" + kind,
            id, Map.of("kind", kind));
    }

    private static void requireKind(String kind) {
        if (!kind.equals("plan") && !kind.equals("exercise")) throw BizException.notFound("找不到内容类型");
    }

    private void validateId(String kind, String id) {
        requireKind(kind);
        boolean valid = kind.equals("plan") ? UUID.matcher(id).matches() : builtins.ids().contains(id) || newExerciseId(id);
        if (!valid) throw BizException.badRequest("内容编号无效");
    }

    private static boolean newExerciseId(String id) {
        return id != null && id.startsWith(OFFICIAL) && UUID.matcher(id.substring(OFFICIAL.length())).matches();
    }

    private <T> T input(JsonNode data, Class<T> type) {
        if (data == null || !data.isObject()) throw BizException.badRequest("请填写内容");
        try {
            return json.convertValue(data, type);
        } catch (IllegalArgumentException e) {
            throw BizException.badRequest("内容格式无效");
        }
    }

    private JsonNode normalize(String kind, JsonNode data, boolean publishing) {
        if (kind.equals("exercise")) {
            Exercise item = input(data, Exercise.class);
            if (item.bodyPart() == null || !builtins.bodyParts().contains(item.bodyPart())
                || item.equipment() == null || !builtins.equipment().contains(item.equipment())) {
                throw BizException.badRequest("请选择有效的训练部位和器械");
            }
            String muscle = text(item.primaryMuscle(), 32, "主要肌肉");
            if (!muscle.isEmpty() && !builtins.muscles().contains(muscle)) throw BizException.badRequest("请选择有效的主要肌肉");
            return json.valueToTree(new Exercise(required(item.name(), 100, "动作名称"), item.bodyPart(),
                item.equipment(), muscle, text(item.description(), 2500, "动作说明")));
        }

        Plan item = input(data, Plan.class);
        if (item.blocks() == null || item.blocks().isEmpty() || item.blocks().size() > 16) {
            throw BizException.badRequest("计划需包含 1 至 16 个训练模板");
        }
        Set<String> official = new HashSet<>();
        boolean needsOfficial = item.blocks().stream().filter(block -> block != null && block.exercises() != null)
            .flatMap(block -> block.exercises().stream()).anyMatch(target -> target != null && newExerciseId(target.id()));
        if (needsOfficial) {
            official.addAll(jdbc.queryForList("""
                SELECT id FROM platform_training_content WHERE kind = 'exercise' AND id LIKE 'official-%'
                    AND (NOT ? OR active)
                """, String.class, publishing));
        }
        Consumer<String> requireExercise = id -> {
            if (id == null || (!builtins.ids().contains(id) && !official.contains(id))) {
                throw BizException.badRequest("计划包含不可用的动作，请检查动作库");
            }
        };
        var blocks = item.blocks().stream().map(block -> normalizeBlock(block, requireExercise)).toList();
        return json.valueToTree(new Plan(required(item.name(), 100, "计划名称"), text(item.description(), 2500, "计划说明"), blocks));
    }

    private static Block normalizeBlock(Block block, Consumer<String> requireExercise) {
        if (block == null || block.days() == null || block.days().size() > 7
            || block.days().stream().anyMatch(day -> day == null || day < 0 || day > 6)
            || block.exercises() == null || block.exercises().isEmpty() || block.exercises().size() > 40) {
            throw BizException.badRequest("请选择有效的训练日，并为每个训练模板添加 1 至 40 个动作");
        }
        var targets = block.exercises().stream().map(target -> {
            if (target == null || !between(target.sets(), 1, 30)
                || (target.seconds() == null ? !between(target.reps(), 1, 1000) : !between(target.seconds(), 1, 14400))
                || (target.kg() != null && (target.kg().signum() < 0 || target.kg().compareTo(BigDecimal.valueOf(3000)) > 0))) {
                throw BizException.badRequest("请输入有效的组数、次数、时长和重量");
            }
            requireExercise.accept(target.id());
            return new Target(target.id(), target.sets(), target.seconds() == null ? target.reps() : null,
                target.kg() == null ? BigDecimal.ZERO : target.kg(), target.seconds());
        }).toList();
        return new Block(required(block.name(), 100, "训练模板名称"), block.days().stream().distinct().sorted().toList(), targets);
    }

    private static boolean between(Integer value, int min, int max) {
        return value != null && value >= min && value <= max;
    }

    private static String required(String value, int max, String label) {
        String normalized = text(value, max, label);
        if (normalized.isBlank()) throw BizException.badRequest("请填写" + label);
        return normalized;
    }

    private static String text(String value, int max, String label) {
        String normalized = value == null ? "" : value.trim();
        if (normalized.length() > max || normalized.indexOf(0) >= 0) {
            throw BizException.badRequest(label + "格式无效或长度超过 " + max + " 字符");
        }
        return normalized;
    }
}
