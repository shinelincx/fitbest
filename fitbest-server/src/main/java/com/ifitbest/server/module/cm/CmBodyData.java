package com.ifitbest.server.module.cm;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.ifitbest.server.common.error.BizException;
import com.ifitbest.server.common.util.Times;
import com.ifitbest.server.infra.persistence.User;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

record CmBodyData(String infoId, UUID uid, OffsetDateTime measuredAt, Integer sex, Integer age, BigDecimal height,
                  BigDecimal weight, BigDecimal fat, BigDecimal bmi, Integer heartRate, String result, ObjectNode data) {

    private static final Set<String> NON_MEASUREMENT_FIELDS = Set.of("flag", "tlogtraceid", "traceid", "requestid",
        "accesstoken", "refreshtoken", "token", "devicesecret", "devicekey", "xfitbestcmkey", "authorization", "sign");
    private static final String[] PART_IDS = {"LeftArm", "RightArm", "LeftLeg", "RightLeg", "Trunk"};
    private static final String[] PART_NAMES = {"左臂", "右臂", "左腿", "右腿", "躯干"};
    private static final MetricField BMI = new MetricField("bmi", "BMI", "");
    private static final MetricField HEART_RATE = new MetricField("heartRate", "心率", "次/分钟");
    private static final MetricField[] COMPOSITION = {
        new MetricField("fat", "体脂率", "%"), new MetricField("bodyFatKg", "体脂肪量", "kg"),
        new MetricField("muscleKg", "肌肉量", "kg"), new MetricField("skeletalMuscleKg", "骨骼肌量", "kg"),
        new MetricField("musclePercentage", "肌肉率", "%"), new MetricField("waterKg", "水分量", "kg"),
        new MetricField("waterPercentage", "体水分率", "%"), new MetricField("waterICWKg", "细胞内水分", "kg"),
        new MetricField("waterECWKg", "细胞外水分", "kg"), new MetricField("proteinKg", "蛋白质量", "kg"),
        new MetricField("proteinPercentage", "蛋白质率", "%"), new MetricField("mineralKg", "矿物质量", "kg"),
        new MetricField("boneKg", "骨量", "kg"), new MetricField("loseFatWeightKg", "去脂体重", "kg"),
        new MetricField("vfPercentage", "内脏脂肪率", "%"), new MetricField("visceralFat", "内脏脂肪等级", ""),
        new MetricField("bmr", "基础代谢", "kcal"), new MetricField("bodyScore", "身体评分", ""),
        new MetricField("bodyAge", "身体年龄", "岁")
    };
    private record MetricField(String key, String label, String unit) {}
    record Metric(String key, String label, String unit, BigDecimal value) {}
    record MetricGroup(String label, List<Metric> metrics) {}

    static CmBodyData read(ObjectNode input) {
        removeMetadata(input);
        String infoId = text(input, "infoId");
        CmDevices.validateId(infoId, 120, "infoId");
        UUID uid = uid(text(input, "uid"));
        BigDecimal weight = number(input, "weightKg");
        if (weight == null || weight.signum() < 0) throw BizException.badRequest("weightKg 格式不正确");
        Long timestamp = integer(input, "timestamp", 0, 253402300799999L);
        var measuredAt = timestamp == null || timestamp == 0 ? null
            : Instant.ofEpochMilli(timestamp).atOffset(ZoneOffset.UTC);
        Integer sex = intValue(input, "sex", Short.MIN_VALUE, Short.MAX_VALUE);
        Integer age = intValue(input, "age", Short.MIN_VALUE, Short.MAX_VALUE);
        BigDecimal height = positive(number(input, "height"));
        BigDecimal fat = percentage(number(input, "fat"));
        BigDecimal bmi = positive(number(input, "bmi"));
        Integer heartRate = intValue(input, "heartRate", Integer.MIN_VALUE, Integer.MAX_VALUE);
        Integer error = intValue(input, "errorType", Integer.MIN_VALUE, Integer.MAX_VALUE);
        boolean composition = fat != null || positive(number(input, "bodyFatKg")) != null
            || positive(number(input, "muscleKg")) != null || positive(number(input, "skeletalMuscleKg")) != null
            || percentage(number(input, "waterPercentage")) != null || positive(number(input, "waterKg")) != null;
        String result = weight.signum() == 0 ? "failed"
            : composition ? "composition" : error != null && error != 0 ? "failed" : "weight_only";
        return new CmBodyData(infoId, uid, measuredAt, sex, age, height, weight, fat, bmi,
            heartRate == null || heartRate <= 0 ? null : heartRate, result, input);
    }

    void applyTo(User user) {
        if (measuredAt == null || measuredAt.isAfter(OffsetDateTime.now(ZoneOffset.UTC).plusMinutes(5))
            || "failed".equals(result)) return;
        boolean composition = "composition".equals(result);
        var rawMuscle = data.path("muscleKg");
        BigDecimal muscle = rawMuscle.isNumber() ? positive(rawMuscle.decimalValue()) : null;
        // Keep the device precision in history; height and weight in the profile have one decimal place.
        BigDecimal profileWeight = weight.setScale(1, RoundingMode.HALF_UP);
        boolean applyWeight = profileWeight.signum() > 0 && weight.compareTo(BigDecimal.valueOf(500)) <= 0
            && newerThan(user.getWeightEnteredAt());
        boolean applyHeight = composition && height != null && height.compareTo(BigDecimal.valueOf(50)) >= 0
            && height.compareTo(BigDecimal.valueOf(250)) <= 0
            && newerThan(user.getHeightEnteredAt());
        boolean applyFat = composition && fat != null && newerThan(user.getFatEnteredAt());
        boolean applyMuscle = composition && muscle != null && muscle.compareTo(BigDecimal.valueOf(500)) <= 0
            && newerThan(user.getMuscleEnteredAt());
        boolean fillSex = composition && user.getGender() == null && sex != null && (sex == 0 || sex == 1);
        if (applyWeight) {
            user.setWeightKg(profileWeight);
            user.setWeightEnteredAt(measuredAt);
        }
        if (applyHeight) {
            user.setHeightCm(height.setScale(1, RoundingMode.HALF_UP));
            user.setHeightEnteredAt(measuredAt);
        }
        if (applyFat) {
            user.setFatPercentage(fat);
            user.setFatEnteredAt(measuredAt);
        }
        if (applyMuscle) {
            user.setMuscleKg(muscle);
            user.setMuscleEnteredAt(measuredAt);
        }
        if (fillSex) user.setGender(sex == 0 ? "female" : "male");
        if (applyWeight || applyHeight || applyFat || applyMuscle || fillSex) user.setUpdatedAt(Times.nowUtc());
    }

    private boolean newerThan(OffsetDateTime current) {
        return current == null || measuredAt.isAfter(current);
    }

    static String text(JsonNode body, String field) {
        JsonNode value = body.get(field);
        if (value == null || !value.isTextual()) throw BizException.badRequest(field + " 格式不正确");
        return value.textValue();
    }

    static UUID uid(String value) {
        try {
            UUID id = UUID.fromString(value);
            if (!id.toString().equalsIgnoreCase(value)) throw new IllegalArgumentException();
            return id;
        } catch (IllegalArgumentException e) {
            throw BizException.badRequest("uid 格式不正确");
        }
    }

    static BigDecimal number(JsonNode body, String field) {
        var value = body.get(field);
        if (value == null || value.isNull()) return null;
        if (!value.isNumber() || value.decimalValue().precision() > 100 || Math.abs((long) value.decimalValue().scale()) > 100) {
            throw BizException.badRequest(field + " 格式不正确");
        }
        return value.decimalValue();
    }

    static Long integer(JsonNode body, String field, long min, long max) {
        BigDecimal number = number(body, field);
        if (number == null) return null;
        try {
            long value = number.longValueExact();
            if (value >= min && value <= max) return value;
        } catch (ArithmeticException ignored) {
            // Rejected below using the same response as an out-of-range integer.
        }
        throw BizException.badRequest(field + " 格式不正确");
    }

    private static Integer intValue(JsonNode body, String field, int min, int max) {
        Long value = integer(body, field, min, max);
        return value == null ? null : value.intValue();
    }

    private static BigDecimal positive(BigDecimal value) {
        return value != null && value.signum() > 0 ? value : null;
    }

    private static BigDecimal percentage(BigDecimal value) {
        return value != null && value.signum() > 0 && value.compareTo(BigDecimal.valueOf(100)) <= 0 ? value : null;
    }

    private static void removeMetadata(JsonNode data) {
        if (data.isObject()) {
            var fields = data.fields();
            while (fields.hasNext()) {
                var field = fields.next();
                String key = field.getKey().toLowerCase(Locale.ROOT).replaceAll("[-_]", "");
                if (NON_MEASUREMENT_FIELDS.contains(key)) fields.remove();
                else removeMetadata(field.getValue());
            }
        } else if (data.isArray()) {
            data.forEach(CmBodyData::removeMetadata);
        }
    }

    static List<MetricGroup> metrics(JsonNode data, String result) {
        List<MetricGroup> groups = new ArrayList<>();
        List<Metric> overview = new ArrayList<>();
        addMetric(overview, data, BMI);
        addMetric(overview, data, HEART_RATE);
        if (!overview.isEmpty()) groups.add(new MetricGroup("其他指标", overview));
        if (!"composition".equals(result)) return groups;

        List<Metric> composition = new ArrayList<>();
        for (MetricField field : COMPOSITION) addMetric(composition, data, field);
        if (!composition.isEmpty()) groups.add(new MetricGroup("身体成分", composition));
        for (int i = 0; i < PART_IDS.length; i++) {
            String part = PART_IDS[i];
            List<Metric> metrics = new ArrayList<>();
            for (MetricField field : segmentFields(part)) addMetric(metrics, data, field);
            if (!metrics.isEmpty()) groups.add(new MetricGroup(PART_NAMES[i], metrics));
        }
        return groups;
    }

    private static List<MetricField> segmentFields(String part) {
        return List.of(new MetricField("bodyFatKg" + part, "体脂肪量", "kg"),
            new MetricField("bodyFatRate" + part, "体脂肪比例", "%"),
            new MetricField("muscleKg" + part, "肌肉量", "kg"),
            new MetricField("muscleRate" + part, "肌肉比例", "%"));
    }

    static String importMetricUnit(String key) {
        if (BMI.key().equals(key)) return BMI.unit();
        if (HEART_RATE.key().equals(key)) return HEART_RATE.unit();
        for (MetricField field : COMPOSITION) if (field.key().equals(key)) return field.unit();
        for (String part : PART_IDS) {
            for (MetricField field : segmentFields(part)) if (field.key().equals(key)) return field.unit();
        }
        throw BizException.badRequest("报告包含不支持的指标");
    }

    private static void addMetric(List<Metric> metrics, JsonNode data, MetricField field) {
        JsonNode node = data.get(field.key());
        if (node == null || !node.isNumber()) return;
        BigDecimal value = "%".equals(field.unit()) && !field.key().contains("Rate")
            ? percentage(node.decimalValue()) : positive(node.decimalValue());
        if (value != null) metrics.add(new Metric(field.key(), field.label(), field.unit(), value));
    }
}
