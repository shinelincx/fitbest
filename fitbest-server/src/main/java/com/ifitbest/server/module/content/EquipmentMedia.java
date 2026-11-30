package com.ifitbest.server.module.content;

import java.net.URI;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;

import com.ifitbest.server.common.error.BizException;
import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.exception.SdkException;
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.S3Configuration;
import software.amazon.awssdk.services.s3.model.S3Exception;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;

@Component
public class EquipmentMedia {
    static final String VIDEO = "video/mp4";
    private static final long MAX_VIDEO_BYTES = 4L * 1024 * 1024 * 1024;
    private static final Map<String, Long> LIMITS = Map.of(VIDEO, MAX_VIDEO_BYTES,
        "image/jpeg", 5L << 20, "image/png", 5L << 20, "image/webp", 5L << 20);

    private final JdbcTemplate db;
    private final String bucket;
    private final S3Client s3;
    private final S3Presigner presigner;

    public EquipmentMedia(JdbcTemplate db,
                          @Value("${FITBEST_MEDIA_BUCKET:}") String bucket,
                          @Value("${FITBEST_MEDIA_REGION:us-east-1}") String region,
                          @Value("${FITBEST_MEDIA_ENDPOINT:}") String endpoint,
                          @Value("${FITBEST_MEDIA_ACCESS_KEY:}") String accessKey,
                          @Value("${FITBEST_MEDIA_SECRET_KEY:}") String secretKey) {
        this.db = db;
        this.bucket = bucket;
        if (bucket.isBlank()) {
            s3 = null;
            presigner = null;
            return;
        }
        var config = S3Configuration.builder().pathStyleAccessEnabled(!endpoint.isBlank())
            .checksumValidationEnabled(false).chunkedEncodingEnabled(false).build();
        var client = S3Client.builder().region(Region.of(region)).serviceConfiguration(config)
            .httpClientBuilder(UrlConnectionHttpClient.builder());
        var signer = S3Presigner.builder().region(Region.of(region)).serviceConfiguration(config);
        if (!endpoint.isBlank()) {
            client.endpointOverride(URI.create(endpoint));
            signer.endpointOverride(URI.create(endpoint));
        }
        if (!accessKey.isBlank() && !secretKey.isBlank()) {
            var credentials = StaticCredentialsProvider.create(AwsBasicCredentials.create(accessKey, secretKey));
            client.credentialsProvider(credentials);
            signer.credentialsProvider(credentials);
        }
        s3 = client.build();
        presigner = signer.build();
    }

    record Upload(UUID id, String url, String contentType) {}
    record Stored(String contentType, long byteCount, boolean ready) {}

    boolean configured() { return s3 != null; }

    Upload start(String contentType, long byteCount) {
        requireStorage();
        if (contentType == null || !LIMITS.containsKey(contentType) || byteCount <= 0 || byteCount > LIMITS.get(contentType)) {
            throw error(HttpStatus.BAD_REQUEST, "请使用 MP4、JPEG、PNG 或 WebP，视频最大 4 GiB，图片最大 5 MiB");
        }
        UUID id = UUID.randomUUID();
        try {
            var signed = presigner.presignPutObject(request -> request.signatureDuration(Duration.ofHours(2))
                .putObjectRequest(object -> object.bucket(bucket).key(key(id)).contentType(contentType)
                    .contentLength(byteCount).ifNoneMatch("*")));
            db.update("INSERT INTO equipment_media (id, content_type, byte_count) VALUES (?, ?, ?)", id, contentType, byteCount);
            return new Upload(id, signed.url().toExternalForm(), contentType);
        } catch (SdkException failure) {
            throw error(HttpStatus.BAD_GATEWAY, "对象存储未能授权上传");
        }
    }

    void complete(UUID id) {
        requireStorage();
        Stored stored = find(id);
        if (stored.ready()) return;
        try {
            var head = s3.headObject(request -> request.bucket(bucket).key(key(id)));
            if (head.contentLength() != stored.byteCount() || !stored.contentType().equals(head.contentType())) {
                throw error(HttpStatus.BAD_REQUEST, "上传的文件大小或类型与申报不符");
            }
            db.update("UPDATE equipment_media SET ready = true WHERE id = ?", id);
        } catch (S3Exception failure) {
            if (failure.statusCode() == 404) throw error(HttpStatus.CONFLICT, "文件尚未上传完成");
            throw error(HttpStatus.BAD_GATEWAY, "对象存储校验失败");
        } catch (SdkException failure) {
            throw error(HttpStatus.BAD_GATEWAY, "对象存储校验失败");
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
            return URI.create(presigner.presignGetObject(request -> request.signatureDuration(Duration.ofMinutes(30))
                .getObjectRequest(object -> object.bucket(bucket).key(key(id)))).url().toExternalForm());
        } catch (SdkException failure) {
            throw error(HttpStatus.BAD_GATEWAY, "对象存储未能授权播放");
        }
    }

    private Stored find(UUID id) {
        return db.query("SELECT content_type, byte_count, ready FROM equipment_media WHERE id = ?",
            (rs, row) -> new Stored(rs.getString(1), rs.getLong(2), rs.getBoolean(3)), id).stream().findFirst()
            .orElseThrow(() -> error(HttpStatus.NOT_FOUND, "媒体不存在"));
    }

    private void requireStorage() {
        if (s3 == null) throw error(HttpStatus.SERVICE_UNAVAILABLE, "尚未配置器械媒体对象存储");
    }

    private static String key(UUID id) {
        return "equipment-content/" + id;
    }

    private static BizException error(HttpStatus status, String message) {
        return new BizException(status.value(), message);
    }

    @PreDestroy
    void close() {
        if (s3 != null) {
            s3.close();
            presigner.close();
        }
    }
}
