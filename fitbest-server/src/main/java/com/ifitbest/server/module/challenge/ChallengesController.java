package com.ifitbest.server.module.challenge;

import java.time.LocalDateTime;
import java.util.UUID;

import org.springframework.web.bind.annotation.*;

import com.ifitbest.server.common.auth.Authed;
import com.ifitbest.server.common.auth.CurrentUser;
import com.ifitbest.server.infra.persistence.MachineType;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

@RestController
@Authed
@RequestMapping("/api/v1/challenges")
public class ChallengesController {
    private final Challenges challenges;

    public ChallengesController(Challenges challenges) {
        this.challenges = challenges;
    }

    public record Draft(
        @NotBlank @Size(max = 100) String title,
        @Size(max = 500) String description,
        @NotNull Challenges.Kind kind,
        @NotNull Challenges.Metric metric,
        @Positive @Max(1000000000) Integer target,
        MachineType machineType,
        @NotNull LocalDateTime startsAt,
        @NotNull LocalDateTime endsAt,
        boolean privateGroup,
        boolean acceptance) {}

    public record Code(@NotNull @Pattern(regexp = "[0-9]{6}") String code) {}

    @GetMapping
    public Object list(@CurrentUser UUID user, @RequestParam(defaultValue = "featured") Challenges.Tab tab,
                       @RequestParam(required = false) Challenges.Status status,
                       @RequestParam(defaultValue = "treadmill") MachineType machineType,
                       @RequestParam(defaultValue = "false") boolean acceptance,
                       @RequestParam(defaultValue = "1") int page) {
        return challenges.list(user, tab, status, machineType, acceptance, page);
    }

    @PostMapping
    public Object create(@CurrentUser UUID user, @Valid @RequestBody Draft draft) {
        return challenges.create(user, draft);
    }

    @GetMapping("/{id}")
    public Object detail(@CurrentUser UUID user, @PathVariable UUID id) {
        return challenges.detail(user, id);
    }

    @PutMapping("/{id}")
    public Object update(@CurrentUser UUID user, @PathVariable UUID id, @Valid @RequestBody Draft draft) {
        return challenges.update(user, id, draft);
    }

    @DeleteMapping("/{id}")
    public Object delete(@CurrentUser UUID user, @PathVariable UUID id) {
        challenges.delete(user, id);
        return java.util.Map.of("ok", true);
    }

    @PostMapping("/{id}/membership")
    public Object join(@CurrentUser UUID user, @PathVariable UUID id) {
        return challenges.joinPublic(user, id);
    }

    @PostMapping("/join-by-code")
    public Object joinByCode(@CurrentUser UUID user, @Valid @RequestBody Code body) {
        return challenges.joinByCode(user, body.code());
    }

    @DeleteMapping("/{id}/membership")
    public Object leave(@CurrentUser UUID user, @PathVariable UUID id) {
        challenges.remove(user, id, user);
        return java.util.Map.of("ok", true);
    }

    @DeleteMapping("/{id}/members/{member}")
    public Object remove(@CurrentUser UUID user, @PathVariable UUID id, @PathVariable UUID member) {
        challenges.remove(user, id, member);
        return java.util.Map.of("ok", true);
    }

    @GetMapping("/{id}/members/{member}/workouts")
    public Object workouts(@CurrentUser UUID user, @PathVariable UUID id, @PathVariable UUID member,
                           @RequestParam(defaultValue = "1") int page) {
        return challenges.workouts(user, id, member, page);
    }
}
