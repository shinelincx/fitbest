package com.ifitbest.server.module.notification;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ifitbest.server.common.auth.AuthedAdmin;
import com.ifitbest.server.common.auth.CurrentAdmin;
import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import com.ifitbest.server.common.error.BizException;
import com.ifitbest.server.common.util.Masks;
import com.ifitbest.server.infra.persistence.IdentityType;
import com.ifitbest.server.infra.persistence.UserIdentityRepo;

@RestController
@AuthedAdmin
@RequestMapping("/api/v1/admin/notifications")
public class AdminNotificationsController {
    private static final String FIELDS = "SELECT n.id, n.user_id, u.nickname, n.type, n.title, n.created_at, n.read_at";
    private static final String FROM = " FROM notifications n JOIN users u ON u.id = n.user_id";

    public record Row(UUID id, UUID userId, String nickname, String type, String title,
                      LocalDateTime createdAt, LocalDateTime readAt) {}
    public record Page(List<Row> items, long total, int page, int pageSize) {}
    public record Detail(Row record, String body, List<String> contacts) {}

    private final NamedParameterJdbcTemplate db;
    private final UserIdentityRepo identities;

    public AdminNotificationsController(NamedParameterJdbcTemplate db, UserIdentityRepo identities) {
        this.db = db;
        this.identities = identities;
    }

    @GetMapping
    public ResponseEntity<Page> list(@CurrentAdmin AdminPayload actor,
        @RequestParam(required = false) String keyword, @RequestParam(required = false) String recipient,
        @RequestParam(required = false) String type, @RequestParam(required = false) Boolean read,
        @RequestParam(required = false) LocalDate from, @RequestParam(required = false) LocalDate to,
        @RequestParam(defaultValue = "1") int page, @RequestParam(defaultValue = "20") int pageSize) {
        requirePlatform(actor);
        if (from != null && to != null && from.isAfter(to)) throw BizException.badRequest("开始日期不能晚于结束日期");

        var clauses = new ArrayList<String>();
        var params = new MapSqlParameterSource();
        if (keyword != null && !keyword.isBlank()) {
            clauses.add("(lower(n.title) LIKE :keyword ESCAPE '!' OR lower(n.body) LIKE :keyword ESCAPE '!')");
            params.addValue("keyword", contains(keyword));
        }
        if (recipient != null && !recipient.isBlank()) {
            clauses.add("""
                (CAST(n.user_id AS text) = :recipient OR lower(u.nickname) LIKE :nickname ESCAPE '!'
                    OR EXISTS (SELECT 1 FROM user_identities i WHERE i.user_id = n.user_id
                        AND i.verified_at IS NOT NULL AND i.type IN ('phone', 'email')
                        AND lower(i.identifier) = :recipient))
                """);
            params.addValue("recipient", recipient.strip().toLowerCase(Locale.ROOT));
            params.addValue("nickname", contains(recipient));
        }
        if (type != null && !type.isBlank()) {
            clauses.add("n.type = :type");
            params.addValue("type", type.strip());
        }
        if (read != null) clauses.add(read ? "n.read_at IS NOT NULL" : "n.read_at IS NULL");
        if (from != null) {
            clauses.add("n.created_at >= :from");
            params.addValue("from", from.atStartOfDay());
        }
        if (to != null) {
            clauses.add("n.created_at < :until");
            params.addValue("until", to.plusDays(1).atStartOfDay());
        }
        int number = Math.max(1, page);
        int size = Math.min(100, Math.max(1, pageSize));
        params.addValue("limit", size).addValue("offset", (number - 1L) * size);
        String query = FROM + (clauses.isEmpty() ? "" : " WHERE " + String.join(" AND ", clauses));
        long total = db.queryForObject("SELECT count(*)" + query, params, Long.class);
        List<Row> rows = db.query(FIELDS + query + " ORDER BY n.created_at DESC, n.id DESC LIMIT :limit OFFSET :offset",
            params, (rs, row) -> record(rs));
        return privateResponse(new Page(rows, total, number, size));
    }

    @GetMapping("{id}")
    public ResponseEntity<Detail> detail(@CurrentAdmin AdminPayload actor, @PathVariable UUID id) {
        requirePlatform(actor);
        var matches = db.query(FIELDS + ", n.body" + FROM + " WHERE n.id = :id",
            new MapSqlParameterSource("id", id),
            (rs, row) -> new Detail(record(rs), rs.getString("body"), List.of()));
        if (matches.isEmpty()) throw BizException.notFound("通知不存在");
        Detail detail = matches.get(0);
        List<String> contacts = identities.findByUserIdOrderByCreatedAtAsc(detail.record().userId()).stream()
            .filter(identity -> identity.getVerifiedAt() != null
                && (identity.getType() == IdentityType.phone || identity.getType() == IdentityType.email))
            .map(identity -> identity.getType() == IdentityType.phone
                ? Masks.phone(identity.getIdentifier()) : Masks.email(identity.getIdentifier()))
            .toList();
        return privateResponse(new Detail(detail.record(), detail.body(), contacts));
    }

    private static Row record(ResultSet rs) throws SQLException {
        return new Row(rs.getObject("id", UUID.class), rs.getObject("user_id", UUID.class),
            rs.getString("nickname"), rs.getString("type"), rs.getString("title"),
            rs.getObject("created_at", LocalDateTime.class), rs.getObject("read_at", LocalDateTime.class));
    }

    private static String contains(String value) {
        return "%" + value.strip().toLowerCase(Locale.ROOT).replace("!", "!!").replace("%", "!%").replace("_", "!_") + "%";
    }

    private static void requirePlatform(AdminPayload actor) {
        if (!"super".equals(actor.role())) throw BizException.forbidden("只有平台管理员可查看消息记录");
    }

    private static <T> ResponseEntity<T> privateResponse(T body) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(body);
    }
}
