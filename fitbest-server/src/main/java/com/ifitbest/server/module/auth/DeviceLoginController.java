package com.ifitbest.server.module.auth;

import com.ifitbest.server.common.auth.Authed;
import com.ifitbest.server.common.auth.CurrentUser;
import com.ifitbest.server.common.error.BizException;
import com.ifitbest.server.common.util.Times;
import com.ifitbest.server.module.cm.CmDevices;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.headers.Header;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.ServletRequest;
import jakarta.servlet.ServletRequestWrapper;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/auth/device-login")
@Tag(name = "设备扫码登录", description = "设备出码，已登录的 Fitbest 手机端扫码确认，设备轮询领取独立会话。")
public class DeviceLoginController {
    private static final DefaultRedisScript<Long> RATE_LIMIT = new DefaultRedisScript<>("""
        local count = redis.call('INCR', KEYS[1])
        if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
        if count <= tonumber(ARGV[2]) then return 0 end
        return math.max(1, math.ceil(redis.call('PTTL', KEYS[1]) / 1000))
        """, Long.class);
    private static final String SCAN_ID_PATTERN = "[a-f0-9]{32}";
    private static final int STARTS_PER_MINUTE = 120;
    private static final int POLLS_PER_SOURCE = 120;
    private static final int POLL_RATE_LIMIT_WINDOW_SECONDS = 3;

    @Schema(name = "DeviceLoginStartRequest")
    public record StartBody(
        @Schema(description = "未指定器械序列号时在手机确认页显示的设备名称", example = "划船机 R-01")
        @Size(max = 120) @Pattern(regexp = "[^\\p{Cc}]*") String deviceName,
        @Schema(description = "后台登记的启用器械序列号，服务端据此生成确认页的设备名称", example = "FB-TM-001")
        @Size(max = 100) @Pattern(regexp = "[^\\p{Cc}]+") String serialNo) {}
    @Schema(name = "DeviceLoginMobileRequest")
    public record MobileBody(
        @Schema(description = "二维码中的申请编号", pattern = SCAN_ID_PATTERN,
            requiredMode = Schema.RequiredMode.REQUIRED) String scanId) {}
    @Schema(name = "DeviceLoginDeviceRequest")
    public record DeviceBody(
        @Schema(description = "出码接口返回的申请编号", pattern = SCAN_ID_PATTERN,
            requiredMode = Schema.RequiredMode.REQUIRED) String scanId,
        @Schema(description = "出码接口返回的设备凭证，仅保存在发起扫码的设备端", pattern = "[a-f0-9]{64}",
            requiredMode = Schema.RequiredMode.REQUIRED) String deviceSecret) {}

