package com.ifitbest.server.module.content;

import java.net.URI;
import java.time.Duration;
import java.time.Instant;
import java.util.Date;
import java.util.Map;
import java.util.UUID;

import com.aliyun.oss.ClientBuilderConfiguration;
import com.aliyun.oss.ClientException;
import com.aliyun.oss.HttpMethod;
import com.aliyun.oss.OSS;
import com.aliyun.oss.OSSClientBuilder;
import com.aliyun.oss.OSSException;
import com.aliyun.oss.common.auth.DefaultCredentialProvider;
import com.aliyun.oss.common.comm.SignVersion;
import com.aliyun.oss.model.GeneratePresignedUrlRequest;
import com.aliyun.oss.model.ResponseHeaderOverrides;
import com.ifitbest.server.common.error.BizException;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
public class EquipmentMedia {
    private static final Logger log = LoggerFactory.getLogger(EquipmentMedia.class);
    static final String VIDEO = "video/mp4";
    private static final long MAX_VIDEO_BYTES = 4L * 1024 * 1024 * 1024;
    private static final Map<String, Long> LIMITS = Map.of(VIDEO, MAX_VIDEO_BYTES,
        "image/jpeg", 5L << 20, "image/png", 5L << 20, "image/webp", 5L << 20);

    private final JdbcTemplate db;
    private final String bucket;
    private final OSS oss;

    public EquipmentMedia(JdbcTemplate db,
                          @Value("${FITBEST_OSS_BUCKET:}") String bucket,
                          @Value("${FITBEST_OSS_REGION:}") String region,
                          @Value("${FITBEST_OSS_ENDPOINT:}") String endpoint,
                          @Value("${FITBEST_OSS_ACCESS_KEY_ID:}") String accessKey,
                          @Value("${FITBEST_OSS_ACCESS_KEY_SECRET:}") String secretKey,
                          @Value("${FITBEST_OSS_CNAME:false}") boolean cname) {
        this.db = db;
        this.bucket = bucket;
        if (bucket.isBlank() || region.isBlank() || endpoint.isBlank() || accessKey.isBlank() || secretKey.isBlank()) {
            oss = null;
            return;
        }
        var config = new ClientBuilderConfiguration();
        config.setSignatureVersion(SignVersion.V4);
        config.setSupportCname(cname);
        oss = OSSClientBuilder.create().endpoint(endpoint).region(region)
            .credentialsProvider(new DefaultCredentialProvider(accessKey, secretKey))
            .clientConfiguration(config).build();
        log.info("Equipment media OSS configuration loaded");
    }

    record Upload(UUID id, String url, String contentType, Map<String, String> headers) {}
    record Stored(String contentType, long byteCount, boolean ready) {}

    boolean configured() { return oss != null; }

    Upload start(String contentType, long byteCount) {
        requireStorage();
        if (contentType == null || !LIMITS.containsKey(contentType) || byteCount <= 0 || byteCount > LIMITS.get(contentType)) {
            throw error(HttpStatus.BAD_REQUEST, "请使用 MP4、JPEG、PNG 或 WebP，视频最大 4 GiB，图片最大 5 MiB");
        }
        UUID id = UUID.randomUUID();
        try {
            var request = signedRequest(id, HttpMethod.PUT, Duration.ofHours(2));
            request.setContentType(contentType);
            request.addHeader("Content-Length", Long.toString(byteCount));
            request.addAdditionalHeaderName("content-length");
            request.addHeader("x-oss-forbid-overwrite", "true");
            String signed = oss.generatePresignedUrl(request).toExternalForm();
            db.update("INSERT INTO equipment_media (id, content_type, byte_count) VALUES (?, ?, ?)", id, contentType, byteCount);
            return new Upload(id, signed, contentType, Map.of("Content-Type", contentType, "x-oss-forbid-overwrite", "true"));
        } catch (OSSException | ClientException failure) {
            throw error(HttpStatus.BAD_GATEWAY, "阿里云 OSS 未能授权上传");
        }
    }

    void complete(UUID id) {
        requireStorage();
        Stored stored = find(id);
        if (stored.ready()) return;
        try {
            var head = oss.getObjectMetadata(bucket, key(id));
            if (head.getContentLength() != stored.byteCount() || !stored.contentType().equals(head.getContentType())) {
                throw error(HttpStatus.BAD_REQUEST, "上传的文件大小或类型与申报不符");
            }
            db.update("UPDATE equipment_media SET ready = true WHERE id = ?", id);
        } catch (OSSException failure) {
            if ("NoSuchKey".equals(failure.getErrorCode())) throw error(HttpStatus.CONFLICT, "文件尚未上传完成");
            throw error(HttpStatus.BAD_GATEWAY, "阿里云 OSS 校验失败");
        } catch (ClientException failure) {
            throw error(HttpStatus.BAD_GATEWAY, "阿里云 OSS 校验失败");
        }
    }

    Stored ready(UUID id) {
        Stored stored = find(id);
        if (!stored.ready()) throw error(HttpStatus.CONFLICT, "媒体尚未上传完成");
        return stored;
    }

    URI playback(UUID id) {
        requireStorage();
        ready(id);
        try {
            var request = signedRequest(id, HttpMethod.GET, Duration.ofMinutes(30));
            var response = new ResponseHeaderOverrides();
            response.setContentDisposition("inline");
            request.setResponseHeaders(response);
            return URI.create(oss.generatePresignedUrl(request).toExternalForm());
        } catch (OSSException | ClientException failure) {
            throw error(HttpStatus.BAD_GATEWAY, "阿里云 OSS 未能授权播放");
        }
    }

    private GeneratePresignedUrlRequest signedRequest(UUID id, HttpMethod method, Duration duration) {
        var request = new GeneratePresignedUrlRequest(bucket, key(id), method);
        request.setExpiration(Date.from(Instant.now().plus(duration)));
        return request;
    }

    private Stored find(UUID id) {
        return db.query("SELECT content_type, byte_count, ready FROM equipment_media WHERE id = ?",
            (rs, row) -> new Stored(rs.getString(1), rs.getLong(2), rs.getBoolean(3)), id).stream().findFirst()
            .orElseThrow(() -> error(HttpStatus.NOT_FOUND, "媒体不存在"));
    }

    private void requireStorage() {
        if (oss == null) throw error(HttpStatus.SERVICE_UNAVAILABLE, "尚未配置器械媒体的阿里云 OSS");
    }

    private static String key(UUID id) {
        return "equipment-content/" + id;
    }

    private static BizException error(HttpStatus status, String message) {
        return new BizException(status.value(), message);
    }

    @PreDestroy
    void close() {
        if (oss != null) oss.shutdown();
    }
}
