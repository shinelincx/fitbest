package com.ifitbest.server.module.dooraccess;

import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.Base64;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageWriteParam;
import javax.imageio.stream.MemoryCacheImageInputStream;
import javax.imageio.stream.MemoryCacheImageOutputStream;

import com.ifitbest.server.common.error.BizException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

@Component
class DoorAccessPhotos {
    private static final int MAX_CAMERA_BYTES = 5 * 1024 * 1024;
    private static final String TICKET_FORMAT = "[0-9]{10}\\.[A-Za-z0-9_-]{43}";
    private final JdbcTemplate db;
    private final DoorAccessPhotoObjects objects;
    private final TransactionTemplate independent;
    private final TransactionTemplate cleanup;
    private final String origin;
    private final String secret;
    private final SecureRandom random = new SecureRandom();

    DoorAccessPhotos(JdbcTemplate db, DoorAccessPhotoObjects objects, PlatformTransactionManager manager,
                     @Value("${FITBEST_DOOR_ACCESS_PUBLIC_ORIGIN:}") String origin,
                     @Value("${FITBEST_DOOR_ACCESS_PHOTO_KEY:}") String secret) {
        this.db = db;
        this.objects = objects;
        independent = new TransactionTemplate(manager);
        independent.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        cleanup = new TransactionTemplate(manager);
        this.origin = origin.replaceAll("/+$", "");
        this.secret = secret;
    }

    byte[] store(byte[] bytes) {
        requireSecret();
        return crypt(true, normalize(bytes));
    }

    byte[] read(byte[] bytes) {
        return crypt(false, bytes);
    }

    String storeOriginal(UUID id, byte[] bytes) {
        requireSecret();
        String key = DoorAccessPhotoObjects.PREFIX + id;
        independent.executeWithoutResult(status -> db.update("""
            INSERT INTO door_access_photo_cleanup(object_key,next_attempt) VALUES (?,now()+interval '1 hour')
            """, key));
        try {
            objects.put(key, bytes);
        } catch (IllegalStateException ex) {
            throw new BizException(503, ex.getMessage());
        }
        return key;
    }

    void retainOriginal(String key) {
        db.update("DELETE FROM door_access_photo_cleanup WHERE object_key=?", key);
    }

    void scheduleOriginalDeletion(String key) {
        db.update("""
            INSERT INTO door_access_photo_cleanup(object_key) VALUES (?)
            ON CONFLICT(object_key) DO UPDATE SET next_attempt=now()
            """, key);
    }

    @Scheduled(fixedDelay = 15000)
    void cleanupOriginals() {
        cleanup.executeWithoutResult(status -> db.query("""
            SELECT object_key FROM door_access_photo_cleanup WHERE next_attempt<=now()
              AND NOT EXISTS (SELECT 1 FROM door_access_requests r WHERE r.oss_key=object_key AND r.state='approved')
            ORDER BY next_attempt LIMIT 1 FOR UPDATE SKIP LOCKED
            """, (rs, row) -> rs.getString("object_key")).stream().findFirst().ifPresent(key -> {
                try {
                    objects.delete(key);
                    db.update("DELETE FROM door_access_photo_cleanup WHERE object_key=?", key);
                } catch (IllegalStateException ex) {
                    db.update("UPDATE door_access_photo_cleanup SET next_attempt=now()+interval '1 minute' WHERE object_key=?", key);
                }
            }));
    }

    byte[] current(UUID user, UUID photo) {
        return db.query("""
            SELECT oss_key FROM door_access_requests
             WHERE user_id=? AND id=? AND kind='face' AND state='approved' AND consent_at IS NOT NULL AND oss_key IS NOT NULL
            """, (rs, row) -> normalize(objects.read(rs.getString("oss_key"))), user, photo).stream()
            .findFirst().orElseThrow(() -> BizException.notFound("照片不可用"));
    }

    void allowDeliveryFetch(UUID photo) {
        if (photo == null) return;
        // Commit before calling 海康 because its first download can occur during the request.
        independent.executeWithoutResult(status -> db.update("""
            UPDATE door_access_requests SET fetch_until=now()+interval '15 minutes'
            WHERE id=? AND state='approved' AND consent_at IS NOT NULL AND oss_key IS NOT NULL
            """, photo));
    }

    String share(UUID id) {
        if (!origin.matches("https://[A-Za-z0-9.-]+(?::[0-9]+)?")) {
            throw new IllegalStateException("未配置门禁照片的 HTTPS 站点");
        }
        if (Boolean.TRUE.equals(db.queryForObject("""
            SELECT EXISTS(SELECT 1 FROM door_access_requests WHERE id=? AND oss_key IS NOT NULL)
            """, Boolean.class, id))) {
            // 海康 keeps the URL on the person. The database opens a new short fetch window for each delivery.
            return sharePrefix(id) + "oss." + ticket(id, 0);
        }
        long expires = Instant.now().getEpochSecond() + 900;
        return sharePrefix(id) + expires + "." + ticket(id, expires);
    }

    boolean expiredShare(UUID id, String url) {
        String ticket = sharedTicket(id, url);
        return ticket != null && !ticket.startsWith("oss.") && Long.parseLong(ticket.substring(0, 10)) <= Instant.now().getEpochSecond();
    }

    boolean isShare(UUID id, String url) {
        return sharedTicket(id, url) != null;
    }

