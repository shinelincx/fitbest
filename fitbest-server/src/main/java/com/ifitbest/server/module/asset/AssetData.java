package com.ifitbest.server.module.asset;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import com.ifitbest.server.common.error.BizException;

import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Component;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

@Component
class AssetData {
    final NamedParameterJdbcTemplate sql;
    final ObjectMapper json;

    AssetData(NamedParameterJdbcTemplate sql, ObjectMapper json) {
        this.sql = sql;
        this.json = json;
    }

    static MapSqlParameterSource scope(AdminPayload a) {
        return new MapSqlParameterSource()
                .addValue("actor", UUID.fromString(a.aid()))
                .addValue("org", a.orgId() == null ? null : UUID.fromString(a.orgId()))
                .addValue("gym", a.gymId() == null ? null : UUID.fromString(a.gymId()))
                .addValue("platform", "super".equals(a.role()))
                .addValue("manager", "org_admin".equals(a.role()))
                .addValue("storeStaff", List.of("gym_admin", "ops").contains(a.role()));
    }

    static final String FACTORY = "(:platform OR (:manager AND :org=u.factory_id))";
    static final String CHANNEL =
            "(:platform OR EXISTS(SELECT 1 FROM asset_dealer_staff s WHERE s.admin_id=:actor AND"
                    + " s.dealer_id=u.dealer_id))";
    static final String STORE =
            """
            (:platform OR (:storeStaff AND u.gym_id=:gym) OR (:manager AND EXISTS
              (SELECT 1 FROM gyms g WHERE g.id=u.gym_id AND g.org_id=:org)))
            """;
    static final String PRODUCTION =
            "EXISTS(SELECT 1 FROM asset_production_staff ps WHERE ps.admin_id=:actor AND"
                    + " ps.factory_id=u.factory_id)";
    static final String VISIBLE =
            "("
                    + FACTORY
                    + " OR "
                    + CHANNEL
                    + " OR "
                    + STORE
                    + " OR ("
                    + PRODUCTION
                    + " AND u.stage='coded') OR EXISTS (SELECT 1 FROM asset_warehouse_staff s JOIN"
                    + " asset_warehouses wh ON wh.id=s.warehouse_id WHERE s.admin_id=:actor AND"
                    + " wh.factory_id=u.factory_id AND (u.stage='coded' OR (u.warehouse_id=wh.id"
                    + " AND u.stage IN ('stored','shipped','rejected')))))";
    static final String DEALER_ACCESS =
            "(:platform OR EXISTS(SELECT 1 FROM asset_dealer_staff s WHERE s.dealer_id=d.id AND"
                    + " s.admin_id=:actor))";
    static final String WH_ACCESS =
            "(:platform OR (:manager AND w.factory_id=:org) OR EXISTS(SELECT 1 FROM"
                    + " asset_warehouse_staff s WHERE s.warehouse_id=w.id AND s.admin_id=:actor))";
    static final String MODEL_ACCESS = "(:platform OR (:manager AND mm.org_id=:org))";
    static final String MODEL_PRODUCTION =
            "("
                    + MODEL_ACCESS
                    + " OR EXISTS(SELECT 1 FROM asset_production_staff ps WHERE ps.admin_id=:actor"
                    + " AND ps.factory_id=mm.org_id))";
    static final String DISPATCH =
            "(:platform OR EXISTS(SELECT 1 FROM asset_dealer_staff s WHERE s.admin_id=:actor AND"
                    + " s.dealer_id=d.id AND s.dispatcher))";

    JsonNode parse(String value) {
        try {
            return json.readTree(value);
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException(ex);
        }
    }

    List<JsonNode> rows(String query, MapSqlParameterSource p) {
        return sql.query(
                "SELECT row_to_json(item)::text FROM (" + query + ") item",
                p,
                (rs, i) -> parse(rs.getString(1)));
    }

