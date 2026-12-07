package com.ifitbest.server.module.cm;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.ifitbest.server.common.error.BizException;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.PublicKey;
import java.security.Signature;
import java.security.interfaces.EdECPublicKey;
import java.security.spec.X509EncodedKeySpec;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.util.Base64;
import java.util.List;
import java.util.Set;

record CmSignedReport(String deviceSn, String infoId, String keyId, String sourceRole, String resultType,
                      Instant measuredAt, LocalDate measurementLocalDate, Instant issuedAt, Instant expiresAt,
                      Integer sex, Integer age, Integer height, BigDecimal weight, ObjectNode metrics,
                      ObjectNode content, byte[] signedBytes, byte[] signature) {
    static final int QR_LIMIT = 2800;
    private static final String PREFIX = "FB-CM-REPORT:v1.";
    private static final Duration MAX_LIFETIME = Duration.ofDays(7);
    private static final Set<String> FIELDS = Set.of("kind", "version", "deviceSn", "infoId", "keyId", "sourceRole",
        "resultType", "measuredAt", "measurementLocalDate", "issuedAt", "expiresAt", "sex", "ageAtMeasurement",
        "heightCm", "weightKg", "metrics");

    static CmSignedReport read(String qr, CmMeasurements measurements) {
        if (qr == null || qr.length() > QR_LIMIT || !qr.startsWith(PREFIX)) throw invalid();
        int delimiter = qr.indexOf('.', PREFIX.length());
        if (delimiter < 0) throw invalid();
        ObjectNode body = measurements.parse(decodeBase64(qr.substring(PREFIX.length(), delimiter), QR_LIMIT));
        byte[] signature = decodeBase64(qr.substring(delimiter + 1), 86);
        if (signature.length != 64) throw invalid();
        body.fields().forEachRemaining(entry -> {
            if (!FIELDS.contains(entry.getKey()) || entry.getValue().isNull()) throw invalid();
        });
        if (!"CM_REPORT".equals(CmBodyData.text(body, "kind")) || requiredInteger(body, "version", 1, 1) != 1) throw invalid();
        String serial = CmBodyData.text(body, "deviceSn");
        String infoId = CmBodyData.text(body, "infoId");
        String keyId = CmBodyData.text(body, "keyId");
        CmDevices.validateId(serial, 100, "deviceSn");
        CmDevices.validateId(infoId, 120, "infoId");
        validateKeyId(keyId);
        String role = CmBodyData.text(body, "sourceRole");
        if (!Set.of("GUEST", "LOCAL_PROFILE", "FITBEST_MEMBER").contains(role)) throw invalid();
        String result = CmBodyData.text(body, "resultType");
        if (!Set.of("composition", "weight_only").contains(result)) throw invalid();
        Instant measuredAt = instant(body, "measuredAt");
        Instant issuedAt = instant(body, "issuedAt");
        Instant expiresAt = instant(body, "expiresAt");
        LocalDate date = localDate(body, measuredAt);
        if (measuredAt.isAfter(issuedAt) || !expiresAt.isAfter(issuedAt)
            || Duration.between(issuedAt, expiresAt).compareTo(MAX_LIFETIME) > 0) throw invalid();

        BigDecimal weight = CmBodyData.number(body, "weightKg");
        if (weight == null || weight.signum() <= 0 || weight.compareTo(BigDecimal.valueOf(500)) > 0) throw invalid();
        ObjectNode metrics = body.objectNode();
        if (body.has("metrics")) {
            if (!(body.get("metrics") instanceof ObjectNode values)) throw invalid();
            values.fields().forEachRemaining(entry -> {
                validateMetric(values, entry.getKey());
                metrics.set(entry.getKey(), entry.getValue());
            });
        }
        ObjectNode content = body.deepCopy();
        content.remove(List.of("keyId", "issuedAt", "expiresAt"));
        content.set("metrics", metrics);
        return new CmSignedReport(serial, infoId, keyId, role, result, measuredAt, date, issuedAt, expiresAt,
            optionalInteger(body, "sex", 0, 1), optionalInteger(body, "ageAtMeasurement", 10, 99),
            optionalInteger(body, "heightCm", 90, 220), weight, metrics, content,
            qr.substring(0, delimiter).getBytes(StandardCharsets.US_ASCII), signature);
    }

    private static void validateMetric(ObjectNode node, String key) {
        String unit = CmBodyData.importMetricUnit(key);
        BigDecimal value = CmBodyData.number(node, key);
        int max = switch (unit) {
            case "%" -> key.contains("Rate") ? 1000 : 100;
            case "kg" -> 500;
            case "次/分钟" -> 300;
            case "岁" -> 150;
            case "kcal" -> 15_000;
            default -> 200;
        };
        if (value == null || value.signum() < 0 || value.compareTo(BigDecimal.valueOf(max)) > 0) throw invalid();
        if ("heartRate".equals(key) && (!node.get(key).isIntegralNumber() || value.signum() == 0)) throw invalid();
    }

    private static LocalDate localDate(ObjectNode body, Instant measured) {
        String value = CmBodyData.text(body, "measurementLocalDate");
        if (!value.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")) throw invalid();
        try {
            LocalDate day = LocalDate.parse(value);
            if (day.isBefore(measured.atOffset(ZoneOffset.ofHours(-12)).toLocalDate())
                || day.isAfter(measured.atOffset(ZoneOffset.ofHours(14)).toLocalDate())) throw invalid();
            return day;
        } catch (DateTimeParseException e) {
            throw invalid();
        }
    }

    private static Instant instant(ObjectNode body, String field) {
        return Instant.ofEpochMilli(requiredInteger(body, field, 1, 253402300799999L));
    }

    private static Long requiredInteger(ObjectNode body, String field, long min, long max) {
        JsonNode node = body.get(field);
        if (node == null || !node.isIntegralNumber()) throw invalid();
        return CmBodyData.integer(body, field, min, max);
    }

    private static Integer optionalInteger(ObjectNode body, String field, int min, int max) {
        return body.has(field) ? requiredInteger(body, field, min, max).intValue() : null;
    }

    static void validateKeyId(String keyId) {
        if (keyId == null || !keyId.matches("[A-Za-z0-9_-]{1,32}")) throw BizException.badRequest("keyId 格式不正确");
    }

    static byte[] decodeBase64(String text, int limit) {
        if (text == null || text.isEmpty() || text.length() > limit || !text.matches("[A-Za-z0-9_-]+")) throw invalid();
        try {
            byte[] bytes = Base64.getUrlDecoder().decode(text);
            if (!Base64.getUrlEncoder().withoutPadding().encodeToString(bytes).equals(text)) throw invalid();
            return bytes;
        } catch (IllegalArgumentException e) {
            throw invalid();
        }
    }

    static PublicKey readPublicKey(byte[] bytes) {
        try {
            PublicKey key = KeyFactory.getInstance("Ed25519").generatePublic(new X509EncodedKeySpec(bytes));
            if (key instanceof EdECPublicKey ed && "Ed25519".equals(ed.getParams().getName())) return key;
        } catch (GeneralSecurityException e) {
            // Invalid key material receives the same response as an unsupported key type.
        }
        throw BizException.badRequest("publicKey 必须为 Ed25519 的 X.509 SPKI 公钥");
    }

    boolean verifies(PublicKey key) {
        return verify(key, signedBytes, signature);
    }

    static boolean verify(PublicKey key, byte[] signedBytes, byte[] signature) {
        try {
            Signature verifier = Signature.getInstance("Ed25519");
            verifier.initVerify(key);
            verifier.update(signedBytes);
            return verifier.verify(signature);
        } catch (GeneralSecurityException e) {
            return false;
        }
    }

    private static BizException invalid() {
        return BizException.badRequest("报告二维码格式或数据不符合 v1 契约");
    }
}
