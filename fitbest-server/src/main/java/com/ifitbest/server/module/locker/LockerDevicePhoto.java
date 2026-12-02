package com.ifitbest.server.module.locker;

import static com.ifitbest.server.common.error.BizException.badRequest;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.multipart.MultipartFile;

@Component
class LockerDevicePhoto {
    private static final int MAX_BYTES = 512 * 1024;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
    private final ObjectMapper json;
    private final URI endpoint;
    private final String device;
    private final String authorization;

    LockerDevicePhoto(ObjectMapper json, @Value("${FITBEST_LOCKER_FACE_HTTPS_ORIGIN:}") String origin,
                      @Value("${FITBEST_LOCKER_FACE_DEVICE_KEY:}") String device, @Value("${FITBEST_LOCKER_FACE_AUTHORIZATION:}") String authorization) {
        this.json = json;
        this.device = device;
        this.authorization = authorization;
        if (origin.isBlank() && device.isBlank() && authorization.isBlank()) {
            endpoint = null;
        } else {
            URI uri = URI.create(origin);
            if (!"https".equals(uri.getScheme()) || uri.getHost() == null || uri.getUserInfo() != null
                    || uri.getQuery() != null || uri.getFragment() != null
                    || (!uri.getPath().isEmpty() && !"/".equals(uri.getPath()))
                    || device.isBlank() || authorization.isBlank()) {
                throw new IllegalArgumentException("Invalid locker photo endpoint configuration");
            }
            endpoint = uri.resolve("/user/upload/face");
        }
    }

    boolean configured(String key) {
        return endpoint != null && device.equals(key);
    }

    record Image(byte[] bytes, String mime, String filename) {
        static Image from(MultipartFile file) throws IOException {
            if (file == null || file.isEmpty() || file.getSize() > MAX_BYTES) {
                throw badRequest("请提交不超过 512 KB 的 PNG 或 JPEG 头像");
            }
            byte[] bytes = file.getBytes();
            if (bytes.length >= 8 && bytes[0] == (byte)0x89 && bytes[1] == 'P' && bytes[2] == 'N' && bytes[3] == 'G'
                    && bytes[4] == '\r' && bytes[5] == '\n' && bytes[6] == 0x1a && bytes[7] == '\n') {
                return new Image(bytes,"image/png","photo.png");
            }
            if (bytes.length >= 3 && bytes[0] == (byte)0xff && bytes[1] == (byte)0xd8 && bytes[2] == (byte)0xff) {
                return new Image(bytes,"image/jpeg","photo.jpg");
            }
            throw badRequest("请提交不超过 512 KB 的 PNG 或 JPEG 头像");
        }
    }

    JsonNode upload(String key, String userId, Image image, Instant deadline) {
        if (!configured(key)) return null;
        Duration limit = Duration.between(Instant.now(),deadline);
        if (limit.isZero() || limit.isNegative()) return null;
        String boundary = "fitbest-" + UUID.randomUUID();
        byte[] prefix = ("--" + boundary + "\r\nContent-Disposition: form-data; name=\"userId\"\r\n\r\n"
            + userId + "\r\n--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\""
            + image.filename() + "\"\r\nContent-Type: " + image.mime() + "\r\n\r\n").getBytes(StandardCharsets.UTF_8);
        byte[] suffix = ("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8);
        HttpRequest request = HttpRequest.newBuilder(endpoint).timeout(limit)
            .header("Authorization",authorization).header("Content-Type","multipart/form-data; boundary=" + boundary)
            .POST(HttpRequest.BodyPublishers.ofByteArrays(java.util.List.of(prefix,image.bytes(),suffix))).build();
        try {
            var response = http.send(request,HttpResponse.BodyHandlers.ofByteArray());
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                return json.createObjectNode().put("code",response.statusCode());
            }
            if (response.body().length > 65536) return null;
            return json.readTree(response.body());
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            return null;
        } catch (IOException unavailable) {
            return null;
        }
    }
}