    JsonNode one(String query, MapSqlParameterSource p) {
        return rows(query, p).stream()
                .findFirst()
                .orElseThrow(() -> BizException.notFound("记录不存在或无权操作"));
    }

    JsonNode returning(String query, MapSqlParameterSource p) {
        UUID id = sql.queryForObject(query, p, UUID.class);
        return json.createObjectNode().put("id", id.toString());
    }

    int update(String query, MapSqlParameterSource p) {
        return sql.update(query, p);
    }

    void changed(String query, MapSqlParameterSource p) {
        if (update(query, p) != 1) throw BizException.conflict("状态或权限已变化，请刷新后核对");
    }

    static void require(boolean ok, String message) {
        if (!ok) throw BizException.badRequest(message);
    }

    static String text(JsonNode n, String k) {
        String s = n.path(k).asText("").strip();
        require(!s.isEmpty() && s.length() <= 4000, "请填写有效的 " + k);
        return s;
    }

    static UUID uuid(JsonNode n, String k) {
        try {
            return UUID.fromString(text(n, k));
        } catch (IllegalArgumentException ex) {
            throw BizException.badRequest(k + " 标识无效");
        }
    }

    static LocalDate date(JsonNode n, String k) {
        try {
            return LocalDate.parse(text(n, k));
        } catch (java.time.format.DateTimeParseException ex) {
            throw BizException.badRequest(k + " 日期无效");
        }
    }

    static long number(JsonNode n, String k, long min, long max) {
        try {
            long v = Long.parseLong(text(n, k));
            require(v >= min && v <= max, k + " 超出范围");
            return v;
        } catch (NumberFormatException e) {
            throw BizException.badRequest(k + " 必须为整数");
        }
    }

    static Object optionalNumber(JsonNode n, String k, long min) {
        return n.path(k).asText("").isBlank() ? null : number(n, k, min, Integer.MAX_VALUE);
    }

    static void stage(JsonNode u, String... choices) {
        if (!List.of(choices).contains(u.path("stage").asText()))
            throw BizException.conflict(u.path("serial_no").asText() + " 当前状态不允许执行该操作");
    }

    JsonNode unit(String sn, String access, MapSqlParameterSource p, boolean lock) {
        p.addValue("sn", sn);
        return one(
                """
SELECT u.*,m.serial_no,m.model_id,m.status,g.name AS gym_name,g.timezone,
 (now() AT TIME ZONE coalesce(g.timezone,'Asia/Shanghai'))::date AS today
FROM asset_units u JOIN machines m ON m.id=u.machine_id LEFT JOIN gyms g ON g.id=u.gym_id
WHERE m.serial_no=:sn AND """
                        + " "
                        + access
                        + (lock ? " FOR UPDATE OF u" : ""),
                p);
    }

    void event(MapSqlParameterSource p, UUID machine, String action, JsonNode detail) {
        update(
                "INSERT INTO asset_events(machine_id,action,actor_id,detail,movement_id)"
                        + " VALUES(:machine,:action,:actor,CAST(:detail AS jsonb),:movement)",
                p.addValue("machine", machine)
                        .addValue("action", action)
                        .addValue("detail", detail.toString())
                        .addValue(
                                "movement",
                                p.hasValue("movement") ? p.getValue("movement") : null));
    }

    void mediaRefs(
            JsonNode refs, MapSqlParameterSource p, String field, UUID owner, boolean photos) {
        require(refs.isArray() && refs.size() <= 20, "附件列表无效");
        for (JsonNode value : refs) {
            UUID media;
            try {
                media = UUID.fromString(value.asText());
            } catch (IllegalArgumentException ex) {
                throw BizException.badRequest("附件标识无效");
            }
            one(
                    "SELECT id FROM asset_media WHERE id=:media AND "
                            + field
                            + "=:mediaOwner"
                            + (photos ? " AND mime LIKE 'image/%'" : ""),
                    p.addValue("media", media).addValue("mediaOwner", owner));
        }
    }
}
