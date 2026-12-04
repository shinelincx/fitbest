package com.ifitbest.server.module.asset;

import static com.ifitbest.server.module.asset.AssetData.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.ifitbest.server.common.error.BizException;

import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

@Component
class AssetCatalog {
    final AssetData db;

    AssetCatalog(AssetData db) {
        this.db = db;
    }

    JsonNode saveModel(String action, JsonNode b, MapSqlParameterSource p) {
        UUID model = uuid(b, "model");
        p.addValue("model", model);
        db.one(
                "SELECT id FROM machine_models mm WHERE id=:model AND "
                        + MODEL_ACCESS
                        + " FOR UPDATE",
                p);
        boolean coding = !action.equals("modelSpecs"), specs = !action.equals("modelSerial");
        String prefix = coding ? text(b, "prefix") : null;
        String template = coding ? text(b, "template") : "{model}-{year}-{seq}";
        if (coding) {
            require(prefix.matches("[A-Za-z0-9_-]{1,32}"), "发码前缀仅支持字母、数字、横线和下划线");
            require(
                    template.length() <= 100
                            && template.contains("{seq}")
                            && template.replace("{seq}", "")
                                    .replace("{model}", "")
                                    .replace("{year}", "")
                                    .matches("[A-Za-z0-9_-]*"),
                    "模板须含 {seq}，可使用 {model}、{year} 和英文数字、横线、下划线");
        }
        var files = specs ? b.path("attachments") : db.json.createArrayNode();
        if (specs) {
            db.mediaRefs(files, p, "model_id", model, false);
            require(b.path("parameters").isObject(), "请填写型号参数");
        }
        p.addValue("prefix", prefix)
                .addValue("template", template)
                .addValue("digits", coding ? number(b, "digits", 1, 12) : 6)
                .addValue("months", specs ? number(b, "months", 0, 240) : 12)
                .addValue("params", specs ? b.get("parameters").toString() : "{}")
                .addValue("files", files.toString());
        String codingColumns = "prefix=excluded.prefix,template=excluded.template,digits=excluded.digits";
        String specColumns = "warranty_months=excluded.warranty_months,parameters=excluded.parameters,attachments=excluded.attachments";
        String columns = coding && specs ? codingColumns + "," + specColumns : coding ? codingColumns : specColumns;
        try {
            return db.returning(
                    """
INSERT INTO asset_model_specs(model_id,prefix,template,digits,warranty_months,parameters,attachments)
VALUES (:model,:prefix,:template,:digits,:months,CAST(:params AS jsonb),CAST(:files AS jsonb))
ON CONFLICT(model_id) DO UPDATE SET
""" + columns + " RETURNING model_id AS id",
                    p);
        } catch (DuplicateKeyException e) {
            throw BizException.conflict("该发码前缀已被其他型号使用");
        }
    }

    JsonNode master(String action, JsonNode b, MapSqlParameterSource p) {
        if (action.equals("dealerCredit")) {
            p.addValue("dealer", uuid(b, "dealer"));
            creditFields(b, p);
            return db.returning("""
                    UPDATE asset_dealers SET credit_limit=:credit,term_days=:term,over_limit=:over,
                    overdue=:late,risk_date=:rd,risk_source=:rs
                    WHERE id=:dealer AND (:platform OR (:manager AND factory_id=:org)) RETURNING id
                    """, p);
        }
        UUID org = uuid(b, "factory");
        p.addValue("factory", org);
        db.one(
                "SELECT id FROM orgs WHERE id=:factory AND (:platform OR (:manager AND id=:org))",
                p);
        p.addValue("name", text(b, "name"));
        if (action.equals("warehouse"))
            return db.returning(
                    "INSERT INTO asset_warehouses(factory_id,name) VALUES(:factory,:name) ON"
                        + " CONFLICT(factory_id,name) DO UPDATE SET name=excluded.name RETURNING"
                        + " id",
                    p);
        p.addValue("region", text(b, "region"))
                .addValue("tier", text(b, "tier"))
                .addValue("qual", text(b, "qualification"));
        if (action.equals("dealerProfile")) {
            if (!b.path("dealer").asText().isBlank()) {
                p.addValue("dealer", uuid(b, "dealer"));
                return db.returning("""
                        UPDATE asset_dealers SET name=:name,region=:region,tier=:tier,qualification=:qual
                        WHERE id=:dealer AND factory_id=:factory RETURNING id
                        """, p);
            }
            return db.returning("""
                    INSERT INTO asset_dealers(factory_id,name,region,tier,qualification,credit_limit,term_days)
                    VALUES(:factory,:name,:region,:tier,:qual,0,0)
                    ON CONFLICT(factory_id,name) DO UPDATE SET region=excluded.region,tier=excluded.tier,qualification=excluded.qualification
                    RETURNING id
                    """, p);
        }
        creditFields(b, p);
        return db.returning(
                """
INSERT INTO asset_dealers(factory_id,name,region,tier,qualification,credit_limit,term_days,over_limit,overdue,risk_date,risk_source)
VALUES(:factory,:name,:region,:tier,:qual,:credit,:term,:over,:late,:rd,:rs) ON CONFLICT(factory_id,name)
DO UPDATE SET region=excluded.region,tier=excluded.tier,qualification=excluded.qualification,credit_limit=excluded.credit_limit,
term_days=excluded.term_days,over_limit=excluded.over_limit,overdue=excluded.overdue,risk_date=excluded.risk_date,risk_source=excluded.risk_source RETURNING id
""",
                p);
    }

