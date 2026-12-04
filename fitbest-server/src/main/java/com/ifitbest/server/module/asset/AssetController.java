package com.ifitbest.server.module.asset;

import static com.ifitbest.server.module.asset.AssetData.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.ifitbest.server.common.auth.AuthedAdmin;
import com.ifitbest.server.common.auth.CurrentAdmin;
import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import com.ifitbest.server.common.error.BizException;

import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

@AuthedAdmin
@RestController
@RequestMapping("/api/v1/admin/assets")
public class AssetController {
    private final AssetOperations assets;
    private final AssetData db;

    AssetController(AssetOperations assets, AssetData db) {
        this.assets = assets;
        this.db = db;
    }

    @GetMapping("/context")
    public Map<String, Object> context(@CurrentAdmin AdminPayload a) {
        return assets.context(a);
    }

    @GetMapping("/units")
    public List<JsonNode> units(
            @CurrentAdmin AdminPayload a,
            @RequestParam(defaultValue = "") String search,
            @RequestParam(defaultValue = "0") int page) {
        return assets.units(a, search, page);
    }

    @GetMapping("/lookup")
    public Map<String, Object> lookup(@CurrentAdmin AdminPayload a, @RequestParam String code) {
        return assets.detail(a, code);
    }

    @GetMapping("/todos")
    public List<JsonNode> todos(@CurrentAdmin AdminPayload a) {
        return db.rows(
                "SELECT m.id,m.serial_no,g.name FROM asset_units u JOIN machines m ON"
                    + " m.id=u.machine_id JOIN gyms g ON g.id=u.gym_id WHERE u.stage='installed'"
                    + " AND "
                        + STORE
                        + " ORDER BY u.installed_date,m.serial_no",
                scope(a));
    }

    @PostMapping("/labels")
    public List<Map<String, String>> labels(
            @CurrentAdmin AdminPayload a, @RequestBody List<String> sns) {
        require(!sns.isEmpty() && sns.size() <= 500, "每批最多打印 500 台");
        var rows =
                db.rows(
                        "SELECT m.id,m.serial_no FROM asset_units u JOIN machines m ON"
                                + " m.id=u.machine_id WHERE m.serial_no IN (:sns) AND ("
                                + FACTORY
                                + " OR "
                                + PRODUCTION
                                + ") ORDER BY m.serial_no",
                        scope(a).addValue("sns", sns));
        require(rows.size() == new java.util.HashSet<>(sns).size(), "部分器械无权打印或不存在");
        return rows.stream()
                .map(r -> Map.of("sn", text(r, "serial_no"), "qr", assets.qr(uuid(r, "id"))))
                .toList();
    }

    @GetMapping("/work")
    public List<JsonNode> work(@CurrentAdmin AdminPayload a) {
        return db.rows(
                "SELECT w.*,m.serial_no,m.model_id FROM asset_work w JOIN asset_units u ON"
                        + " u.machine_id=w.machine_id JOIN machines m ON m.id=u.machine_id WHERE"
                        + " w.status<>'closed' AND ("
                        + CHANNEL
                        + " OR "
                        + STORE
                        + ") ORDER BY w.created_at",
                scope(a));
    }

    @GetMapping("/conflicts")
    public List<JsonNode> conflicts(@CurrentAdmin AdminPayload a) {
        return db.rows(
                "SELECT c.*,m.serial_no,w.description FROM asset_visit_conflicts c JOIN asset_work"
                    + " w ON w.id=c.work_id JOIN machines m ON m.id=w.machine_id JOIN asset_dealers"
                    + " d ON d.id=w.dealer_id WHERE c.resolution IS NULL AND "
                        + DISPATCH
                        + " ORDER BY c.created_at",
                scope(a));
    }

    @PostMapping("/actions/{action}")
    public JsonNode execute(
            @CurrentAdmin AdminPayload a,
            @PathVariable String action,
            @RequestHeader("Idempotency-Key") UUID key,
            @RequestBody JsonNode body) {
        return assets.execute(a, action, key, body);
    }

