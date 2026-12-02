package com.ifitbest.server.module.dooraccess;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.Map;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.ifitbest.server.common.error.BizException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
class DoorAccessSettings {
    record Credentials(String appKey, String appSecret, String developerToken, boolean encrypted, boolean internal, String appNo) {
        Credentials {
            if (appNo == null) appNo = "";
        }

        @Override public String toString() { return "DoorAccessCredentials[protected]"; }
    }
    record Application(UUID revision, boolean enabled, Credentials credentials) {}

    private final JdbcTemplate db;
    private final ObjectMapper json;
    private final String encodedKey;
    private final SecureRandom random = new SecureRandom();

    DoorAccessSettings(JdbcTemplate db, ObjectMapper json,
                       @Value("${FITBEST_HIKIOT_CONFIG_KEY:}") String encodedKey) {
        this.db = db;
        this.json = json;
        this.encodedKey = encodedKey;
    }

    Application application() {
        return db.query("SELECT revision,enabled,credentials FROM door_access_application WHERE id=1",
            (rs, row) -> new Application(rs.getObject("revision", UUID.class), rs.getBoolean("enabled"),
                decode(rs.getBytes("credentials")))).stream().findFirst().orElse(null);
    }

    Map<String, Object> status() {
        var app = application();
        return app == null ? Map.of("configured", false) : Map.of("configured", true, "enabled", app.enabled(),
            "encrypted", app.credentials().encrypted(), "internal", app.credentials().internal(),
            "appKeyHint", hint(app.credentials().appKey()), "appNo", app.credentials().appNo(),
            "revision", app.revision());
    }

    void save(Credentials incoming, boolean enabled) {
        Application app = application();
        var previous = app == null ? null : app.credentials();
        String appKey = input(incoming.appKey(), previous == null ? "" : previous.appKey());
        String appNo = input(incoming.appNo(), previous != null && appKey.equals(previous.appKey()) ? previous.appNo() : "");
        if (!appNo.isEmpty() && !appNo.matches("[A-Za-z0-9_-]{1,64}")) {
            throw BizException.badRequest("请输入有效的海康应用编号");
        }
        var credentials = new Credentials(appKey,
            input(incoming.appSecret(), previous == null ? "" : previous.appSecret()),
            input(incoming.developerToken(), previous == null ? "" : previous.developerToken()),
            incoming.encrypted(), incoming.internal(), appNo);
        if (credentials.appKey().isBlank() || credentials.appSecret().isBlank() || credentials.developerToken().isBlank()) {
            throw BizException.badRequest("请填写应用 Key、应用密钥和开发者授权凭据");
        }
        try {
            db.update("""
                INSERT INTO door_access_application(id,credentials,revision,enabled) VALUES (1,?,?,?)
                ON CONFLICT (id) DO UPDATE SET credentials=excluded.credentials, revision=excluded.revision,
                    enabled=excluded.enabled, changed_at=now()
                """, seal(json.writeValueAsBytes(credentials)), UUID.randomUUID(), enabled);
        } catch (IOException e) {
            throw new IllegalStateException("海康配置编码失败");
        }
    }

    private Credentials decode(byte[] encrypted) {
        try {
            return json.readValue(open(encrypted), Credentials.class);
        } catch (IOException e) {
            throw new IllegalStateException("海康配置无法读取");
        }
    }

    private SecretKeySpec key() {
        try {
            byte[] bytes = Base64.getDecoder().decode(encodedKey);
            if (bytes.length == 32) return new SecretKeySpec(bytes, "AES");
        } catch (IllegalArgumentException ignored) { }
        throw new BizException(503, "海康配置加密主密钥尚未部署");
    }

    private byte[] seal(byte[] plaintext) {
        byte[] nonce = new byte[12];
        random.nextBytes(nonce);
        byte[] ciphertext = crypt(Cipher.ENCRYPT_MODE, nonce, plaintext);
        return ByteBuffer.allocate(nonce.length + ciphertext.length).put(nonce).put(ciphertext).array();
    }

    private byte[] open(byte[] value) {
        ByteBuffer input = ByteBuffer.wrap(value);
        byte[] nonce = new byte[12];
        input.get(nonce);
        byte[] ciphertext = new byte[input.remaining()];
        input.get(ciphertext);
        return crypt(Cipher.DECRYPT_MODE, nonce, ciphertext);
    }

    private byte[] crypt(int mode, byte[] nonce, byte[] value) {
        try {
            var cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(mode, key(), new GCMParameterSpec(128, nonce));
            return cipher.doFinal(value);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("海康配置加解密失败");
        }
    }

    private static String input(String value, String fallback) {
        if (value == null || value.isBlank()) return fallback;
        if (value.length() > 8192) throw BizException.badRequest("海康配置字段过长");
        return value.trim();
    }

    private static String hint(String key) {
        return key.length() > 6 ? "••••" + key.substring(key.length() - 4) : "••••";
    }
}
