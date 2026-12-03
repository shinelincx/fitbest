package com.ifitbest.server.module.apprelease;

import java.math.BigDecimal;
import java.util.Map;

import com.ifitbest.server.common.auth.AuthedAdmin;
import com.ifitbest.server.common.auth.CurrentAdmin;
import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
public class AppReleaseController {
    private static final String ADMIN = "/api/v1/admin/system/app-releases";
    private final AppReleaseService releases;

    public AppReleaseController(AppReleaseService releases) {
        this.releases = releases;
    }

    public record Content(@NotBlank @Size(max = 64) String versionName,
                          @NotNull @Positive @Max(2_100_000_000) @Digits(integer = 10, fraction = 0) BigDecimal buildNumber,
                          @NotNull @Size(max = 7) Map<String, String> notes) {}
    public record Create(@NotBlank String platform, @NotNull @Valid Content content) {}
    public record Edit(@Positive int revision, @NotNull @Valid Content content) {}
    public record Status(@Positive int revision, @NotNull Boolean enabled) {}
    public record Download(@Positive int revision, @NotBlank @Size(max = 2000) String downloadUrl) {}

    @GetMapping("/api/v1/app-releases/latest")
    public ResponseEntity<AppReleaseService.Update> latest(@RequestParam("platform") String platform) {
        return releases.latest(platform)
            .map(update -> ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(update))
            .orElseGet(() -> ResponseEntity.noContent().cacheControl(CacheControl.noStore()).build());
    }

    @AuthedAdmin
    @GetMapping(ADMIN)
    public ResponseEntity<AppReleaseService.State> list(@CurrentAdmin AdminPayload actor,
        @RequestParam("platform") String platform, @RequestParam(name = "page", defaultValue = "1") @Min(1) int page,
        @RequestParam(name = "pageSize", defaultValue = "20") @Min(1) @Max(100) int pageSize) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(releases.list(actor, platform, page, pageSize));
    }

    @AuthedAdmin
    @PostMapping(ADMIN)
    public AppReleaseService.Release create(@CurrentAdmin AdminPayload actor, @Valid @RequestBody Create input) {
        return releases.create(actor, input.platform(), input.content());
    }

    @AuthedAdmin
    @PutMapping(ADMIN + "/{id}")
    public AppReleaseService.Release edit(@CurrentAdmin AdminPayload actor, @PathVariable("id") long id,
        @Valid @RequestBody Edit input) {
        return releases.edit(actor, id, input);
    }

    @AuthedAdmin
    @PutMapping(ADMIN + "/{id}/status")
    public AppReleaseService.Release status(@CurrentAdmin AdminPayload actor, @PathVariable("id") long id,
        @Valid @RequestBody Status input) {
        return releases.status(actor, id, input);
    }

    @AuthedAdmin
    @PutMapping(ADMIN + "/channels/{platform}")
    public void download(@CurrentAdmin AdminPayload actor, @PathVariable("platform") String platform,
        @Valid @RequestBody Download input) {
        releases.saveDownload(actor, platform, input);
    }
}
