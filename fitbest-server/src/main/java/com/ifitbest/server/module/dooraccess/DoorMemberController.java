package com.ifitbest.server.module.dooraccess;

import java.io.IOException;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.ifitbest.server.common.auth.AuthedAdmin;
import com.ifitbest.server.common.auth.CurrentAdmin;
import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@AuthedAdmin
@RestController
@RequestMapping("/api/v1/admin/door-access/gyms/{gym}/members")
class DoorMemberController {
    private final DoorMemberProfiles profiles;
    private final DoorAccessService access;
    private final DoorAccessPhotos photos;

    DoorMemberController(DoorMemberProfiles profiles, DoorAccessService access, DoorAccessPhotos photos) {
        this.profiles = profiles;
        this.access = access;
        this.photos = photos;
    }

    @GetMapping
    public ResponseEntity<List<Map<String, Object>>> list(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym,
            @RequestParam(defaultValue = "0") int offset) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(profiles.list(actor, gym, offset));
    }

    @PostMapping
    public ResponseEntity<Map<String, Object>> create(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym,
            @RequestBody DoorMemberProfiles.Input input) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(profiles.save(actor, gym, null, input));
    }

    @GetMapping("/{id}/face")
    public ResponseEntity<byte[]> face(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym, @PathVariable UUID id) {
        var profile = profiles.profile(actor, gym, id);
        UUID user = (UUID) profile.get("user_id");
        UUID face = (UUID) profile.get("face_id");
        if (user == null || face == null) throw com.ifitbest.server.common.error.BizException.notFound("会员尚未保存人脸");
        return DoorAccessController.image(photos.current(user, face));
    }

    @PostMapping(value = "/{id}/face", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public Map<String, UUID> enrollFace(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym, @PathVariable UUID id,
            @RequestParam MultipartFile photo, @RequestParam(defaultValue = "false") boolean consent) throws IOException {
        UUID user = (UUID) profiles.profile(actor, gym, id).get("user_id");
        if (user == null) throw com.ifitbest.server.common.error.BizException.badRequest("请先关联 Fitbest 账号");
        return Map.of("id", access.enrollFace(actor, gym, user, photo.getBytes(), consent));
    }

    @PutMapping("/{id}/status")
    public ResponseEntity<Map<String, Object>> status(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym,
            @PathVariable UUID id, @RequestBody DoorMemberProfiles.Status input) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(profiles.setStatus(actor, gym, id, input));
    }

    @PutMapping("/{id}")
    public ResponseEntity<Map<String, Object>> update(@CurrentAdmin AdminPayload actor, @PathVariable UUID gym,
            @PathVariable UUID id, @RequestBody DoorMemberProfiles.Input input) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(profiles.save(actor, gym, id, input));
    }
}