    private String sharedTicket(UUID id, String url) {
        String prefix = sharePrefix(id);
        if (!url.startsWith(prefix)) return null;
        String ticket = url.substring(prefix.length());
        return ticket.matches(TICKET_FORMAT) || ticket.matches("oss[.][A-Za-z0-9_-]{43}") ? ticket : null;
    }

    private String sharePrefix(UUID id) {
        return origin + "/api/v1/door-access/photo/" + id + "?ticket=";
    }

    byte[] shared(UUID id, String ticket) {
        if (secret.length() >= 32 && ticket != null && ticket.matches("oss[.][A-Za-z0-9_-]{43}")
            && MessageDigest.isEqual(ticket(id, 0).getBytes(StandardCharsets.US_ASCII),
                ticket.substring(4).getBytes(StandardCharsets.US_ASCII))) {
            return db.query("""
                SELECT oss_key FROM door_access_requests
                WHERE id=? AND state='approved' AND consent_at IS NOT NULL AND fetch_until>now() AND oss_key IS NOT NULL
                """, (rs, row) -> normalize(objects.read(rs.getString("oss_key"))), id).stream()
                .findFirst().orElseThrow(() -> BizException.notFound("照片不可用"));
        }
        if (secret.length() < 32 || ticket == null || !ticket.matches(TICKET_FORMAT)) {
            throw BizException.notFound("照片不可用");
        }
        long expires = Long.parseLong(ticket.substring(0, 10));
        if (expires <= Instant.now().getEpochSecond() || !MessageDigest.isEqual(
            ticket(id, expires).getBytes(StandardCharsets.US_ASCII), ticket.substring(11).getBytes(StandardCharsets.US_ASCII))) {
            throw BizException.notFound("照片不可用");
        }
        return db.query("""
            SELECT photo FROM door_access_requests WHERE id=? AND state='approved' AND consent_at IS NOT NULL
              AND photo_until>now() AND photo IS NOT NULL
            """, (rs, row) -> read(rs.getBytes("photo")), id).stream().findFirst()
            .orElseThrow(() -> BizException.notFound("照片不可用"));
    }

    private String ticket(UUID id, long expires) {
        requireSecret();
        try {
            var mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key("link"), "HmacSHA256"));
            return Base64.getUrlEncoder().withoutPadding().encodeToString(
                mac.doFinal((id + ":" + expires).getBytes(StandardCharsets.US_ASCII)));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("无法签发门禁照片访问凭据", e);
        }
    }

    private byte[] key(String purpose) throws GeneralSecurityException {
        return MessageDigest.getInstance("SHA-256")
            .digest((purpose + ":" + secret).getBytes(StandardCharsets.UTF_8));
    }

    private byte[] crypt(boolean encrypt, byte[] bytes) {
        requireSecret();
        try {
            byte[] nonce = new byte[12];
            var input = ByteBuffer.wrap(bytes);
            if (encrypt) random.nextBytes(nonce);
            else input.get(nonce);
            var cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(encrypt ? Cipher.ENCRYPT_MODE : Cipher.DECRYPT_MODE,
                new SecretKeySpec(key("photo"), "AES"), new GCMParameterSpec(128, nonce));
            byte[] result = cipher.doFinal(bytes, input.position(), input.remaining());
            return encrypt ? ByteBuffer.allocate(nonce.length + result.length).put(nonce).put(result).array() : result;
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("门禁照片加解密失败", e);
        }
    }

    private void requireSecret() {
        if (secret.length() < 32) throw new BizException(503, "门禁照片服务尚未配置");
    }

    static byte[] normalize(byte[] bytes) {
        if (bytes.length == 0 || bytes.length > MAX_CAMERA_BYTES) throw BizException.badRequest("请选择 5MB 以内的人脸照片");
        try (var stream = new MemoryCacheImageInputStream(new ByteArrayInputStream(bytes))) {
            var readers = ImageIO.getImageReaders(stream);
            if (!readers.hasNext()) throw BizException.badRequest("无法读取人脸照片");
            var reader = readers.next();
            try {
                reader.setInput(stream);
                int width = reader.getWidth(0), height = reader.getHeight(0);
                if (Math.min(width, height) < 100 || (long) width * height > 25_000_000) {
                    throw BizException.badRequest("人脸照片尺寸不符合要求");
                }
                var source = reader.read(0);
                for (int edge : new int[]{1000, 750, 500}) {
                    double scale = Math.min(1, (double) edge / Math.max(width, height));
                    var target = new BufferedImage((int) (width * scale), (int) (height * scale), BufferedImage.TYPE_INT_RGB);
                    Graphics2D graphics = target.createGraphics();
                    graphics.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
                    graphics.drawImage(source, 0, 0, target.getWidth(), target.getHeight(), null);
                    graphics.dispose();
                    byte[] jpeg = jpeg(target);
                    if (jpeg.length < 200_000) return jpeg;
                }
                throw BizException.badRequest("人脸照片压缩后仍过大");
            } finally {
                reader.dispose();
            }
        } catch (IOException e) {
            throw BizException.badRequest("无法读取人脸照片");
        }
    }

    private static byte[] jpeg(BufferedImage image) throws IOException {
        var writer = ImageIO.getImageWritersByFormatName("jpeg").next();
        var bytes = new ByteArrayOutputStream();
        try (var output = new MemoryCacheImageOutputStream(bytes)) {
            writer.setOutput(output);
            var params = writer.getDefaultWriteParam();
            params.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
            params.setCompressionQuality(0.82f);
            writer.write(null, new IIOImage(image, null, null), params);
        } finally {
            writer.dispose();
        }
        return bytes.toByteArray();
    }
}
