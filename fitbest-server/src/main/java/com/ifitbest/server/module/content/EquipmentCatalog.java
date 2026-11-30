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
    public enum Kind { VOD, SCENIC, COACH, COURSE }

    public record Segment(String title, int seconds, BigDecimal speedKph, BigDecimal inclinePercent) {}
    public record Content(String title, String description, String machineType, UUID mediaId, UUID imageId,
                          String imageUrl, List<String> tags, int sortOrder, Integer durationSeconds, BigDecimal referenceKph,
                          UUID videoId, UUID coachId, List<Segment> segments) {}
    public record Entry(UUID id, Kind kind, long revision, String sourceKey, String sourceNote,
                        Content draft, Content published) {}
    public record Write(long revision, @NotNull Kind kind, @NotNull Content content) {}
    public record LegacyRow(UUID id, Kind kind, String sourceKey, String sourceNote, Content content) {}
    public record LegacyBatch(@NotEmpty @Size(max = 500) List<LegacyRow> rows, boolean preview) {}
    public record ImportResult(String sourceKey, String status, String message) {}
    public record Card(UUID id, Kind kind, String title, String description, String imageUrl,
                       String videoUrl, Integer durationSeconds, BigDecimal referenceKph,
                       String coach, List<String> tags, List<Segment> segments) {}
    public record MachineType(String code, String label) {}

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
            (rs, row) -> new MachineType(rs.getString(1), rs.getString(2)));
    }

    @Transactional
    public Entry save(AdminUser actor, UUID id, Write input) {
        List<Entry> entries = entries(true);
        Entry previous = search(entries, id);
        if (previous != null && (previous.revision() != input.revision() || previous.kind() != input.kind())) {
            throw BizException.conflict("内容已变更，请重新打开后编辑");
        }
        if (previous == null && input.revision() != 0) throw BizException.notFound("内容不存在");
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
        } else if (entries.stream().filter(other -> other.kind() == Kind.COURSE && other.published() != null)
            .anyMatch(other -> id.equals(other.published().videoId()) || id.equals(other.published().coachId()))) {
            throw BizException.conflict("请先下架引用该内容的教练课程");
        }
        if (release && entry.kind() == Kind.VOD && entries.stream()
            .filter(other -> other.kind() == Kind.COURSE && other.published() != null)
            .map(Entry::published).filter(course -> id.equals(course.videoId()))
            .anyMatch(course -> !entry.draft().machineType().equals(course.machineType())
                || segmentLength(course) > entry.draft().durationSeconds())) {
            throw BizException.conflict("新视频与已发布课程的器械或分段不匹配，请先下架相关课程");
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
            if (row == null || row.id() == null || row.kind() == null || row.sourceKey() == null
                || !row.sourceKey().matches("thinkfit:100:(vod|scenic|coach|course):[0-9]+")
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
            if (search(entries, row.id()) != null) {
                results.add(new ImportResult(row.sourceKey(), "error", "记录标识已存在"));
                continue;
            }
            try {
                validate(entries, row.kind(), row.content(), false);
                if ((row.kind() == Kind.VOD || row.kind() == Kind.SCENIC) && !batch.preview()
                    && row.content().mediaId() == null) throw BizException.badRequest("请先复制源视频到对象存储");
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
        return entries.stream().filter(entry -> entry.published() != null && entry.kind() != Kind.COACH)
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
        if (entry.kind() == Kind.COURSE && !image) content = requireEntry(entries, content.videoId()).published();
        UUID mediaId = content == null ? null : (image ? content.imageId() : content.mediaId());
        if (mediaId == null) throw BizException.notFound("媒体不存在");
        return media.playback(mediaId);
    }

    private Card card(List<Entry> entries, Entry entry) {
        Content content = entry.published();
        Content video = entry.kind() == Kind.COURSE ? requireEntry(entries, content.videoId()).published() : content;
        Entry linkedCoach = search(entries, content.coachId());
        Content coach = linkedCoach == null ? null : linkedCoach.published();
        String base = "/api/v1/equipment-content/";
        String image = content.imageId() != null ? base + entry.id() + "/image" : content.imageUrl();
        if (image == null && entry.kind() == Kind.COURSE) {
            image = video.imageId() != null ? base + content.videoId() + "/image" : video.imageUrl();
        }
        return new Card(entry.id(), entry.kind(), content.title(), content.description(), image,
            base + entry.id() + "/video", video.durationSeconds(), content.referenceKph(),
            coach == null ? null : coach.title(), content.tags() == null ? List.of() : content.tags(),
            content.segments() == null ? List.of() : content.segments());
    }

    private void validate(List<Entry> entries, Kind kind, Content content, boolean publishing) {
        if (content.title() == null || content.title().isBlank() || content.title().length() > 200
            || (content.description() != null && content.description().length() > 5000)) {
            throw BizException.badRequest("请填写标题，标题最长 200 字，简介最长 5000 字");
        }
        if (content.imageUrl() != null && !content.imageUrl().isBlank() && !https(content.imageUrl())) {
            throw BizException.badRequest("外部封面地址须使用 HTTPS");
        }
        if (content.tags() != null && (content.tags().size() > 20 || content.tags().stream()
            .anyMatch(tag -> tag == null || tag.isBlank() || tag.length() > 40))) {
            throw BizException.badRequest("最多可填写 20 个标签，每个不超过 40 字");
        }
        if (content.imageId() != null && !media.ready(content.imageId()).contentType().startsWith("image/")) {
            throw BizException.badRequest("封面须为图片");
        }
        if (kind == Kind.COACH) return;
        if (content.machineType() == null || !Boolean.TRUE.equals(db.queryForObject(
            "SELECT EXISTS (SELECT 1 FROM machine_type_dictionary WHERE code::text = ?)", Boolean.class, content.machineType()))) {
            throw BizException.badRequest("请选择器械类型");
        }
        if (kind == Kind.COURSE) {
            Entry coach = requireEntry(entries, content.coachId());
            Entry video = requireEntry(entries, content.videoId());
            if (coach.kind() != Kind.COACH || video.kind() != Kind.VOD) throw BizException.badRequest("请选择教练和点播视频");
            Content source = publishing ? video.published() : video.draft();
            if (source == null || (publishing && coach.published() == null)) throw BizException.conflict("请先发布教练和引用的视频");
            if (!content.machineType().equals(source.machineType())) throw BizException.badRequest("课程器械类型须与引用的视频相同");
            validateSegments(content);
            if (source.durationSeconds() != null && segmentLength(content) > source.durationSeconds()) {
                throw BizException.badRequest("分段总时长超出视频时长");
            }
            return;
        }
        if (content.coachId() != null && requireEntry(entries, content.coachId()).kind() != Kind.COACH) {
            throw BizException.badRequest("请选择关联教练");
        }
        if (content.durationSeconds() != null && (content.durationSeconds() <= 0 || content.durationSeconds() > 21600)) {
            throw BizException.badRequest("视频时长应在 1 秒至 6 小时之间");
        }
        if (kind == Kind.SCENIC && !positiveAtMost(content.referenceKph(), 25)) {
            throw BizException.badRequest("实景标定速度应大于 0 且不超过 25 km/h");
        }
        if (content.mediaId() != null && !EquipmentMedia.VIDEO.equals(media.ready(content.mediaId()).contentType())) {
            throw BizException.badRequest("视频须为 MP4");
        }
        if (publishing && (content.mediaId() == null || content.durationSeconds() == null)) {
            throw BizException.badRequest("请上传视频并填写时长后发布");
        }
    }

    private static void validateSegments(Content content) {
        if (content.segments() == null) return;
        if (content.segments().size() > 200) throw BizException.badRequest("课程分段最多 200 段");
        for (Segment segment : content.segments()) {
            if (segment == null || segment.title() == null || segment.title().isBlank() || segment.title().length() > 120
                || segment.seconds() <= 0 || segment.seconds() > 21600
                || !between(segment.speedKph(), 0, 25) || !between(segment.inclinePercent(), -10, 30)) {
                throw BizException.badRequest("请检查分段名称、时长、目标速度和坡度");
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

    private static boolean https(String input) {
        try {
            URI url = URI.create(input);
            return input.length() <= 2000 && "https".equals(url.getScheme()) && url.getHost() != null && url.getUserInfo() == null;
        } catch (IllegalArgumentException error) {
            return false;
        }
    }

    private List<Entry> entries(boolean lock) {
        String raw = db.queryForObject("SELECT entries::text FROM equipment_catalog WHERE id = 1" + (lock ? " FOR UPDATE" : ""), String.class);
        try {
            return json.readValue(raw, new TypeReference<ArrayList<Entry>>() {});
        } catch (IOException failure) {
            throw new IllegalStateException("无法读取器械内容", failure);
        }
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
