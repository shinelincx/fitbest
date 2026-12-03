package com.ifitbest.server.module.dooraccess;

import java.io.ByteArrayInputStream;
import java.io.IOException;

import com.aliyun.oss.ClientBuilderConfiguration;
import com.aliyun.oss.ClientException;
import com.aliyun.oss.OSS;
import com.aliyun.oss.OSSClientBuilder;
import com.aliyun.oss.OSSException;
import com.aliyun.oss.common.auth.DefaultCredentialProvider;
import com.aliyun.oss.common.comm.SignVersion;
import com.aliyun.oss.model.ObjectMetadata;
import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
class DoorAccessPhotoObjects {
    static final String PREFIX = "faces/";
    private final String bucket;
    private final OSS oss;

    DoorAccessPhotoObjects(@Value("${FITBEST_DOOR_OSS_BUCKET:${FITBEST_OSS_BUCKET:}}") String bucket,
                           @Value("${FITBEST_DOOR_OSS_REGION:${FITBEST_OSS_REGION:}}") String region,
                           @Value("${FITBEST_DOOR_OSS_ENDPOINT:${FITBEST_OSS_ENDPOINT:}}") String endpoint,
                           @Value("${FITBEST_DOOR_OSS_ACCESS_KEY_ID:${FITBEST_OSS_ACCESS_KEY_ID:}}") String accessKey,
                           @Value("${FITBEST_DOOR_OSS_ACCESS_KEY_SECRET:${FITBEST_OSS_ACCESS_KEY_SECRET:}}") String secret,
                           @Value("${FITBEST_DOOR_OSS_CNAME:${FITBEST_OSS_CNAME:false}}") boolean cname) {
        this.bucket = bucket;
        if (bucket.isBlank() || region.isBlank() || endpoint.isBlank() || accessKey.isBlank() || secret.isBlank()) {
            oss = null;
            return;
        }
        var config = new ClientBuilderConfiguration();
        config.setSignatureVersion(SignVersion.V4);
        config.setSupportCname(cname);
        oss = OSSClientBuilder.create().endpoint(endpoint).region(region)
            .credentialsProvider(new DefaultCredentialProvider(accessKey, secret))
            .clientConfiguration(config).build();
    }

    void put(String key, byte[] original) {
        var metadata = new ObjectMetadata();
        metadata.setContentLength(original.length);
        metadata.setContentType("application/octet-stream");
        metadata.setServerSideEncryption(ObjectMetadata.AES_256_SERVER_SIDE_ENCRYPTION);
        try {
            client(key).putObject(bucket, key, new ByteArrayInputStream(original), metadata);
        } catch (OSSException | ClientException ex) {
            throw new IllegalStateException("门禁人脸原图保存失败");
        }
    }

    byte[] read(String key) {
        try (var object = client(key).getObject(bucket, key); var body = object.getObjectContent()) {
            byte[] original = body.readNBytes(5 * 1024 * 1024 + 1);
            if (original.length > 5 * 1024 * 1024) throw new IllegalStateException("门禁照片超出大小限制");
            return original;
        } catch (OSSException | ClientException | IOException ex) {
            throw new IllegalStateException("门禁人脸原图读取失败");
        }
    }

    void delete(String key) {
        try {
            client(key).deleteObject(bucket, key);
        } catch (OSSException | ClientException ex) {
            throw new IllegalStateException("门禁人脸原图待清理");
        }
    }

    @PreDestroy
    void shutdown() {
        if (oss != null) oss.shutdown();
    }

    private OSS client(String key) {
        if (oss == null) throw new IllegalStateException("门禁照片 OSS 尚未配置");
        if (!key.matches(PREFIX + "[a-f0-9-]{36}")) throw new IllegalStateException("无效的门禁照片存储引用");
        return oss;
    }
}
