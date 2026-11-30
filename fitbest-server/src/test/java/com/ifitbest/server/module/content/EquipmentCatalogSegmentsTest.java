package com.ifitbest.server.module.content;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

import com.ifitbest.server.common.error.BizException;
import org.junit.jupiter.api.Test;

class EquipmentCatalogSegmentsTest {
    @Test
    void keepsLegacyTreadmillSegmentsAndChecksTargetsForTheSelectedMachine() {
        assertDoesNotThrow(() -> EquipmentCatalog.validateSegments(content("treadmill",
            new EquipmentCatalog.Segment("热身", 60, new BigDecimal("5.25"), BigDecimal.ZERO, null))));
        assertDoesNotThrow(() -> EquipmentCatalog.validateSegments(content("rower",
            new EquipmentCatalog.Segment("旧段落", 60, new BigDecimal("5"), BigDecimal.ZERO, null))));
        assertDoesNotThrow(() -> EquipmentCatalog.validateSegments(content("rower",
            targets(Map.of("strokeRateSpm", new BigDecimal("28"), "paceSecondsPer500m", new BigDecimal("125"))))));
        assertDoesNotThrow(() -> EquipmentCatalog.validateSegments(content("rep",
            targets(Map.of("repetitions", new BigDecimal("10"), "loadKg", new BigDecimal("12.5"))))));
        assertThrows(BizException.class, () -> EquipmentCatalog.validateSegments(content("rower",
            targets(Map.of("cadenceRpm", new BigDecimal("60"))))));
        assertThrows(BizException.class, () -> EquipmentCatalog.validateSegments(content("stair",
            targets(Map.of("stepRateSpm", new BigDecimal("40.5"))))));
        assertThrows(BizException.class, () -> EquipmentCatalog.validateSegments(content("treadmill",
            targets(Map.of("powerWatts", new BigDecimal("140"))))));
    }

    private static EquipmentCatalog.Content content(String machine, EquipmentCatalog.Segment segment) {
        return new EquipmentCatalog.Content("示例", null, machine, null, null, List.of(), 0, 120, null, null, List.of(segment));
    }

    private static EquipmentCatalog.Segment targets(Map<String, BigDecimal> values) {
        return new EquipmentCatalog.Segment("训练", 60, null, null, values);
    }
}