    @Schema(name = "DeviceLoginConfirmation")
    record DeviceLoginConfirmation(boolean ok) {}
    @Schema(name = "DeviceLoginPoll")
    record DeviceLoginPoll(
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED,
            allowableValues = {"pending", "signed_in", "redeemed", "cancelled", "expired"}) String status,
        @Schema(description = "仅 signed_in 返回的设备端访问令牌") String accessToken,
        @Schema(description = "仅 signed_in 返回的设备端刷新令牌") String refreshToken,
        @Schema(description = "仅 signed_in 返回，与普通登录一致的用户资料") Map<String, Object> user) {}
    @Schema(name = "DeviceLoginCancellation")
    record DeviceLoginCancellation(
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED, allowableValues = {"cancelled", "expired"}) String status) {}
    @Schema(name = "DeviceLoginError")
    record DeviceLoginError(int code, String message) {}

    private final DeviceLoginService login;
    private final StringRedisTemplate redis;
    private final Set<String> trustedProxies;

    public DeviceLoginController(DeviceLoginService login, StringRedisTemplate redis,
                                 @Value("${FITBEST_DEVICE_LOGIN_TRUSTED_PROXIES:}") String trustedProxies) {
        this.login = login;
        this.redis = redis;
        this.trustedProxies = Set.copyOf(List.of(trustedProxies.trim().split("\\s*,\\s*")));
    }

    @Operation(summary = "申请设备登录二维码",
        description = "设备端将 qrPayload 原样绘制成二维码。二维码有效期为 90 秒，只能领取一次。")
    @ApiResponse(responseCode = "200", description = "二维码及设备凭证",
        content = @Content(mediaType = "application/json", schema = @Schema(implementation = DeviceLoginService.Start.class)))
    @ApiResponse(responseCode = "400", description = "请求体、设备名称或序列号格式不正确",
        content = @Content(schema = @Schema(implementation = DeviceLoginError.class)))
    @ApiResponse(responseCode = "404", description = "序列号对应的器械不存在",
        content = @Content(schema = @Schema(implementation = DeviceLoginError.class)))
    @ApiResponse(responseCode = "409", description = "序列号对应的器械未启用",
        content = @Content(schema = @Schema(implementation = DeviceLoginError.class)))
    @ApiResponse(responseCode = "429", description = "申请过于频繁",
        headers = @Header(name = "Retry-After", description = "可重试前需等待的秒数", schema = @Schema(type = "integer")),
        content = @Content(schema = @Schema(implementation = DeviceLoginError.class)))
    @PostMapping("/start")
    public ResponseEntity<?> start(@Valid @RequestBody(required = false) StartBody body, HttpServletRequest request) {
        long retry = limit("start:" + clientIp(request), 60, STARTS_PER_MINUTE);
        if (retry > 0) return throttled(retry);
        return privateResponse(login.start(body == null ? null : body.deviceName(), body == null ? null : body.serialNo(),
            request.getHeader(CmDevices.KEY_HEADER)));
    }

    @Authed
    @Operation(summary = "手机扫码后预览", description = "手机端使用用户 accessToken 查询设备名称及截止时间。")
    @ApiResponse(responseCode = "200", description = "设备名称和截止时间",
        content = @Content(mediaType = "application/json", schema = @Schema(implementation = DeviceLoginService.Preview.class)))
    @ApiResponse(responseCode = "401", description = "手机端会话无效", content = @Content(schema = @Schema(implementation = DeviceLoginError.class)))
    @ApiResponse(responseCode = "404", description = "扫码请求不存在", content = @Content(schema = @Schema(implementation = DeviceLoginError.class)))
    @ApiResponse(responseCode = "409", description = "已由其他账号确认或已领取", content = @Content(schema = @Schema(implementation = DeviceLoginError.class)))
    @ApiResponse(responseCode = "410", description = "二维码已过期或取消", content = @Content(schema = @Schema(implementation = DeviceLoginError.class)))
    @PostMapping("/inspect")
    public ResponseEntity<DeviceLoginService.Preview> inspect(@CurrentUser UUID user, @RequestBody MobileBody body) {
        validateId(body.scanId());
        return privateResponse(login.inspect(body.scanId(), user));
    }

    @Authed
    @Operation(summary = "手机确认设备登录", description = "训练者扫码后点击确认即可授权，设备自动领取会话。待领取时同一账号可重试确认。")
    @ApiResponse(responseCode = "200", description = "确认成功",
        content = @Content(mediaType = "application/json", schema = @Schema(implementation = DeviceLoginConfirmation.class)))
    @ApiResponse(responseCode = "401", description = "手机端会话无效", content = @Content(schema = @Schema(implementation = DeviceLoginError.class)))
    @ApiResponse(responseCode = "404", description = "扫码请求不存在", content = @Content(schema = @Schema(implementation = DeviceLoginError.class)))
    @ApiResponse(responseCode = "409", description = "已由其他账号确认或已领取", content = @Content(schema = @Schema(implementation = DeviceLoginError.class)))
    @ApiResponse(responseCode = "410", description = "二维码已过期或取消", content = @Content(schema = @Schema(implementation = DeviceLoginError.class)))
    @PostMapping("/confirm")
    public ResponseEntity<Map<String, Boolean>> confirm(@CurrentUser UUID user, @RequestBody MobileBody body) {
        validateId(body.scanId());
        return privateResponse(login.confirm(body.scanId(), user));
    }

    @Operation(summary = "设备轮询并领取会话",
        description = "按出码接口返回的间隔轮询。pending 表示继续等待。signed_in 携带一次性的领取结果。redeemed、cancelled、expired 均应停止轮询。")
    @ApiResponse(responseCode = "200", description = "扫码状态或首次领取的设备会话",
        content = @Content(mediaType = "application/json", schema = @Schema(implementation = DeviceLoginPoll.class)))
    @ApiResponse(responseCode = "404", description = "扫码请求或设备凭证无效", content = @Content(schema = @Schema(implementation = DeviceLoginError.class)))
    @ApiResponse(responseCode = "429", description = "轮询过于频繁",
        headers = @Header(name = "Retry-After", description = "可重试前需等待的秒数", schema = @Schema(type = "integer")),
        content = @Content(schema = @Schema(implementation = DeviceLoginError.class)))
    @PostMapping("/poll")
    public ResponseEntity<?> poll(@RequestBody DeviceBody body, HttpServletRequest request) {
        validateDevice(body);
        String ip = clientIp(request);
        long retry = limit("poll:ip:" + ip, POLL_RATE_LIMIT_WINDOW_SECONDS, POLLS_PER_SOURCE);
        if (retry > 0) return throttled(retry);
        String secretHash = Times.sha256Hex(body.deviceSecret());
        retry = limit("poll:request:" + body.scanId() + ":" + secretHash, POLL_RATE_LIMIT_WINDOW_SECONDS, 3);
        if (retry > 0) return throttled(retry);
        return privateResponse(login.poll(body.scanId(), secretHash, ip, request.getHeader(CmDevices.KEY_HEADER)));
    }

    @Operation(summary = "设备取消扫码请求", description = "离开设备端扫码页面时，可取消未领取的请求。已领取的会话通过常规退出接口结束。")
    @ApiResponse(responseCode = "200", description = "当前请求已取消或到期",
        content = @Content(mediaType = "application/json", schema = @Schema(implementation = DeviceLoginCancellation.class)))
    @ApiResponse(responseCode = "404", description = "扫码请求或设备凭证无效", content = @Content(schema = @Schema(implementation = DeviceLoginError.class)))
    @ApiResponse(responseCode = "409", description = "会话已领取", content = @Content(schema = @Schema(implementation = DeviceLoginError.class)))
    @PostMapping("/cancel")
    public ResponseEntity<Map<String, Object>> cancel(@RequestBody DeviceBody body, HttpServletRequest request) {
        validateDevice(body);
        return privateResponse(login.cancel(body.scanId(), Times.sha256Hex(body.deviceSecret()),
            request.getHeader(CmDevices.KEY_HEADER)));
    }

    private long limit(String name, int seconds, int count) {
        Long retry = redis.execute(RATE_LIMIT, List.of("fitbest:device-login:" + name),
            Integer.toString(seconds), Integer.toString(count));
        if (retry == null) throw new IllegalStateException("设备登录限流服务不可用");
        return retry;
    }

    private static ResponseEntity<Map<String, Object>> throttled(long retrySeconds) {
        return ResponseEntity.status(429).cacheControl(CacheControl.noStore())
            .header(HttpHeaders.RETRY_AFTER, Long.toString(retrySeconds))
            .body(Map.of("code", 429, "message", "请求过于频繁，请稍后再试"));
    }

    private static <T> ResponseEntity<T> privateResponse(T body) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(body);
    }

    private static void validateDevice(DeviceBody body) {
        validateId(body.scanId());
        if (body.deviceSecret() == null || !body.deviceSecret().matches("[a-f0-9]{64}")) {
            throw BizException.notFound("设备登录请求不存在");
        }
    }

    private static void validateId(String scanId) {
        if (scanId == null || !scanId.matches(SCAN_ID_PATTERN)) throw BizException.notFound("设备登录请求不存在");
    }

    private String clientIp(HttpServletRequest request) {
        ServletRequest connection = request;
        while (connection instanceof ServletRequestWrapper wrapper) connection = wrapper.getRequest();
        String peer = connection.getRemoteAddr();
        // The trusted Nginx overwrites X-Real-IP with its client address.
        String forwarded = request.getHeader("X-Real-IP");
        if (trustedProxies.contains(peer) && forwarded != null && forwarded.length() <= 45
            && forwarded.matches("[0-9a-fA-F:.]+")) {
            return forwarded;
        }
        return peer;
    }
}