    private void creditFields(JsonNode b, MapSqlParameterSource p) {
        BigDecimal credit;
        try {
            credit = new BigDecimal(text(b, "credit"));
        } catch (NumberFormatException e) {
            throw BizException.badRequest("授信额度格式无效");
        }
        require(credit.signum() >= 0, "授信额度不能为负");
        p.addValue("credit", credit)
                .addValue("term", number(b, "term", 0, 3650));
        boolean hasRisk = b.path("overLimit").isBoolean() || b.path("overdue").isBoolean();
        p.addValue(
                        "over",
                        b.path("overLimit").isBoolean() ? b.get("overLimit").booleanValue() : null)
                .addValue(
                        "late",
                        b.path("overdue").isBoolean() ? b.get("overdue").booleanValue() : null)
                .addValue("rd", hasRisk ? date(b, "riskDate") : null)
                .addValue("rs", hasRisk ? text(b, "riskSource") : null);
    }

    JsonNode grant(JsonNode b, MapSqlParameterSource p) {
        String kind = text(b, "kind");
        boolean wh = kind.equals("warehouse"),
                store = kind.equals("store"),
                production = kind.equals("production");
        require(wh || store || production || kind.equals("dealer"), "授权类型无效");
        p.addValue("target", uuid(b, "target")).addValue("member", uuid(b, "member"));
        if (production)
            db.one(
                    "SELECT id FROM orgs WHERE id=:target AND (:platform OR (:manager AND"
                            + " id=:org))",
                    p);
        else
            db.one(
                    "SELECT id FROM "
                            + (wh ? "asset_warehouses" : "asset_dealers")
                            + " WHERE id=:target AND (:platform OR (:manager AND factory_id=:org))",
                    p);
        String table =
                production
                        ? "asset_production_staff"
                        : wh
                                ? "asset_warehouse_staff"
                                : store ? "asset_dealer_stores" : "asset_dealer_staff";
        String cols =
                production
                        ? "factory_id,admin_id"
                        : wh
                                ? "warehouse_id,admin_id"
                                : store ? "dealer_id,gym_id" : "dealer_id,admin_id";
        if (b.path("remove").asBoolean())
            db.update("DELETE FROM " + table + " WHERE (" + cols + ")=(:target,:member)", p);
        else if (kind.equals("dealer"))
            db.update(
                    "INSERT INTO asset_dealer_staff(dealer_id,admin_id,dispatcher)"
                        + " VALUES(:target,:member,:dispatcher) ON CONFLICT(dealer_id,admin_id) DO"
                        + " UPDATE SET dispatcher=excluded.dispatcher",
                    p.addValue("dispatcher", b.path("dispatcher").asBoolean()));
        else
            db.update(
                    "INSERT INTO "
                            + table
                            + "("
                            + cols
                            + ") VALUES (:target,:member) ON CONFLICT DO NOTHING",
                    p);
        return db.json.createObjectNode().put("saved", true);
    }

