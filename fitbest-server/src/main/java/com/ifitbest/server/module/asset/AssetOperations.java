package com.ifitbest.server.module.asset;

import static com.ifitbest.server.module.asset.AssetData.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import com.ifitbest.server.common.error.BizException;
import com.ifitbest.server.common.util.QrTokens;
import com.ifitbest.server.config.FitbestProperties;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Service
public class AssetOperations {
    final AssetData db;
    final AssetCatalog catalog;
    final AssetDelivery delivery;
    final AssetWork work;
    final FitbestProperties props;

    AssetOperations(
            AssetData db,
            AssetCatalog catalog,
            AssetDelivery delivery,
            AssetWork work,
            FitbestProperties props) {
        this.db = db;
        this.catalog = catalog;
        this.delivery = delivery;
        this.work = work;
        this.props = props;
    }

    @Transactional
    public JsonNode execute(AdminPayload actor, String action, UUID key, JsonNode body) {
        require(body.isObject() && body.toString().length() <= 500000, "作业请求无效");
        var p =
                scope(actor)
                        .addValue("key", key)
                        .addValue("op", action)
                        .addValue("payload", body.toString());
        int fresh =
                db.update(
                        "INSERT INTO asset_requests(actor_id,key,action,payload)"
                                + " VALUES(:actor,:key,:op,CAST(:payload AS jsonb)) ON CONFLICT DO"
                                + " NOTHING",
                        p);
        if (fresh == 0) {
            var prior =
                    db.one(
                            "SELECT result,action=:op AND payload=CAST(:payload AS jsonb) AS same"
                                    + " FROM asset_requests WHERE actor_id=:actor AND key=:key",
                            p);
            if (!prior.path("same").asBoolean()) throw BizException.conflict("已提交的作业单号对应另一组明细");
            return prior.get("result");
        }
        JsonNode result =
                switch (action) {
                    case "model", "modelSpecs", "modelSerial" -> catalog.saveModel(action, body, p);
                    case "warehouse", "dealer", "dealerProfile", "dealerCredit" -> catalog.master(action, body, p);
                    case "grant" -> catalog.grant(body, p);
                    case "mint" -> catalog.mint(body, p);
                    case "voidCode" -> {
                        var u = db.unit(text(body, "sn"), FACTORY, p, true);
                        stage(u, "coded");
                        text(body, "reason");
                        UUID id = uuid(u, "machine_id");
                        db.changed(
                                "UPDATE asset_units SET stage='voided' WHERE machine_id=:machine",
                                p.addValue("machine", id));
                        db.event(p, id, action, body);
                        yield db.json.createObjectNode().put("id", id.toString());
                    }
                    case "inbound", "sale", "returnStock" -> catalog.movement(action, body, p);
                    case "adopt" -> delivery.adopt(body, p);
                    case "receive", "reject", "install", "sendBack", "book", "enable" ->
                            delivery.apply(action, body, p);
                    case "plan" -> work.plan(body, p);
                    case "meter" -> work.meter(body, p);
                    case "repair", "return" -> work.report(action, body, p);
                    case "assign", "complete", "accept", "rework" -> work.change(action, body, p);
                    case "part" -> work.part(body, p);
                    case "visitConflict", "resolveVisit" ->
                            work.conflict(action.equals("resolveVisit"), body, p);
                    case "restore" -> {
                        var u = db.unit(text(body, "sn"), STORE, p, true);
                        var id = uuid(u, "machine_id");
                        p.addValue("machine", id);
                        if (!work.restore(p)) throw BizException.conflict("当前仍有停用原因，或器械无需恢复");
                        db.event(p, id, action, body);
                        yield u;
                    }
                    default -> throw BizException.badRequest("未知的资产作业");
                };
        db.update(
                "UPDATE asset_requests SET result=CAST(:result AS jsonb) WHERE actor_id=:actor AND"
                        + " key=:key",
                p.addValue("result", result.toString()));
        return result;
    }

