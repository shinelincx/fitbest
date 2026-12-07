package com.ifitbest.server.module.admin;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import com.ifitbest.server.common.auth.AuthedAdmin;
import com.ifitbest.server.common.auth.CurrentAdmin;
import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import com.ifitbest.server.common.error.BizException;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@AuthedAdmin
class AdminUserFitnessController {
    record Profile(UUID id, String nickname, String gender, LocalDate birthDate,
                   BigDecimal heightCm, BigDecimal weightKg, BigDecimal fatPercentage, BigDecimal muscleKg,
                   String[] sportPreferences, Integer habitSessions, Integer habitMinutes) {}

    private final JdbcTemplate db;

    AdminUserFitnessController(JdbcTemplate db) {
        this.db = db;
    }

    @GetMapping("/api/v1/admin/users/body-and-fitness")
    ResponseEntity<List<Profile>> profiles(@CurrentAdmin AdminPayload actor,
            @RequestParam(defaultValue = "") String keyword, @RequestParam(defaultValue = "0") int offset) {
        boolean allowed = Boolean.TRUE.equals(db.queryForObject("""
            SELECT EXISTS (SELECT 1 FROM admin_users WHERE id=? AND status='active'
                           AND (role='super' OR body_summary_viewer))
            """, Boolean.class, UUID.fromString(actor.aid())));
        if (!allowed) throw BizException.forbidden("缺少身体与健身资料查看权限");
        if (offset < 0 || keyword.length() > 120) throw BizException.badRequest("查询条件无效");

        String term = keyword.strip();
        var profiles = db.query("""
            SELECT id,nickname,gender,birth_date,height_cm,weight_kg,fat_percentage,muscle_kg,
                   sport_preferences,habit_sessions,habit_minutes
            FROM users WHERE status='active' AND (strpos(lower(nickname),lower(?))>0 OR id::text=lower(?))
            ORDER BY nickname,id LIMIT 50 OFFSET ?
            """, (row, index) -> new Profile(row.getObject("id", UUID.class), row.getString("nickname"),
                row.getString("gender"), row.getObject("birth_date", LocalDate.class),
                row.getBigDecimal("height_cm"), row.getBigDecimal("weight_kg"),
                row.getBigDecimal("fat_percentage"), row.getBigDecimal("muscle_kg"),
                (String[]) row.getArray("sport_preferences").getArray(), row.getObject("habit_sessions", Integer.class),
                row.getObject("habit_minutes", Integer.class)), term, term, offset);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(profiles);
    }
}
