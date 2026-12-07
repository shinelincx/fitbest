package com.ifitbest.server.module.cm;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.ifitbest.server.common.auth.Authed;
import com.ifitbest.server.common.auth.CurrentUser;
import com.ifitbest.server.common.error.BizException;
import com.ifitbest.server.module.cm.CmReportImports.Code;
import com.ifitbest.server.module.cm.CmReportImports.Failure;
import com.ifitbest.server.module.cm.CmReportImports.SaveMode;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletResponse;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Tag(name = "体测记录")
public class CmReportImportController {
    private static final Logger log = LoggerFactory.getLogger(CmReportImportController.class);
    private final CmMeasurements measurements;
    private final CmReportImports imports;

    public CmReportImportController(CmMeasurements measurements, CmReportImports imports) {
        this.measurements = measurements;
        this.imports = imports;
    }

    public record ImportBody(
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED, maxLength = CmSignedReport.QR_LIMIT) String qrPayload,
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED) SaveMode saveMode,
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED) UUID requestId) {}

    public record ErrorBody(String code, String message,
        @JsonInclude(JsonInclude.Include.NON_EMPTY) List<CmReportImports.Conflict> conflicts) {}

    @Authed
    @PostMapping(value = "/api/v1/me/body-measurements/import", consumes = MediaType.APPLICATION_JSON_VALUE)
    @Operation(summary = "手机扫码导入本人 CM 体测报告",
        requestBody = @io.swagger.v3.oas.annotations.parameters.RequestBody(required = true,
            content = @Content(schema = @Schema(implementation = ImportBody.class))))
    @ApiResponse(responseCode = "200", description = "归档成功或同一用户重试",
        content = @Content(schema = @Schema(implementation = CmReportImports.Result.class)))
    @ApiResponse(responseCode = "400", description = "INVALID_REPORT_PAYLOAD",
        content = @Content(schema = @Schema(implementation = ErrorBody.class)))
    @ApiResponse(responseCode = "401", description = "LOGIN_REQUIRED",
        content = @Content(schema = @Schema(implementation = ErrorBody.class)))
    @ApiResponse(responseCode = "403", description = "REPORT_UNAVAILABLE",
        content = @Content(schema = @Schema(implementation = ErrorBody.class)))
    @ApiResponse(responseCode = "409", description = "PROFILE_REVIEW_REQUIRED / REPORT_ALREADY_CLAIMED / REPORT_CONTENT_CONFLICT",
        content = @Content(schema = @Schema(implementation = ErrorBody.class)))
    @ApiResponse(responseCode = "410", description = "REPORT_CODE_EXPIRED / REPORT_DELETED",
        content = @Content(schema = @Schema(implementation = ErrorBody.class)))
    @ApiResponse(responseCode = "422", description = "REPORT_DATA_INCOMPLETE",
        content = @Content(schema = @Schema(implementation = ErrorBody.class)))
    public ResponseEntity<CmReportImports.Result> archive(@CurrentUser UUID userId, @RequestBody byte[] body,
        HttpServletResponse response) {
        var json = measurements.parse(body);
        if (json.size() != 3 || !json.hasNonNull("qrPayload") || !json.hasNonNull("saveMode")
            || !json.hasNonNull("requestId")) throw new Failure(Code.INVALID_REPORT_PAYLOAD);
        UUID requestId;
        try {
            String id = CmBodyData.text(json, "requestId");
            requestId = UUID.fromString(id);
            if (!requestId.toString().equalsIgnoreCase(id)) throw new IllegalArgumentException();
        } catch (IllegalArgumentException e) {
            throw new Failure(Code.INVALID_REPORT_PAYLOAD);
        }
        response.setHeader("X-Request-Id", requestId.toString());
        CmSignedReport report = null;
        try {
            var mode = SaveMode.valueOf(CmBodyData.text(json, "saveMode"));
            report = CmSignedReport.read(CmBodyData.text(json, "qrPayload"), measurements);
            var result = imports.archive(userId, report, mode);
            logOutcome(requestId, report, result.reportId(), 200, "OK", null);
            return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(result);
        } catch (Failure e) {
            logOutcome(requestId, report, e.reportId, e.code.status, e.code.name(), e.reason);
            throw e;
        } catch (IllegalArgumentException | BizException e) {
            logOutcome(requestId, report, null, 400, Code.INVALID_REPORT_PAYLOAD.name(), null);
            throw new Failure(Code.INVALID_REPORT_PAYLOAD);
        }
    }

    private static void logOutcome(UUID requestId, CmSignedReport report, UUID reportId, int status, String code, String reason) {
        log.info("CM import requestId={} status={} code={} reason={} deviceSn={} keyId={} infoId={} reportId={}",
            requestId, status, code, reason, report == null ? null : report.deviceSn(), report == null ? null : report.keyId(),
            report == null ? null : report.infoId(), reportId);
    }

    @ExceptionHandler(Failure.class)
    ResponseEntity<ErrorBody> failure(Failure failure) {
        return ResponseEntity.status(failure.code.status).cacheControl(CacheControl.noStore().cachePrivate())
            .body(new ErrorBody(failure.code.name(), failure.code.message, failure.conflicts));
    }

    @ExceptionHandler(BizException.class)
    ResponseEntity<ErrorBody> nativeFailure(BizException error) {
        Code code = switch (error.getCode()) {
            case 401 -> Code.LOGIN_REQUIRED;
            case 403 -> Code.REPORT_UNAVAILABLE;
            default -> Code.INVALID_REPORT_PAYLOAD;
        };
        return failure(new Failure(code));
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    ResponseEntity<ErrorBody> unreadableBody() {
        return failure(new Failure(Code.INVALID_REPORT_PAYLOAD));
    }
}