    Map<String, Object> context(AdminPayload actor) {
        var p = scope(actor);
        Map<String, Object> c = new LinkedHashMap<>();
        c.put("actor", actor.aid());
        c.put("manufacturer", (boolean) p.getValue("platform") || (boolean) p.getValue("manager"));
        c.put(
                "producer",
                !db.rows("SELECT 1 FROM asset_production_staff WHERE admin_id=:actor LIMIT 1", p)
                        .isEmpty());
        c.put(
                "factories",
                db.rows(
                        "SELECT id,name FROM orgs WHERE status='active' AND (:platform OR (:manager"
                                + " AND id=:org)) ORDER BY name",
                        p));
        c.put(
                "models",
                db.rows(
                        "SELECT mm.id,mm.model AS"
                            + " name,mm.org_id,mm.type,s.prefix,s.template,s.digits,s.warranty_months,s.parameters,s.attachments"
                            + " FROM machine_models mm LEFT JOIN asset_model_specs s ON"
                            + " s.model_id=mm.id WHERE "
                                + MODEL_PRODUCTION
                                + " ORDER BY mm.model",
                        p));
        c.put(
                "warehouses",
                db.rows(
                        "SELECT w.* FROM asset_warehouses w WHERE "
                                + WH_ACCESS
                                + " ORDER BY w.name",
                        p));
        String dealers =
                DEALER_ACCESS
                        + " OR (:manager AND d.factory_id=:org) OR EXISTS (SELECT 1 FROM"
                        + " asset_warehouse_staff ws JOIN asset_warehouses w ON"
                        + " ws.warehouse_id=w.id WHERE ws.admin_id=:actor AND"
                        + " w.factory_id=d.factory_id)";
        c.put(
                "dealers",
                db.rows(
                        "SELECT d.*,("
                                + DEALER_ACCESS
                                + ") AS service, ("
                                + DISPATCH
                                + ") AS dispatcher FROM asset_dealers d WHERE "
                                + dealers
                                + " ORDER BY d.name",
                        p));
        c.put(
                "stores",
                db.rows(
                        "SELECT DISTINCT g.id,g.name,g.code,ds.dealer_id FROM gyms g LEFT JOIN"
                            + " asset_dealer_stores ds ON ds.gym_id=g.id LEFT JOIN asset_dealers d"
                            + " ON d.id=ds.dealer_id WHERE :platform OR (:manager AND"
                            + " (g.org_id=:org OR d.factory_id=:org)) OR (:storeStaff AND"
                            + " g.id=:gym) OR "
                                + DEALER_ACCESS
                                + " ORDER BY g.name",
                        p));
        c.put(
                "staff",
                db.rows(
                        "SELECT s.dealer_id,a.id,a.name FROM asset_dealer_staff s JOIN admin_users"
                            + " a ON a.id=s.admin_id JOIN asset_dealers d ON d.id=s.dealer_id WHERE"
                            + " "
                                + DEALER_ACCESS
                                + " OR (:manager AND d.factory_id=:org) ORDER BY a.name",
                        p));
        c.put(
                "accounts",
                db.rows(
                        "SELECT id,name FROM admin_users WHERE status='active' AND (:platform OR"
                                + " (:manager AND org_id=:org)) ORDER BY name",
                        p));
        c.put(
                "warehouseStaff",
                db.rows(
                        "SELECT s.* FROM asset_warehouse_staff s JOIN asset_warehouses w ON"
                                + " w.id=s.warehouse_id WHERE :platform OR (:manager AND"
                                + " w.factory_id=:org)",
                        p));
        c.put(
                "parts",
                db.rows(
                        "SELECT a.* FROM asset_parts a JOIN asset_dealers d ON d.id=a.dealer_id"
                                + " WHERE "
                                + DEALER_ACCESS
                                + " ORDER BY a.sku",
                        p));
        c.put(
                "plans",
                db.rows(
                        "SELECT a.* FROM asset_plans a JOIN asset_dealers d ON d.id=a.dealer_id"
                                + " WHERE "
                                + DEALER_ACCESS
                                + " ORDER BY a.name",
                        p));
        c.put("grants", db.rows("""
                SELECT 'production' AS kind, o.id AS target, a.id AS member, o.name AS target_name,
                    a.name AS member_name, false AS dispatcher
                FROM asset_production_staff s JOIN orgs o ON o.id=s.factory_id JOIN admin_users a ON a.id=s.admin_id
                WHERE :platform OR (:manager AND o.id=:org)
                UNION ALL
                SELECT 'warehouse', w.id, a.id, w.name, a.name, false
                FROM asset_warehouse_staff s JOIN asset_warehouses w ON w.id=s.warehouse_id
                    JOIN admin_users a ON a.id=s.admin_id
                WHERE :platform OR (:manager AND w.factory_id=:org)
                UNION ALL
                SELECT 'dealer', d.id, a.id, d.name, a.name, s.dispatcher
                FROM asset_dealer_staff s JOIN asset_dealers d ON d.id=s.dealer_id JOIN admin_users a ON a.id=s.admin_id
                WHERE :platform OR (:manager AND d.factory_id=:org)
                UNION ALL
                SELECT 'store', d.id, g.id, d.name, g.name, false
                FROM asset_dealer_stores s JOIN asset_dealers d ON d.id=s.dealer_id JOIN gyms g ON g.id=s.gym_id
                WHERE :platform OR (:manager AND d.factory_id=:org)
                ORDER BY kind,target_name,member_name
                """, p));
        return c;
    }