    @Transactional
    @PostMapping("/media")
    public Map<String, UUID> upload(
            @CurrentAdmin AdminPayload a,
            @RequestParam UUID key,
            @RequestParam(required = false) UUID model,
            @RequestParam(required = false) String sn,
            @RequestParam MultipartFile file)
            throws IOException {
        require((model == null) != (sn == null), "请选择附件所属的型号或器械");
        var p = scope(a);
        UUID machine = null;
        String mime = file.getContentType();
        require(
                mime != null
                        && Set.of(
                                        "image/jpeg",
                                        "image/png",
                                        "image/webp",
                                        "application/pdf",
                                        "video/mp4",
                                        "video/webm",
                                        "video/quicktime")
                                .contains(mime),
                "不支持的附件格式");
        require(!file.isEmpty() && file.getSize() <= 5L * 1024 * 1024, "单份附件需在 5 MB 以内");
        if (sn != null) {
            var u = db.unit(sn, "(" + STORE + " OR " + CHANNEL + " OR " + FACTORY + ")", p, false);
            machine = uuid(u, "machine_id");
        } else
            db.one(
                    "SELECT id FROM machine_models mm WHERE id=:model AND " + MODEL_ACCESS,
                    p.addValue("model", model));
        String name =
                file.getOriginalFilename() == null
                        ? "附件"
                        : file.getOriginalFilename().replaceAll("[\\p{Cntrl}/\\\\]", "_");
        p.addValue("id", key)
                .addValue("model", model)
                .addValue("machine", machine)
                .addValue("name", name)
                .addValue("mime", mime)
                .addValue("data", file.getBytes());
        int inserted =
                db.update(
                        "INSERT INTO"
                                + " asset_media(id,uploaded_by,machine_id,model_id,name,mime,bytes)"
                                + " VALUES(:id,:actor,:machine,:model,:name,:mime,:data) ON"
                                + " CONFLICT(id) DO NOTHING",
                        p);
        if (inserted == 0)
            db.one(
                    "SELECT id FROM asset_media WHERE id=:id AND uploaded_by=:actor AND machine_id"
                            + " IS NOT DISTINCT FROM CAST(:machine AS uuid) AND model_id IS NOT"
                            + " DISTINCT FROM CAST(:model AS uuid) AND mime=:mime AND bytes=:data",
                    p);
        return Map.of("id", key);
    }

    @GetMapping("/media/{id}")
    public ResponseEntity<byte[]> media(@CurrentAdmin AdminPayload a, @PathVariable UUID id) {
        var p = scope(a).addValue("id", id);
        var rows =
                db.sql.query(
                        """
                        SELECT f.name,f.mime,f.bytes FROM asset_media f WHERE f.id=:id AND (
                          EXISTS(SELECT 1 FROM asset_units u JOIN machines m ON m.id=u.machine_id
                          WHERE (f.machine_id=u.machine_id OR f.model_id=m.model_id) AND """
                                + " "
                                + VISIBLE
                                + ") OR EXISTS(SELECT 1 FROM machine_models mm WHERE"
                                + " mm.id=f.model_id AND "
                                + MODEL_ACCESS
                                + "))",
                        p,
                        (r, i) ->
                                ResponseEntity.ok()
                                        .header(
                                                HttpHeaders.CONTENT_DISPOSITION,
                                                ContentDisposition.attachment()
                                                        .filename(
                                                                r.getString(1),
                                                                StandardCharsets.UTF_8)
                                                        .build()
                                                        .toString())
                                        .header("X-Content-Type-Options", "nosniff")
                                        .header("Cache-Control", "private, no-store")
                                        .contentType(MediaType.parseMediaType(r.getString(2)))
                                        .body(r.getBytes(3)));
        if (rows.isEmpty()) throw BizException.notFound("附件不存在或无权访问");
        return rows.get(0);
    }
}
