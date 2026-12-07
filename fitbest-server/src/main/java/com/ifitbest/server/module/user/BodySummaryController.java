package com.ifitbest.server.module.user;

import com.ifitbest.server.common.auth.Authed;
import com.ifitbest.server.common.auth.CurrentUser;
import com.ifitbest.server.common.error.BizException;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
class BodySummaryController {
    private final JdbcTemplate db;

    BodySummaryController(JdbcTemplate db) {
        this.db = db;
    }

    @Authed
    @GetMapping("/me/body-summary")
    public ResponseEntity<Map<String, Object>> mine(@CurrentUser UUID userId) {
        var rows = db.queryForList("""
            SELECT height_cm AS "heightCm", weight_kg AS "weightKg",
                   fat_percentage AS "fatPercentage", muscle_kg AS "muscleKg"
            FROM users WHERE id=? AND status='active'
            """, userId);
        if (rows.isEmpty()) throw BizException.notFound("账号不可用");
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(rows.get(0));
    }
}
