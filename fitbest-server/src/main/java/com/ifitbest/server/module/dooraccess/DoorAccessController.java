package com.ifitbest.server.module.dooraccess;

import java.io.IOException;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.ifitbest.server.common.auth.Authed;
import com.ifitbest.server.common.auth.AuthedAdmin;
import com.ifitbest.server.common.auth.CurrentAdmin;
import com.ifitbest.server.common.auth.CurrentUser;
import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import com.ifitbest.server.common.error.BizException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/v1")
public class DoorAccessController {
    private static final DefaultRedisScript<Long> LOOKUP_LIMIT = new DefaultRedisScript<>("""
        local count = redis.call('INCR', KEYS[1])
        if count == 1 then redis.call('EXPIRE', KEYS[1], 60) end
        return count
        """, Long.class);

    private final DoorAccessService access;
    private final DoorAccessPhotos photos;
    private final StringRedisTemplate redis;
    private final DoorFaceQuality quality;
    private final StoreReservations reservations;

    DoorAccessController(DoorAccessService access, DoorAccessPhotos photos, StringRedisTemplate redis, DoorFaceQuality quality, StoreReservations reservations) {
        this.access = access;
        this.photos = photos;
        this.redis = redis;
        this.quality = quality;
        this.reservations = reservations;
    }

    @Authed
    @GetMapping("/me/door-access")
    public ResponseEntity<Map<String, Object>> mine(@CurrentUser UUID user, @RequestParam(required = false) UUID gymId) {
        return privateResponse(access.mine(user, gymId == null ? null : reservations.openOrganization(gymId)));
    }

