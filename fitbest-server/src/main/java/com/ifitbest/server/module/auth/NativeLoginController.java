package com.ifitbest.server.module.auth;

import static com.ifitbest.server.infra.persistence.IdentityType.apple;
import static com.ifitbest.server.infra.persistence.IdentityType.google;

import java.util.Map;
import java.util.UUID;

import com.ifitbest.server.common.auth.Authed;
import com.ifitbest.server.common.auth.CurrentUser;
import com.ifitbest.server.module.user.UsersService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataAccessException;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.TransactionException;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/auth")
@RequiredArgsConstructor
@ApiResponse(responseCode = "503", description = "APPLE_LOGIN_UNAVAILABLE / GOOGLE_LOGIN_UNAVAILABLE")
public class NativeLoginController {
    private final NativeLoginService service;
    private final UsersService users;

    public record AppleLogin(@NotNull UUID challengeId, @NotBlank @Size(max = 16384) String identityToken,
                             @Size(max = 120) String device) {}
    public record GoogleLogin(@NotNull UUID challengeId, @NotBlank @Size(max = 16384) String idToken,
                              @Size(max = 120) String device) {}
    public record SessionResponse(String accessToken, String refreshToken, Map<String, Object> user) {}
    public record ConflictResponse(int code, String message, UUID bindTicket, long expiresIn) {}
    public record Bind(@NotNull UUID bindTicket) {}

    @Operation(summary = "Apple 一次性挑战，原样传入 nonce，300 秒有效")
    @ApiResponse(responseCode = "200", description = "挑战有效期单位秒", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "429", description = "请求过于频繁")
    @PostMapping("/apple/challenge")
    public NativeLoginService.Challenge appleChallenge(HttpServletRequest request) {
        return service.challenge(apple, request.getRemoteAddr(), null);
    }

    @Operation(summary = "Google 一次性挑战，原样传入 nonce，300 秒有效")
    @ApiResponse(responseCode = "200", description = "挑战有效期单位秒", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "429", description = "请求过于频繁")
    @PostMapping("/google/challenge")
    public NativeLoginService.Challenge googleChallenge(HttpServletRequest request) {
        return service.challenge(google, request.getRemoteAddr(), null);
    }

    @Operation(summary = "Apple 原生登录或注册")
    @ApiResponse(responseCode = "200", description = "FitBest 会话",
        content = @Content(schema = @Schema(implementation = SessionResponse.class)))
    @ApiResponse(responseCode = "401", description = "APPLE_TOKEN_INVALID / APPLE_CHALLENGE_INVALID / APPLE_ACCOUNT_INACTIVE")
    @ApiResponse(responseCode = "409", description = "APPLE_ACCOUNT_CONFLICT，使用原账号登录后提交 bindTicket",
        content = @Content(schema = @Schema(implementation = ConflictResponse.class)))
    @PostMapping("/apple/login")
    public ResponseEntity<Map<String, Object>> appleLogin(@Valid @RequestBody AppleLogin body, HttpServletRequest request) {
        var result = service.login(apple, body.challengeId(), body.identityToken(), body.device(), AuthService.clientIp(request));
        return ResponseEntity.status(result.status()).body(result.body());
    }

    @Operation(summary = "Google 原生登录或注册")
    @ApiResponse(responseCode = "200", description = "FitBest 会话",
        content = @Content(schema = @Schema(implementation = SessionResponse.class)))
    @ApiResponse(responseCode = "401", description = "GOOGLE_TOKEN_INVALID / GOOGLE_CHALLENGE_INVALID / GOOGLE_ACCOUNT_INACTIVE")
    @ApiResponse(responseCode = "409", description = "GOOGLE_ACCOUNT_CONFLICT，使用原账号登录后提交 bindTicket",
        content = @Content(schema = @Schema(implementation = ConflictResponse.class)))
    @PostMapping("/google/login")
    public ResponseEntity<Map<String, Object>> googleLogin(@Valid @RequestBody GoogleLogin body, HttpServletRequest request) {
        var result = service.login(google, body.challengeId(), body.idToken(), body.device(), AuthService.clientIp(request));
        return ResponseEntity.status(result.status()).body(result.body());
    }

    @Authed
    @Operation(summary = "原账号凭 Bearer 会话确认关联 Apple，票据限用一次")
    @ApiResponse(responseCode = "200", description = "返回已关联的用户资料", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "401", description = "登录或绑定票据无效")
    @ApiResponse(responseCode = "409", description = "已有其他绑定")
    @PostMapping("/apple/bind")
    public Map<String, Object> bindApple(@CurrentUser UUID user, @Valid @RequestBody Bind body) {
        return service.bind(apple, user, body.bindTicket());
    }

    @Authed
    @Operation(summary = "原账号凭 Bearer 会话确认关联 Google，票据限用一次")
    @ApiResponse(responseCode = "200", description = "返回已关联的用户资料", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "401", description = "登录或绑定票据无效")
    @ApiResponse(responseCode = "409", description = "已有其他绑定")
    @PostMapping("/google/bind")
    public Map<String, Object> bindGoogle(@CurrentUser UUID user, @Valid @RequestBody Bind body) {
        return service.bind(google, user, body.bindTicket());
    }

    @Authed
    @Operation(summary = "纯 Apple 登录账号注销挑战，不可用于登录")
    @ApiResponse(responseCode = "200", description = "仅限当前账号注销", useReturnTypeSchema = true)
    @PostMapping("/apple/deletion-challenge")
    public NativeLoginService.Challenge appleDeletion(@CurrentUser UUID owner, HttpServletRequest request) {
        return service.challenge(apple, request.getRemoteAddr(), owner);
    }

    @Authed
    @Operation(summary = "纯 Google 登录账号注销挑战，不可用于登录")
    @ApiResponse(responseCode = "200", description = "仅限当前账号注销", useReturnTypeSchema = true)
    @PostMapping("/google/deletion-challenge")
    public NativeLoginService.Challenge googleDeletion(@CurrentUser UUID owner, HttpServletRequest request) {
        return service.challenge(google, request.getRemoteAddr(), owner);
    }

    @Authed
    @Operation(summary = "重新验证 Apple 身份并注销 FitBest 账号")
    @ApiResponse(responseCode = "200", description = "FitBest 账号已注销", useReturnTypeSchema = true)
    @DeleteMapping("/apple/account")
    public Map<String, Object> deleteApple(@CurrentUser UUID owner, @Valid @RequestBody AppleLogin body) {
        var subject = service.verify(apple, body.challengeId(), body.identityToken(), owner);
        return users.deleteNativeAccount(owner, apple, subject.id());
    }

    @Authed
    @Operation(summary = "重新验证 Google 身份并注销 FitBest 账号")
    @ApiResponse(responseCode = "200", description = "FitBest 账号已注销", useReturnTypeSchema = true)
    @DeleteMapping("/google/account")
    public Map<String, Object> deleteGoogle(@CurrentUser UUID owner, @Valid @RequestBody GoogleLogin body) {
        var subject = service.verify(google, body.challengeId(), body.idToken(), owner);
        return users.deleteNativeAccount(owner, google, subject.id());
    }

    @ExceptionHandler({DataAccessException.class, TransactionException.class})
    ResponseEntity<Map<String, Object>> unavailable(HttpServletRequest request) {
        String provider = request.getRequestURI().contains("/apple/") ? "APPLE" : "GOOGLE";
        return ResponseEntity.status(503).body(Map.of("code", 503, "message", provider + "_LOGIN_UNAVAILABLE"));
    }
}
