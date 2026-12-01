package com.ifitbest.server.module.content;

import java.io.IOException;
import java.math.BigDecimal;
import java.net.URI;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.ifitbest.server.common.error.BizException;
import com.ifitbest.server.infra.persistence.AdminUser;
import com.ifitbest.server.module.admin.SystemAudit;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class EquipmentCatalog {
    public enum Kind {
        VOD, SCENIC, COACH, PROGRAM, COURSE;

        boolean video() { return this == VOD || this == SCENIC; }
    }

    public record Segment(String title, int seconds, BigDecimal speedKph, BigDecimal inclinePercent,
                          Map<String, BigDecimal> targets) {}
    public record Content(String title, String description, String machineType, UUID mediaId, UUID imageId,
                          List<String> tags, int sortOrder, Integer durationSeconds, BigDecimal referenceKph,
                          UUID coachId, List<Segment> segments) {}
    public record Entry(UUID id, Kind kind, long revision, String sourceKey, String sourceNote,
                        Content draft, Content published) {}
    public record Write(long revision, @NotNull Kind kind, @NotNull Content content) {}
    public record LegacyRow(UUID id, Kind kind, String sourceKey, String sourceNote, Content content) {}
    public record LegacyBatch(@NotEmpty @Size(max = 500) List<LegacyRow> rows, boolean preview) {}
    public record ImportResult(String sourceKey, String status, String message) {}
    public record Card(UUID id, Kind kind, String title, String description, String imageUrl,
                       String videoUrl, Integer durationSeconds, BigDecimal referenceKph,
                       String coach, List<String> tags, List<Segment> segments) {}
    public record MachineType(String code, String label, List<SegmentField> segmentFields) {}
    public record SegmentField(String key, String label, int min, int max, Integer precision, Integer defaultValue) {
        private boolean accepts(BigDecimal value) {
            return between(value, min, max) && (precision == null || value.stripTrailingZeros().scale() <= precision);
        }
    }

    private static final SegmentField SPEED = new SegmentField("speedKph", "速度（km/h）", 0, 25, null, 5);
    private static final SegmentField INCLINE = new SegmentField("inclinePercent", "坡度（%）", -10, 30, null, 0);
    private static final SegmentField PEDAL_CADENCE = new SegmentField("cadenceRpm", "踏频（rpm）", 0, 250, 0, null);
    private static final SegmentField STEP_CADENCE = new SegmentField("stepRateSpm", "步频（次/分钟）", 0, 300, 0, null);
    private static final SegmentField PACE = new SegmentField("paceSecondsPer500m", "配速（秒/500 米）", 1, 1800, 0, null);
    private static final SegmentField RESISTANCE = new SegmentField("resistanceLevel", "阻力档位", 0, 1000, 0, null);
    private static final SegmentField LOAD = new SegmentField("loadKg", "负重（kg）", 0, 1000, 1, null);

    private static List<SegmentField> segmentFields(String machineType) {
        return switch (machineType) {
            case "treadmill" -> List.of(SPEED, INCLINE);
            case "rower" -> List.of(new SegmentField("strokeRateSpm", "桨频（次/分钟）", 0, 120, 0, null), PACE);
            case "ski" -> List.of(new SegmentField("strokeRateSpm", "拉频（次/分钟）", 0, 120, 0, null), PACE);
            case "bike" -> List.of(PEDAL_CADENCE, new SegmentField("powerWatts", "功率（W）", 0, 3000, 0, null));
            case "spin", "upright" -> List.of(PEDAL_CADENCE, RESISTANCE);
            case "elliptical", "stair" -> List.of(STEP_CADENCE, RESISTANCE);
            case "sled" -> List.of(new SegmentField("distanceMeters", "距离（米）", 1, 10000, 1, null), LOAD);
            case "rep" -> List.of(new SegmentField("repetitions", "次数", 1, 1000, 0, null), LOAD);
            default -> List.of();
        };
    }

    private final JdbcTemplate db;
    private final ObjectMapper json;
    private final EquipmentMedia media;
    private final SystemAudit audit;

    public EquipmentCatalog(JdbcTemplate db, ObjectMapper json, EquipmentMedia media, SystemAudit audit) {
        this.db = db;
        this.json = json;
        this.media = media;
        this.audit = audit;
    }

    List<Entry> entries() { return entries(false); }

    List<MachineType> machineTypes() {
        return db.query("SELECT code::text, label FROM machine_type_dictionary WHERE selectable ORDER BY sort_order",
            (rs, row) -> new MachineType(rs.getString(1), rs.getString(2), segmentFields(rs.getString(1))));
    }

    @Transactional
    public Entry save(AdminUser actor, UUID id, Write input) {
        if (input.kind() == Kind.COURSE) throw BizException.badRequest("教练课程已退役，请使用训练程序或视频点播");
        List<Entry> entries = entries(true);
        Entry previous = search(entries, id);
        if (previous != null && (previous.revision() != input.revision() || previous.kind() != input.kind())) {
            throw BizException.conflict("内容已变更，请重新打开后编辑");
        }
        if (previous == null) {
            if (input.revision() != 0) throw BizException.notFound("内容不存在");
            if (archivedCourse(id)) throw BizException.conflict("标识属于已归档的教练课程");
        }
        validate(entries, input.kind(), input.content(), false);
        Entry next = new Entry(id, input.kind(), input.revision() + 1, previous == null ? null : previous.sourceKey(),
            previous == null ? null : previous.sourceNote(), input.content(), previous == null ? null : previous.published());
        replace(entries, previous, next);
        save(entries);
        audit(actor, "save-draft", id.toString(), Map.of("revision", next.revision()));
        return next;
    }

    @Transactional
    public Entry publish(AdminUser actor, UUID id, long revision, boolean release) {
        List<Entry> entries = entries(true);
        Entry entry = requireEntry(entries, id);
        if (revision != entry.revision()) throw BizException.conflict("内容已变更，请刷新后操作");
        if (release) {
            validate(entries, entry.kind(), entry.draft(), true);
        }
        Entry next = new Entry(id, entry.kind(), revision + 1, entry.sourceKey(), entry.sourceNote(),
            entry.draft(), release ? entry.draft() : null);
        replace(entries, entry, next);
        save(entries);
        audit(actor, release ? "publish" : "unpublish", id.toString(), Map.of("revision", next.revision()));
        return next;
    }

    @Transactional
    public List<ImportResult> importBatch(AdminUser actor, LegacyBatch batch) {
        List<Entry> entries = entries(!batch.preview());
        List<ImportResult> results = new ArrayList<>();
        int count = 0;
        for (LegacyRow row : batch.rows()) {
            if (row != null && row.kind() == Kind.COURSE) {
                results.add(new ImportResult(row.sourceKey(), "error", "教练课程已退役，旧课程保留归档，请按需人工重编为训练程序"));
                continue;
            }
            if (row == null || row.id() == null || row.kind() == null || row.sourceKey() == null
                || !row.sourceKey().matches("thinkfit:100:(vod|scenic|coach):[0-9]+")
                || !row.sourceKey().split(":")[2].equalsIgnoreCase(row.kind().name())
                || (row.sourceNote() != null && row.sourceNote().length() > 2000)
                || row.content() == null || (row.kind() != Kind.COACH && !"treadmill".equals(row.content().machineType()))) {
                results.add(new ImportResult(row == null ? null : row.sourceKey(), "error", "来源标识或跑步机适配无效"));
                continue;
            }
            Entry found = entries.stream().filter(entry -> row.sourceKey().equals(entry.sourceKey())).findFirst().orElse(null);
            if (found != null) {
                results.add(new ImportResult(row.sourceKey(), found.id().equals(row.id()) ? "skipped" : "error",
                    found.id().equals(row.id()) ? "已导入" : "来源已关联到其他记录"));
                continue;
            }
            if (search(entries, row.id()) != null || archivedCourse(row.id())) {
                results.add(new ImportResult(row.sourceKey(), "error", "记录标识已存在"));
                continue;
            }
            try {
                validate(entries, row.kind(), row.content(), false);
                if (row.kind() != Kind.COACH && !batch.preview() && row.content().mediaId() == null) {
                    throw BizException.badRequest("请先上传该条目的视频到阿里云 OSS");
                }
                entries.add(new Entry(row.id(), row.kind(), 1, row.sourceKey(), row.sourceNote(), row.content(), null));
                results.add(new ImportResult(row.sourceKey(), batch.preview() ? "ready" : "imported", ""));
                count++;
            } catch (BizException error) {
                results.add(new ImportResult(row.sourceKey(), "error", error.getMessage()));
            }
        }
        if (!batch.preview() && count > 0) {
            save(entries);
            audit(actor, "legacy-import", "thinkfit:100", Map.of("imported", count));
        }
        return results;
    }

    List<Card> cards(String machineType) {
        List<Entry> entries = entries();
        return entries.stream().filter(entry -> entry.published() != null
                && (entry.kind().video() || entry.kind() == Kind.PROGRAM))
            .filter(entry -> machineType.equals(entry.published().machineType()))
            .sorted(Comparator.<Entry>comparingInt(entry -> entry.published().sortOrder()).reversed()
                .thenComparing(entry -> entry.published().title()).thenComparing(Entry::id))
            .map(entry -> card(entries, entry)).toList();
    }

    URI publicMedia(UUID id, boolean image) {
        List<Entry> entries = entries();
        Entry entry = requireEntry(entries, id);
        Content content = entry.published();
        if (content == null) throw BizException.notFound("内容尚未发布");
        if (entry.kind() == Kind.PROGRAM) throw BizException.notFound("训练程序无媒体");
        UUID mediaId = image ? content.imageId() : (entry.kind().video() ? content.mediaId() : null);
        if (mediaId == null) throw BizException.notFound("媒体不存在");
        return media.playback(mediaId);
    }

    private Card card(List<Entry> entries, Entry entry) {
        Content content = entry.published();
        List<String> tags = content.tags() == null ? List.of() : content.tags();
        List<Segment> segments = content.segments() == null ? List.of() : content.segments();
        if (entry.kind() == Kind.PROGRAM) {
            return new Card(entry.id(), entry.kind(), content.title(), content.description(), null, null,
                (int) segmentLength(content), null, null, tags, segments);
        }
        Entry linkedCoach = search(entries, content.coachId());
        Content coach = linkedCoach == null ? null : linkedCoach.published();
        String base = "/api/v1/equipment-content/";
        String image = content.imageId() != null ? base + entry.id() + "/image" : null;
        return new Card(entry.id(), entry.kind(), content.title(), content.description(), image,
            base + entry.id() + "/video", content.durationSeconds(), content.referenceKph(),
            coach == null ? null : coach.title(), tags, segments);
    }

    private void validate(List<Entry> entries, Kind kind, Content content, boolean publishing) {
        if (content.title() == null || content.title().isBlank() || content.title().length() > 200
            || (content.description() != null && content.description().length() > 5000)) {
            throw BizException.badRequest("请填写标题，标题最长 200 字，简介最长 5000 字");
        }
        if (content.tags() != null && (content.tags().size() > 20 || content.tags().stream()
            .anyMatch(tag -> tag == null || tag.isBlank() || tag.length() > 40))) {
            throw BizException.badRequest("最多可填写 20 个标签，每个不超过 40 字");
        }
        if (kind == Kind.PROGRAM) {
            validateProgram(content, publishing);
            return;
        }
        if (content.imageId() != null && !media.ready(content.imageId()).contentType().startsWith("image/")) {
            throw BizException.badRequest("封面须为图片");
        }
        if (kind == Kind.COACH) return;
        validateMachineType(content.machineType());
        if (content.coachId() != null) {
            Entry coach = requireEntry(entries, content.coachId());
            if (coach.kind() != Kind.COACH) throw BizException.badRequest("请选择关联教练");
        }
        if (content.durationSeconds() != null && (content.durationSeconds() <= 0 || content.durationSeconds() > 21600)) {
            throw BizException.badRequest("视频时长应在 1 秒至 6 小时之间");
        }
        validateSegments(content);
        if (content.durationSeconds() != null && segmentLength(content) > content.durationSeconds()) {
            throw BizException.badRequest("分段总时长超出视频时长");
        }
        if (kind == Kind.SCENIC && "treadmill".equals(content.machineType()) && !positiveAtMost(content.referenceKph(), 25)) {
            throw BizException.badRequest("实景标定速度应大于 0 且不超过 25 km/h");
        }
        if (content.mediaId() != null && !EquipmentMedia.VIDEO.equals(media.ready(content.mediaId()).contentType())) {
            throw BizException.badRequest("视频须为 MP4");
        }
        if (publishing && (content.mediaId() == null || content.durationSeconds() == null || content.imageId() == null)) {
            throw BizException.badRequest("请上传视频和封面并填写时长后发布");
        }
    }

    private void validateMachineType(String machineType) {
        if (machineType == null || !Boolean.TRUE.equals(db.queryForObject(
            "SELECT EXISTS (SELECT 1 FROM machine_type_dictionary WHERE code::text = ?)", Boolean.class, machineType))) {
            throw BizException.badRequest("请选择器械类型");
        }
    }

    private void validateProgram(Content content, boolean publishing) {
        if (content.mediaId() != null || content.imageId() != null || content.coachId() != null
            || content.durationSeconds() != null || content.referenceKph() != null) {
            throw BizException.badRequest("训练程序只使用分段时长和目标");
        }
        validateMachineType(content.machineType());
        validateSegments(content);
        long duration = segmentLength(content);
        if (publishing && duration == 0) throw BizException.badRequest("请至少配置一个训练分段后发布");
        if (duration > 21600) throw BizException.badRequest("训练程序总时长不能超过 6 小时");
        if (duration > 0 && !"treadmill".equals(content.machineType()) && content.segments().stream()
            .anyMatch(segment -> segment.speedKph() != null || segment.inclinePercent() != null)) {
            throw BizException.badRequest("分段包含不适用于该器械的训练目标");
        }
    }

    static void validateSegments(Content content) {
        if (content.segments() == null) return;
        if (content.segments().size() > 200) throw BizException.badRequest("分段最多 200 段");
        List<SegmentField> fields = segmentFields(content.machineType());
        for (Segment segment : content.segments()) {
            if (segment == null || segment.title() == null || segment.title().isBlank() || segment.title().length() > 120
                || segment.seconds() <= 0 || segment.seconds() > 21600) {
                throw BizException.badRequest("请检查分段名称和时长");
            }
            Map<String, BigDecimal> targets = segment.targets() == null ? Map.of() : segment.targets();
            if ("treadmill".equals(content.machineType())) {
                if (!targets.isEmpty() || !SPEED.accepts(segment.speedKph()) || !INCLINE.accepts(segment.inclinePercent())) {
                    throw BizException.badRequest("请检查跑步机分段速度和坡度");
                }
                continue;
            }
            for (var target : targets.entrySet()) {
                SegmentField field = fields.stream().filter(candidate -> candidate.key().equals(target.getKey())).findFirst()
                    .orElseThrow(() -> BizException.badRequest("分段包含不适用于该器械的训练目标"));
                if (!field.accepts(target.getValue())) {
                    throw BizException.badRequest("请检查分段的" + field.label());
                }
            }
        }
    }

    private static long segmentLength(Content content) {
        return content.segments() == null ? 0 : content.segments().stream().mapToLong(Segment::seconds).sum();
    }

    private static boolean between(BigDecimal value, int min, int max) {
        return value != null && value.compareTo(BigDecimal.valueOf(min)) >= 0 && value.compareTo(BigDecimal.valueOf(max)) <= 0;
    }

    private static boolean positiveAtMost(BigDecimal value, int max) {
        return between(value, 0, max) && value.signum() > 0;
    }

    private List<Entry> entries(boolean lock) {
        String raw = db.queryForObject("SELECT entries::text FROM equipment_catalog WHERE id = 1" + (lock ? " FOR UPDATE" : ""), String.class);
        try {
            return json.readValue(raw, new TypeReference<ArrayList<Entry>>() {});
        } catch (IOException failure) {
            throw new IllegalStateException("无法读取器械内容", failure);
        }
    }

    private boolean archivedCourse(UUID id) {
        return Boolean.TRUE.equals(db.queryForObject(
            "SELECT EXISTS (SELECT 1 FROM equipment_course_archive WHERE id = ?)", Boolean.class, id));
    }

    private void save(List<Entry> entries) {
        db.update("UPDATE equipment_catalog SET entries = CAST(? AS jsonb) WHERE id = 1", json.valueToTree(entries).toString());
    }

    private static Entry search(List<Entry> entries, UUID id) {
        return entries.stream().filter(entry -> entry.id().equals(id)).findFirst().orElse(null);
    }

    private static Entry requireEntry(List<Entry> entries, UUID id) {
        Entry entry = search(entries, id);
        if (entry == null) throw BizException.notFound("器械内容不存在，请检查引用");
        return entry;
    }

    private static void replace(List<Entry> entries, Entry previous, Entry next) {
        if (previous == null) entries.add(next);
        else entries.set(entries.indexOf(previous), next);
    }

    private void audit(AdminUser actor, String action, String id, Map<String, Object> changes) {
        audit.record(actor, null, null, "equipment-content." + action, "equipment-content", id, changes);
    }
}
