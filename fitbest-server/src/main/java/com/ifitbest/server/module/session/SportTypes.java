package com.ifitbest.server.module.session;

import java.util.List;
import java.util.Map;

public final class SportTypes {
    private SportTypes() {}

    public record Sport(int sportTypeCode, String key, String label) {}
    public record Target(int targetType, String key, String label, String unit) {}

    public static Map<String, Object> dictionary() {
        return Map.of("dictionaryVersion", 1, "field", "sportTypeCode", "items", List.of(
            new Sport(1, "quick", "快速开始"),
            new Sport(2, "target", "设定目标"),
            new Sport(3, "power", "功率训练"),
            new Sport(4, "scenic", "风景视频"),
            new Sport(5, "program", "程式模式"),
            new Sport(6, "interval", "间歇模式"),
            new Sport(7, "map", "地图跑")
        ), "targetTypeAppliesTo", 2, "targetTypes", List.of(
            new Target(1, "distance", "距离", "km"),
            new Target(2, "time", "时长", "min"),
            new Target(3, "calories", "热量", "kcal")
        ));
    }
}
