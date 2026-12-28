package com.ifitbest.server.module.content;

import java.net.URI;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.ifitbest.server.common.auth.AuthedAdmin;
import com.ifitbest.server.common.auth.CurrentAdmin;
import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import com.ifitbest.server.infra.persistence.AdminUser;
import com.ifitbest.server.module.admin.SystemAdminService;
import jakarta.validation.Valid;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
public class EquipmentContentController {
    private static final String PUBLIC = "/api/v1/equipment-content";
    private static final String ADMIN = "/api/v1/admin/system/equipment-content";

    private final EquipmentCatalog catalog;
    private final ModeTemplates modes;
    private final EquipmentMedia media;
    private final SystemAdminService accounts;

    public EquipmentContentController(ModeTemplates modes, EquipmentCatalog catalog, EquipmentMedia media, SystemAdminService accounts) {
        this.catalog = catalog;
        this.modes = modes;
        this.media = media;
        this.accounts = accounts;
    }

    public record CatalogState(List<EquipmentCatalog.Entry> entries, List<EquipmentCatalog.MachineType> machineTypes,
                               boolean mediaConfigured) {}
    public record Publish(long revision, boolean published) {}
    public record StartUpload(String contentType, long byteCount) {}

    @GetMapping(PUBLIC)
    public ResponseEntity<List<Object>> browse(@RequestParam(defaultValue = "treadmill") String machineType) {
        var cards = new java.util.ArrayList<Object>(catalog.cards(machineType));
        cards.addAll(modes.cards(machineType));
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(cards);
    }

    @GetMapping(PUBLIC + "/{id}/{asset:video|image}")
    public ResponseEntity<Void> play(@PathVariable UUID id, @PathVariable String asset) {
        return ResponseEntity.status(HttpStatus.TEMPORARY_REDIRECT).cacheControl(CacheControl.noStore())
            .location(catalog.publicMedia(id, asset.equals("image"))).build();
    }

    @AuthedAdmin
    @GetMapping(ADMIN)
    public ResponseEntity<CatalogState> state(@CurrentAdmin AdminPayload payload) {
        platform(payload);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
            .body(new CatalogState(catalog.entries(), catalog.machineTypes(), media.configured()));
    }

    @AuthedAdmin
    @PutMapping(ADMIN + "/entries/{id}")
    public EquipmentCatalog.Entry save(@CurrentAdmin AdminPayload payload, @PathVariable UUID id,
                                       @Valid @RequestBody EquipmentCatalog.Write input) {
        return catalog.save(platform(payload), id, input);
    }

    @AuthedAdmin
    @PostMapping(ADMIN + "/entries/{id}/publication")
    public EquipmentCatalog.Entry publish(@CurrentAdmin AdminPayload payload, @PathVariable UUID id,
                                          @RequestBody Publish input) {
        return catalog.publish(platform(payload), id, input.revision(), input.published());
    }

    @AuthedAdmin
    @PostMapping(ADMIN + "/legacy-import")
    public List<EquipmentCatalog.ImportResult> importBatch(@CurrentAdmin AdminPayload payload,
                                                           @Valid @RequestBody EquipmentCatalog.LegacyBatch input) {
        return catalog.importBatch(platform(payload), input);
    }

    @AuthedAdmin
    @PostMapping(ADMIN + "/media")
    public EquipmentMedia.Upload start(@CurrentAdmin AdminPayload payload, @RequestBody StartUpload input) {
        platform(payload);
        return media.start(input.contentType(), input.byteCount());
    }

    @AuthedAdmin
    @PostMapping(ADMIN + "/media/{id}/complete")
    public Map<String, UUID> complete(@CurrentAdmin AdminPayload payload, @PathVariable UUID id) {
        platform(payload);
        media.complete(id);
        return Map.of("id", id);
    }

    @AuthedAdmin
    @GetMapping(ADMIN + "/media/{id}")
    public ResponseEntity<Map<String, URI>> preview(@CurrentAdmin AdminPayload payload, @PathVariable UUID id) {
        platform(payload);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of("url", media.playback(id)));
    }

    @AuthedAdmin
    @GetMapping(ADMIN + "/modes")
    public List<ModeTemplates.Entry> modes(@CurrentAdmin AdminPayload payload) {
        platform(payload);
        return modes.list();
    }

    @AuthedAdmin
    @PutMapping(ADMIN + "/modes/{id}")
    public ModeTemplates.Entry change(@CurrentAdmin AdminPayload payload, @PathVariable UUID id,
                                      @RequestBody ModeTemplates.Change input) {
        return modes.change(platform(payload), id, input);
    }

    private AdminUser platform(AdminPayload payload) {
        AdminUser actor = accounts.current(payload);
        SystemAdminService.requirePlatform(actor);
        return actor;
    }
}
