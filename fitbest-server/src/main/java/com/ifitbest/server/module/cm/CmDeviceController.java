package com.ifitbest.server.module.cm;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.ifitbest.server.common.error.BizException;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping(path = "/cm", produces = MediaType.APPLICATION_JSON_VALUE)
@Tag(name = "乐福 CM 设备")
public class CmDeviceController {
    private static final Logger log = LoggerFactory.getLogger(CmDeviceController.class);
    private final CmMeasurements cm;
    private final CmDevices devices;

    public CmDeviceController(CmMeasurements cm, CmDevices devices) {
        this.cm = cm;
        this.devices = devices;
    }

    public record Reply(int code, String msg, Object data) {}
    public record RegisterBody(String accountId, ReportSigningBody reportSigning) {}
    public record ReportSigningBody(Integer qrVersion, String keyId, String publicKey, String proof) {}
    public record Registered(String accountId, String userName, int userType, int userMode,
        @JsonInclude(JsonInclude.Include.NON_NULL) CmReportSigning.Receipt reportSigning) {}
    public record RegistrationReply(int code, String msg, Registered data) {}
    public record Uploaded(UUID reportId) {}
    public record UploadReply(int code, String msg, Uploaded data) {}

    @PostMapping("/register")
    @Operation(summary = "CM 设备注册及可选报告公钥登记",
        requestBody = @io.swagger.v3.oas.annotations.parameters.RequestBody(required = true,
            content = @Content(schema = @Schema(implementation = RegisterBody.class))))
    @ApiResponse(responseCode = "200", description = "设备业务回包，报告公钥状态独立返回",
        content = @Content(schema = @Schema(implementation = RegistrationReply.class)))
    public ResponseEntity<Reply> register(HttpServletRequest request) throws IOException {
        ObjectNode body = body(request);
        String serial = account(request, CmBodyData.text(body, "accountId"));
        var receipt = devices.register(serial, key(request), body.get("reportSigning"));
        return reply(200, "success", new Registered(serial, "main", 0, 2, receipt));
    }

    @PostMapping("/user/upsert")
    public ResponseEntity<Reply> upsert(HttpServletRequest request) throws IOException {
        ObjectNode body = body(request);
        cm.upsertMember(account(request, CmBodyData.text(body, "accountId")), key(request), body);
        return reply(200, "success", null);
    }

    @DeleteMapping("/user/{uid}")
    public ResponseEntity<Reply> deleteMember(@PathVariable String uid, HttpServletRequest request) {
        cm.deleteMember(account(request, null), key(request), uid);
        return reply(200, "success", null);
    }

    @PostMapping("/bodyData")
    @Operation(summary = "CM 设备上报体测并返回稳定报告 ID")
    @ApiResponse(responseCode = "200", description = "设备业务回包，首次保存与同内容重试返回相同报告 ID",
        content = @Content(schema = @Schema(implementation = UploadReply.class)))
    public ResponseEntity<Reply> upload(HttpServletRequest request) throws IOException {
        ObjectNode body = body(request);
        var reportId = cm.save(account(request, CmBodyData.text(body, "accountId")), key(request), body);
        return reply(200, "success", new Uploaded(reportId));
    }

    @DeleteMapping("/bodyData/{infoIds}")
    public ResponseEntity<Reply> deleteData(@PathVariable String infoIds, HttpServletRequest request) {
        cm.deleteMeasurements(account(request, null), key(request), infoIds);
        return reply(200, "success", null);
    }

    @GetMapping("/logOff/{accountId}")
    public ResponseEntity<Reply> logOff(@PathVariable String accountId, HttpServletRequest request) {
        if (!"GET".equals(request.getMethod())) {
            return ResponseEntity.status(405).cacheControl(CacheControl.noStore()).build();
        }
        cm.logOff(account(request, accountId), key(request));
        return reply(200, "success", null);
    }

    private ObjectNode body(HttpServletRequest request) throws IOException {
        try {
            String value = request.getContentType();
            MediaType media = value == null ? MediaType.APPLICATION_OCTET_STREAM : MediaType.parseMediaType(value);
            if (!MediaType.APPLICATION_JSON.equalsTypeAndSubtype(media)
                || (media.getCharset() != null && !StandardCharsets.UTF_8.equals(media.getCharset()))) {
                throw new BizException(415, "仅支持 UTF-8 application/json");
            }
        } catch (IllegalArgumentException e) {
            throw new BizException(415, "仅支持 UTF-8 application/json");
        }
        return cm.parse(request.getInputStream().readNBytes(64 * 1024 + 1));
    }

    private static String account(HttpServletRequest request, String asserted) {
        var headers = Collections.list(request.getHeaders("accountId"));
        if (headers.size() != 1) throw BizException.badRequest("请提供唯一的 accountId 请求头");
        String serial = headers.get(0);
        CmDevices.validateId(serial, 100, "accountId");
        if (asserted != null && !serial.equals(asserted)) throw BizException.forbidden("设备范围不匹配");
        return serial;
    }

    private static String key(HttpServletRequest request) {
        var headers = Collections.list(request.getHeaders(CmDevices.KEY_HEADER));
        if (headers.size() != 1) throw BizException.forbidden("设备凭据无效");
        return headers.get(0);
    }

    @ExceptionHandler(BizException.class)
    ResponseEntity<Reply> businessError(BizException e) {
        return reply(e.getCode(), e.getMessage(), null);
    }

    @ExceptionHandler(IOException.class)
    ResponseEntity<Reply> unreadable() {
        return reply(400, "无法读取请求体", null);
    }

    @ExceptionHandler(Exception.class)
    ResponseEntity<Reply> unexpected(Exception e) {
        log.error("CM 接口处理失败 ({})", e.getClass().getSimpleName());
        return reply(500, "服务器处理失败，请稍后重试", null);
    }

    private static ResponseEntity<Reply> reply(int code, String message, Object data) {
        return ResponseEntity.status(code == 415 ? 415 : 200).cacheControl(CacheControl.noStore())
            .body(new Reply(code, message, data));
    }
}