    List<JsonNode> units(AdminPayload actor, String search, int page) {
        require(page >= 0 && page <= 100000, "页码无效");
        var p = scope(actor).addValue("q", search.strip()).addValue("offset", page * 100);
        var rows =
                db.rows(
                        """
SELECT u.*,m.serial_no,m.status,mm.model,g.name AS gym_name,d.name AS dealer_name,
w.name AS warehouse_name, """
                                + " ("
                                + CHANNEL
                                + ") AS channel, ("
                                + STORE
                                + ") AS store FROM asset_units u JOIN machines m ON"
                                + " m.id=u.machine_id JOIN machine_models mm ON mm.id=m.model_id"
                                + " LEFT JOIN gyms g ON g.id=u.gym_id LEFT JOIN asset_dealers d ON"
                                + " d.id=u.dealer_id LEFT JOIN asset_warehouses w ON"
                                + " w.id=u.warehouse_id WHERE "
                                + VISIBLE
                                + " AND (:q='' OR position(lower(:q) in lower(m.serial_no))>0 OR"
                                + " mm.model ILIKE '%'||:q||'%') ORDER BY m.created_at"
                                + " DESC,m.serial_no LIMIT 100 OFFSET :offset",
                        p);
        rows.forEach(
                r ->
                        ((com.fasterxml.jackson.databind.node.ObjectNode) r)
                                .put("qr", qr(uuid(r, "machine_id"))));
        return rows;
    }

    String qr(UUID id) {
        return QrTokens.buildQrValue(id.toString(), props.getQr().getSecret());
    }

    Map<String, Object> detail(AdminPayload actor, String code) {
        var p = scope(actor);
        String sn = code;
        String parsed = QrTokens.parseQrValue(code, props.getQr().getSecret());
        if (parsed != null)
            sn =
                    text(
                            db.one(
                                    "SELECT serial_no FROM machines WHERE id=:id",
                                    p.addValue("id", UUID.fromString(parsed))),
                            "serial_no");
        else {
            var tags =
                    db.rows(
                            "SELECT m.serial_no FROM machine_tags t JOIN machines m ON"
                                + " m.id=t.machine_id WHERE t.tag_value=:tag AND t.status='active'",
                            p.addValue("tag", code));
            if (!tags.isEmpty()) sn = text(tags.get(0), "serial_no");
        }
        var u = db.unit(sn, VISIBLE, p, false);
        UUID id = uuid(u, "machine_id");
        p.addValue("machine", id);
        var rights =
                db.one(
                        "SELECT ("
                                + CHANNEL
                                + ") AS channel,("
                                + STORE
                                + ") AS store FROM asset_units u WHERE machine_id=:machine",
                        p);
        return Map.of(
                "unit",
                u,
                "qr",
                qr(id),
                "warranty",
                AssetWork.warranty(u),
                "access",
                rights,
                "work",
                db.rows(
                        "SELECT w.*,a.name AS technician_name FROM asset_work w LEFT JOIN"
                            + " admin_users a ON a.id=w.technician WHERE machine_id=:machine ORDER"
                            + " BY w.created_at DESC",
                        p),
                "events",
                db.rows(
                        "SELECT e.id,e.action,e.detail,e.movement_id,e.created_at FROM asset_events"
                                + " e WHERE e.machine_id=:machine ORDER BY id DESC",
                        p),
                "parts",
                db.rows(
                        "SELECT mv.*,p.name,p.sku FROM asset_part_moves mv JOIN asset_parts p ON"
                                + " p.id=mv.part_id JOIN asset_work w ON w.id=mv.work_id WHERE"
                                + " w.machine_id=:machine ORDER BY mv.id DESC",
                        p),
                "exchanges",
                db.rows(
                        """
                        SELECT w.id,w.closed_date,m.serial_no AS related_sn,w.machine_id=:machine AS original
                        FROM asset_work w
                        JOIN asset_units u ON u.machine_id=CASE WHEN w.machine_id=:machine
                          THEN w.replacement_id ELSE w.machine_id END
                        JOIN machines m ON m.id=u.machine_id
                        WHERE w.kind='return' AND w.status='closed' AND w.replacement_id IS NOT NULL
                          AND :machine IN (w.machine_id,w.replacement_id) AND
                        """
                                + VISIBLE
                                + " ORDER BY w.closed_date DESC,w.id",
                        p));
    }
}
