package com.ifitbest.server.module.cm;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.ifitbest.server.common.error.BizException;
import com.ifitbest.server.common.util.Times;
import com.ifitbest.server.infra.persistence.User;
import io.swagger.v3.oas.annotations.media.Schema;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.Period;
import java.time.format.DateTimeParseException;
import java.util.Objects;
import java.util.Set;

record CmProfilePatch(
    @Schema(requiredMode = Schema.RequiredMode.REQUIRED) String deviceSn,
    @Schema(requiredMode = Schema.RequiredMode.REQUIRED, pattern = "[a-f0-9]{32}") String scanId,
    @Schema(description = "0 女，1 男", allowableValues = {"0", "1"}) Integer sex,
    @Schema(description = "完整生日，按上海业务日计算 10–99 周岁") LocalDate birthDate,
    @Schema(description = "身高 cm，最多一位小数", minimum = "90", maximum = "220") BigDecimal heightCm) {

    private static final Set<String> FIELDS = Set.of("deviceSn", "scanId", "sex", "birthDate", "heightCm");

    static CmProfilePatch read(ObjectNode body, LocalDate today) {
        body.fields().forEachRemaining(field -> {
            if (!FIELDS.contains(field.getKey())) throw BizException.badRequest("请求包含不支持的字段");
            if (field.getValue().isNull()) throw BizException.badRequest(field.getKey() + " 不能为 null");
        });
        String deviceSn = CmBodyData.text(body, "deviceSn");
        String scanId = CmBodyData.text(body, "scanId");
        Integer sex = null;
        if (body.has("sex")) {
            var value = body.get("sex");
            if (!value.isIntegralNumber() || !value.canConvertToInt() || value.intValue() < 0 || value.intValue() > 1) {
                throw BizException.badRequest("sex 必须是整数 0 或 1");
            }
            sex = value.intValue();
        }
        LocalDate birthDate = body.has("birthDate") ? parseBirthDate(CmBodyData.text(body, "birthDate"), today) : null;
        BigDecimal height = CmBodyData.number(body, "heightCm");
        if (height != null && (height.compareTo(BigDecimal.valueOf(90)) < 0
            || height.compareTo(BigDecimal.valueOf(220)) > 0 || height.stripTrailingZeros().scale() > 1)) {
            throw BizException.badRequest("heightCm 必须在 90 到 220 cm 之间，最多一位小数");
        }
        if (sex == null && birthDate == null && height == null) {
            throw BizException.badRequest("至少提交 sex、birthDate、heightCm 中的一项");
        }
        return new CmProfilePatch(deviceSn, scanId, sex, birthDate, height);
    }

    private static LocalDate parseBirthDate(String value, LocalDate today) {
        if (!value.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")) {
            throw BizException.badRequest("birthDate 必须是 YYYY-MM-DD 格式");
        }
        LocalDate date;
        try {
            date = LocalDate.parse(value);
        } catch (DateTimeParseException e) {
            throw BizException.badRequest("birthDate 必须是有效的日历日期");
        }
        if (date.isAfter(today)) throw BizException.badRequest("birthDate 不能晚于今天");
        int age = Period.between(date, today).getYears();
        if (age < 10 || age > 99) throw BizException.badRequest("birthDate 对应年龄须在 10 到 99 周岁之间");
        return date;
    }

    void fill(User user) {
        String gender = sex == null ? null : sex == 0 ? "female" : "male";
        if (gender != null && user.getGender() != null && !gender.equals(user.getGender())) {
            throw BizException.conflict("sex 已填写，请在手机端核对");
        }
        if (birthDate != null) {
            if (user.getBirthDate() != null && !birthDate.equals(user.getBirthDate())) {
                throw BizException.conflict("birthDate 已填写，请在手机端核对");
            }
            if (user.getBirthDate() == null && user.getBirthYear() != null && birthDate.getYear() != user.getBirthYear()) {
                throw BizException.conflict("birthDate 与现有出生年份不一致，请在手机端核对");
            }
        }
        if (heightCm != null && user.getHeightCm() != null && heightCm.compareTo(user.getHeightCm()) != 0) {
            throw BizException.conflict("heightCm 已填写，请在手机端核对");
        }

        boolean addGender = gender != null && user.getGender() == null;
        boolean addBirthday = birthDate != null && (user.getBirthDate() == null
            || !Objects.equals(user.getBirthYear(), birthDate.getYear()));
        boolean addHeight = heightCm != null && user.getHeightCm() == null;
        if (addGender) user.setGender(gender);
        if (addBirthday) {
            user.setBirthDate(birthDate);
            user.setBirthYear(birthDate.getYear());
        }
        if (addHeight) {
            user.setHeightCm(heightCm);
            user.setHeightEnteredAt(java.time.OffsetDateTime.now(java.time.ZoneOffset.UTC));
        }
        if (addGender || addBirthday || addHeight) user.setUpdatedAt(Times.nowUtc());
    }
}
