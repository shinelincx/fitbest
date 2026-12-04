package com.ifitbest.server.module.user;

import com.ifitbest.server.common.auth.Authed;
import com.ifitbest.server.common.auth.AuthedAdmin;
import com.ifitbest.server.common.auth.CurrentAdmin;
import com.ifitbest.server.common.auth.CurrentUser;
import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import com.ifitbest.server.common.error.BizException;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
class BodySummaryController {
    private static final String METRICS = """
        b.height_cm AS "heightCm", b.weight_kg AS "weightKg",
        b.fat_percentage AS "fatPercentage", b.muscle_kg AS "muscleKg"
        """;
    private final JdbcTemplate db;

    BodySummaryController(JdbcTemplate db) {
        this.db = db;
    }

    @Authed
    @GetMapping("/me/body-summary")
    public ResponseEntity<Map<String, Object>> mine(@CurrentUser UUID userId) {
        var rows = db.queryForList("SELECT " + METRICS + " FROM member_body_summaries b WHERE b.user_id=?", userId);
        if (rows.isEmpty()) throw BizException.notFound("账号不可用");
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(rows.get(0));
    }

    @AuthedAdmin
    @GetMapping("/admin/member-body-summaries")
    public ResponseEntity<List<Map<String, Object>>> members(@CurrentAdmin AdminPayload actor,
            @RequestParam(defaultValue = "") String keyword, @RequestParam(defaultValue = "0") int offset) {
        boolean allowed = Boolean.TRUE.equals(db.queryForObject("""
            SELECT EXISTS(SELECT 1 FROM admin_users WHERE id=? AND status='active'
                AND (role='super' OR body_summary_viewer))
            """, Boolean.class, UUID.fromString(actor.aid())));
        if (!allowed) throw BizException.forbidden("缺少会员身体摘要查看权限");
        if (offset < 0 || keyword.length() > 120) throw BizException.badRequest("查询条件无效");
        var rows = db.queryForList("SELECT p.id,p.name,g.name AS gym," + METRICS + """
             FROM door_member_profiles p JOIN gyms g ON g.id=p.gym_id
             LEFT JOIN member_body_summaries b ON b.user_id=p.user_id
             WHERE strpos(lower(p.name),lower(?)) > 0 OR p.id::text=?
             ORDER BY p.name,p.id LIMIT 50 OFFSET ?
            """, keyword.trim(), keyword.trim(), offset);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(rows);
    }
}