    @Authed
    @PostMapping(value = "/me/door-access/face-quality", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<DoorFaceQuality.Result> faceQuality(@CurrentUser UUID user, @RequestParam MultipartFile photo) throws IOException {
        if (access.phone(user) == null) throw BizException.badRequest("请先绑定已验证手机号");
        rateLimitFace(user);
        return privateResponse(quality.assess(photo.getBytes()));
    }

    @Authed
    @PostMapping(value = "/me/door-access/requests", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public Map<String, UUID> submit(@CurrentUser UUID user, @RequestParam String kind,
                                    @RequestParam(required = false) MultipartFile photo,
                                    @RequestParam(defaultValue = "false") boolean consent) throws IOException {
        if (!"face".equals(kind)) throw BizException.badRequest("请联系门店工作人员录入并关联门禁卡");
        rateLimitFace(user);
        return Map.of("id", access.saveFace(user, getPhoto(photo), consent));
    }

    @Authed
    @DeleteMapping("/me/door-access/requests/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void withdraw(@CurrentUser UUID user, @PathVariable UUID id) {
        access.withdraw(user, id);
    }

    @Authed
    @PostMapping(value = "/me/door-access/face", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public Map<String, UUID> saveFace(@CurrentUser UUID user, @RequestParam MultipartFile photo,
            @RequestParam(defaultValue = "false") boolean consent) throws IOException {
        rateLimitFace(user);
        return Map.of("id", access.saveFace(user, getPhoto(photo), consent));
    }

    @Authed
    @GetMapping("/me/door-access/face/{id}")
    public ResponseEntity<Map<String, String>> currentFace(@CurrentUser UUID user, @PathVariable UUID id) {
        return privateResponse(Map.of("image", java.util.Base64.getEncoder().encodeToString(photos.current(user, id))));
    }

    @Authed
    @DeleteMapping("/me/door-access/face")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void removeFace(@CurrentUser UUID user) {
        access.removeFace(user);
    }

    @GetMapping("/door-access/photo/{id}")
    public ResponseEntity<byte[]> sharedPhoto(@PathVariable UUID id, @RequestParam String ticket) {
        return image(photos.shared(id, ticket));
    }

    @AuthedAdmin
    @GetMapping("/admin/door-access/queue")
    public ResponseEntity<List<Map<String, Object>>> queue(@CurrentAdmin AdminPayload admin,
        @RequestParam(defaultValue = "0") int offset) {
        return privateResponse(access.queue(admin, offset));
    }

    @AuthedAdmin
    @GetMapping("/admin/door-access/requests/{id}/photo")
    public ResponseEntity<byte[]> reviewPhoto(@CurrentAdmin AdminPayload admin, @PathVariable UUID id) {
        return image(access.reviewPhoto(admin, id));
    }

    public record Review(boolean approve) {}

    @AuthedAdmin
    @PostMapping("/admin/door-access/requests/{id}/review")
    public void review(@CurrentAdmin AdminPayload admin, @PathVariable UUID id, @RequestBody Review review) {
        access.review(admin, id, review.approve());
    }

    public record Lookup(UUID gymId, String phone) {}

    @AuthedAdmin
    @PostMapping("/admin/door-access/lookup")
    public ResponseEntity<Map<String, Object>> lookup(@CurrentAdmin AdminPayload admin, @RequestBody Lookup lookup) {
        rateLimit(admin);
        return privateResponse(access.lookup(admin, lookup.gymId(), lookup.phone()));
    }

    public record AccountSearch(UUID gymId, String nickname, String phone, int offset) {}

    @AuthedAdmin
    @PostMapping("/admin/door-access/user-options")
    public ResponseEntity<List<Map<String, Object>>> accountOptions(@CurrentAdmin AdminPayload admin,
                                                                    @RequestBody AccountSearch input) {
        rateLimit(admin);
        return privateResponse(access.accountOptions(admin, input.gymId(), input.nickname(), input.phone(), input.offset()));
    }

    @AuthedAdmin
    @PostMapping(value = "/admin/door-access/enroll", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public Map<String, UUID> enroll(@CurrentAdmin AdminPayload admin, @RequestParam UUID gymId,
                                   @RequestParam String phone, @RequestParam String kind,
                                   @RequestParam(required = false) String cardNo,
                                   @RequestParam(required = false) MultipartFile photo,
                                   @RequestParam(defaultValue = "false") boolean consent) throws IOException {
        rateLimit(admin);
        if (!"face".equals(kind) && (!"card".equals(kind) || photo != null)) throw BizException.badRequest("无效的门禁凭证类型");
        if (!"face".equals(kind)) return Map.of("id", access.enrollCard(admin, gymId, phone, cardNo));
        access.gym(admin, gymId);
        return Map.of("id", access.enrollFace(admin, gymId, access.findUser(phone), getPhoto(photo), consent));
    }

    @AuthedAdmin
    @GetMapping("/admin/door-access/gyms")
    public List<Map<String, Object>> gyms(@CurrentAdmin AdminPayload admin) {
        return access.gyms(admin);
    }

    @AuthedAdmin
    @GetMapping("/admin/door-access/grants")
    public ResponseEntity<List<Map<String, Object>>> grants(@CurrentAdmin AdminPayload admin) {
        return privateResponse(access.grants(admin, null));
    }

    @AuthedAdmin
    @GetMapping("/admin/door-access/users")
    public ResponseEntity<List<Map<String, Object>>> deviceUsers(@CurrentAdmin AdminPayload admin,
        @RequestParam(required = false) UUID gymId, @RequestParam(required = false) UUID deviceId,
        @RequestParam(defaultValue = "0") int offset) {
        return privateResponse(access.deviceUsers(admin, gymId, deviceId, offset));
    }

    @AuthedAdmin
    @PostMapping(value = "/admin/door-access/users", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public void addDeviceUser(@CurrentAdmin AdminPayload admin, @RequestParam UUID gymId,
        @RequestParam UUID userId, @RequestParam(required = false) String phone, @RequestParam List<UUID> deviceIds,
        @RequestParam(required = false) String cardNo, @RequestParam(required = false) MultipartFile photo,
        @RequestParam(defaultValue = "false") boolean consent) throws IOException {
        rateLimit(admin);
        access.addDeviceUser(admin, gymId, userId, phone, deviceIds, cardNo, getPhoto(photo), consent);
    }

    public record TemporaryGrant(UUID gymId, UUID userId, String phone, UUID deviceId, String mode,
                                 LocalDateTime startsAt, LocalDateTime endsAt) {}

    @AuthedAdmin
    @PostMapping("/admin/door-access/temporary-grants")
    public Map<String, UUID> temporaryGrant(@CurrentAdmin AdminPayload admin, @RequestBody TemporaryGrant input) {
        rateLimit(admin);
        if (!"window".equals(input.mode())) throw BizException.badRequest("设备尚不支持一次性授权");
        return Map.of("id", access.authorizeWindow(admin, input.gymId(), input.userId(), input.phone(), input.deviceId(),
            input.startsAt(), input.endsAt()));
    }

    public record Authorization(UUID userId, List<UUID> gymIds, List<UUID> deviceIds, UUID faceId, UUID cardId, LocalDate endDate) {}

    @AuthedAdmin
    @PostMapping("/admin/door-access/grants")
    public void authorize(@CurrentAdmin AdminPayload admin, @RequestBody Authorization input) {
        access.authorize(admin, input.userId(), input.gymIds(), input.deviceIds(), input.faceId(), input.cardId(), input.endDate());
    }

    @AuthedAdmin
    @DeleteMapping("/admin/door-access/grants/{id}")
    public void revoke(@CurrentAdmin AdminPayload admin, @PathVariable UUID id) {
        access.revoke(admin, id);
    }

    public record PersonLink(UUID userId, UUID gymId, String personNo) {}

    @AuthedAdmin
    @PostMapping("/admin/door-access/person-link")
    public void linkPerson(@CurrentAdmin AdminPayload admin, @RequestBody PersonLink link) {
        rateLimit(admin);
        access.linkPerson(admin, link.userId(), link.gymId(), link.personNo());
    }

    public record Removal(UUID userId, UUID gymId, String kind) {}

    @AuthedAdmin
    @PostMapping("/admin/door-access/remove")
    public void removeCredential(@CurrentAdmin AdminPayload admin, @RequestBody Removal removal) {
        access.removeCredential(admin, removal.userId(), removal.gymId(), removal.kind());
    }

    private void rateLimitFace(UUID user) {
        Long count = redis.execute(LOOKUP_LIMIT, List.of("fitbest:door:quality:" + user));
        if (count == null || count > 10) throw new BizException(429, "操作过于频繁，请稍后再试");
    }

    private void rateLimit(AdminPayload admin) {
        Long count = redis.execute(LOOKUP_LIMIT, List.of("fitbest:door:lookup:" + admin.aid()));
        if (count == null || count > 30) throw new BizException(429, "查询过于频繁，请稍后再试");
    }

    private static byte[] getPhoto(MultipartFile photo) throws IOException {
        return photo == null ? null : photo.getBytes();
    }

    private static <T> ResponseEntity<T> privateResponse(T body) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(body);
    }

    static ResponseEntity<byte[]> image(byte[] bytes) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).contentType(MediaType.IMAGE_JPEG)
            .header("Referrer-Policy", "no-referrer").body(bytes);
    }
}