    JsonNode mint(JsonNode b, MapSqlParameterSource p) {
        UUID model = uuid(b, "model");
        LocalDate date = date(b, "productionDate");
        int qty = (int) number(b, "quantity", 1, 500);
        p.addValue("model", model).addValue("production", date).addValue("batch", text(b, "batch"));
        JsonNode spec =
                db.one(
                        "SELECT s.*,mm.org_id FROM machine_models mm JOIN asset_model_specs s ON"
                                + " s.model_id=mm.id WHERE mm.id=:model AND s.prefix IS NOT NULL AND "
                                + MODEL_PRODUCTION
                                + " FOR UPDATE OF s",
                        p);
        p.addValue("factory", uuid(spec, "org_id"))
                .addValue("prefix", text(spec, "prefix"))
                .addValue("year", date.getYear());
        db.update(
                "INSERT INTO asset_serial_counters VALUES(:prefix,:year,0) ON CONFLICT DO NOTHING",
                p);
        long seq =
                db.one(
                                "SELECT last_no FROM asset_serial_counters WHERE prefix=:prefix AND"
                                        + " production_year=:year FOR UPDATE",
                                p)
                        .get("last_no")
                        .asLong();
        int digits = spec.get("digits").asInt();
        var sns = db.json.createArrayNode();
        long max = (long) Math.pow(10, digits) - 1;
        while (sns.size() < qty) {
            require(++seq <= max, "流水已耗尽，请调整编码规则");
            String sn =
                    text(spec, "template")
                            .replace("{model}", text(spec, "prefix"))
                            .replace("{year}", Integer.toString(date.getYear()))
                            .replace("{seq}", String.format(Locale.ROOT, "%0" + digits + "d", seq));
            UUID machine = UUID.randomUUID();
            p.addValue("sn", sn).addValue("machine", machine);
            if (db.update(
                            "INSERT INTO machines(id,model_id,org_id,serial_no,status)"
                                    + " VALUES(:machine,:model,:factory,:sn,'maintenance') ON"
                                    + " CONFLICT(serial_no) DO NOTHING",
                            p)
                    == 0) continue;
            db.update(
                    "INSERT INTO asset_units(machine_id,factory_id,production_date,batch,stage)"
                            + " VALUES(:machine,:factory,:production,:batch,'coded')",
                    p);
            db.event(p, machine, "mint", b);
            sns.add(sn);
        }
        db.update(
                "UPDATE asset_serial_counters SET last_no=:seq WHERE prefix=:prefix AND"
                        + " production_year=:year",
                p.addValue("seq", seq));
        return sns;
    }

    JsonNode movement(String kind, JsonNode b, MapSqlParameterSource p) {
        UUID wh = uuid(b, "warehouse");
        p.addValue("wh", wh);
        var warehouse = db.one("SELECT * FROM asset_warehouses w WHERE id=:wh AND " + WH_ACCESS, p);
        boolean sale = kind.equals("sale"), inbound = kind.equals("inbound");
        UUID dealer = sale ? uuid(b, "dealer") : null;
        var day = date(b, "date");
        p.addValue("factory", uuid(warehouse, "factory_id"))
                .addValue("dealer", dealer)
                .addValue("day", day)
                .addValue("batch", inbound ? text(b, "batch") : null)
                .addValue("kind", kind);
        if (sale)
            db.one("SELECT id FROM asset_dealers WHERE id=:dealer AND factory_id=:factory", p);
        var sns = b.path("sns");
        require(sns.isArray() && sns.size() > 0 && sns.size() <= 500, "每单支持 1–500 台");
        UUID id = UUID.randomUUID();
        p.addValue("movement", id);
        db.update(
                "INSERT INTO"
                    + " asset_movements(id,warehouse_id,dealer_id,kind,business_date,batch,actor_id)"
                    + " VALUES(:movement,:wh,:dealer,:kind,:day,:batch,:actor)",
                p);
        Set<String> sorted = new java.util.TreeSet<>();
        sns.forEach(
                v -> {
                    require(v.isTextual() && !v.asText().isBlank(), "SN 无效");
                    sorted.add(v.asText().strip());
                });
        for (String sn : sorted) {
            JsonNode u = db.unit(sn, "u.factory_id=:factory", p, true);
            stage(u, inbound ? "coded" : sale ? "stored" : "rejected");
            if (inbound) require(text(b, "batch").equals(u.path("batch").asText()), sn + " 生产批次不符");
            else require(wh.toString().equals(u.path("warehouse_id").asText()), sn + " 不属于来源仓库");
            if (inbound && !u.path("production_date").isNull())
                require(!day.isBefore(date(u, "production_date")), sn + " 入库日期早于生产日期");
            UUID machine = uuid(u, "machine_id");
            p.addValue("machine", machine);
            if (sale)
                db.update(
                        "UPDATE asset_units SET"
                            + " stage='shipped',dealer_id=:dealer,sale_date=:day,outbound_date=current_date"
                            + " WHERE machine_id=:machine",
                        p);
            else
                db.update(
                        "UPDATE asset_units SET"
                            + " stage='stored',warehouse_id=:wh,inbound_date=:day,dealer_id=NULL"
                            + " WHERE machine_id=:machine",
                        p);
            var detail =
                    db.json
                            .createObjectNode()
                            .put("date", day.toString())
                            .put("warehouse", wh.toString());
            if (sale) detail.put("dealer", dealer.toString());
            db.event(p, machine, kind, detail);
        }
        return db.json.createObjectNode().put("id", id.toString()).put("quantity", sorted.size());
    }
}
