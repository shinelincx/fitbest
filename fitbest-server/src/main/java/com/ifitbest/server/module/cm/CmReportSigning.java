package com.ifitbest.server.module.cm;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.JsonNode;
import com.ifitbest.server.common.error.BizException;
import java.net.URI;
import java.net.URISyntaxException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.PublicKey;
import java.util.Arrays;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Locale;

final class CmReportSigning {
    private static final int VERSION = 1;

    enum State {
        ACTIVE, KEY_CONFLICT, REVOKED, INVALID_KEY, INVALID_PROOF, UNSUPPORTED_QR_VERSION
    }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    record Receipt(State state, Integer qrVersion, String keyId) {}

    record Enrollment(Integer version, String keyId, PublicKey key, State rejection) {
        Receipt receipt(State state) {
            return new Receipt(state, version, state == State.ACTIVE ? keyId : null);
        }
    }

    static Enrollment read(JsonNode body, String origin, String serialNo) {
        if (!body.isObject()) return new Enrollment(null, null, null, State.INVALID_KEY);
        JsonNode versionNode = body.path("qrVersion");
        Integer version = versionNode.isIntegralNumber() && versionNode.canConvertToInt() ? versionNode.intValue() : null;
        if (!Integer.valueOf(VERSION).equals(version)) {
            return new Enrollment(version, null, null, State.UNSUPPORTED_QR_VERSION);
        }

        String keyId = body.path("keyId").textValue();
        PublicKey key;
        try {
            byte[] der = CmSignedReport.decodeBase64(body.path("publicKey").textValue(), 100);
            key = CmSignedReport.readPublicKey(der);
            if (!Arrays.equals(der, key.getEncoded()) || !keyId(der).equals(keyId)) {
                return new Enrollment(version, null, null, State.INVALID_KEY);
            }
        } catch (BizException e) {
            return new Enrollment(version, null, null, State.INVALID_KEY);
        }

        try {
            byte[] proof = CmSignedReport.decodeBase64(body.path("proof").textValue(), 86);
            if (origin != null && proof.length == 64) {
                String text = "FB-CM-KEY:v1." + encode(origin) + "." + encode(serialNo) + "." + keyId;
                if (CmSignedReport.verify(key, text.getBytes(StandardCharsets.US_ASCII), proof)) {
                    return new Enrollment(version, keyId, key, null);
                }
            }
        } catch (BizException ignored) {
            // Invalid encoding is an invalid proof.
        }
        return new Enrollment(version, null, null, State.INVALID_PROOF);
    }

    static String keyId(byte[] der) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(der), 0, 16);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("缺少 SHA-256 实现", e);
        }
    }

    static String httpsOrigin(String baseUrl) {
        if (baseUrl == null) return null;
        try {
            URI base = new URI(baseUrl);
            if (!"https".equalsIgnoreCase(base.getScheme()) || base.getHost() == null || base.getUserInfo() != null
                || base.getPort() == 0 || base.getPort() > 65535) return null;
            return new URI("https", null, base.getHost().toLowerCase(Locale.ROOT),
                base.getPort() == 443 ? -1 : base.getPort(), null, null, null).toASCIIString();
        } catch (URISyntaxException e) {
            return null;
        }
    }

    private static String encode(String value) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(value.getBytes(StandardCharsets.UTF_8));
    }
}
