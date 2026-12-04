package com.ifitbest.server.module.asset;

import static com.ifitbest.server.module.asset.AssetData.*;

import com.fasterxml.jackson.databind.JsonNode;

import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.stereotype.Component;

import java.time.LocalDate;
import java.util.UUID;

@Component
class AssetDelivery {
    final AssetData db;

    AssetDelivery(AssetData db) {
        this.db = db;
    }

    static LocalDate warrantyEnd(LocalDate start, int months) {
        LocalDate next = start.plusMonths(months);
        return next.getDayOfMonth() == start.getDayOfMonth() ? next.minusDays(1) : next;
    }

    JsonNode adopt(JsonNode b, MapSqlParameterSource p) {
        p.addValue("sn", text(b, "sn"));
        var m =
                db.one(
                        "SELECT m.*,mm.org_id AS factory FROM machines m JOIN machine_models mm ON"
                                + " mm.id=m.model_id WHERE m.serial_no=:sn AND "
                                + MODEL_ACCESS
                                + " FOR UPDATE OF m",
                        p);
        UUID id = uuid(m, "id");
        p.addValue("machine", id).addValue("factory", uuid(m, "factory"));
        UUID dealer = uuid(b, "dealer");
        p.addValue("dealer", dealer);
        var gym = m.get("gym_id");
        require(gym != null && !gym.isNull(), "存量器械须先核对所属门店");
        p.addValue("gymId", uuid(m, "gym_id"));
        db.one(
                "SELECT d.id FROM asset_dealers d JOIN asset_dealer_stores s ON s.dealer_id=d.id"
                        + " WHERE d.id=:dealer AND factory_id=:factory AND s.gym_id=:gymId",
                p);
        boolean known = !b.path("warrantyStart").asText("").isBlank();
        LocalDate start = known ? date(b, "warrantyStart") : null;
        Integer months = known ? (int) number(b, "months", 0, 240) : null;
        if (known) text(b, "evidence");
        p.addValue("start", start)
                .addValue("end", known ? warrantyEnd(start, months) : null)
                .addValue("months", months);
        db.changed(
                "INSERT INTO"
                    + " asset_units(machine_id,factory_id,dealer_id,gym_id,stage,booked_date,warranty_end,warranty_months)"
                    + " VALUES(:machine,:factory,:dealer,:gymId,'legacy',:start,:end,:months) ON"
                    + " CONFLICT(machine_id) DO UPDATE SET booked_date=excluded.booked_date,"
                    + " warranty_end=excluded.warranty_end,warranty_months=excluded.warranty_months"
                    + " WHERE asset_units.stage='legacy' AND asset_units.booked_date IS NULL AND"
                    + " excluded.booked_date IS NOT NULL AND"
                    + " asset_units.dealer_id=excluded.dealer_id",
                p);
        db.event(p, id, "adopt", b);
        return m;
    }

    JsonNode apply(String action, JsonNode b, MapSqlParameterSource p) {
        boolean channel = java.util.Set.of("receive", "reject", "install").contains(action);
        var u = db.unit(text(b, "sn"), channel ? CHANNEL : STORE, p, true);
        UUID machine = uuid(u, "machine_id");
        p.addValue("machine", machine);
        switch (action) {
            case "receive" -> {
                stage(u, "shipped");
                db.update(
                        "UPDATE asset_units SET stage='received',received_date=current_date WHERE"
                                + " machine_id=:machine",
                        p);
            }
            case "reject" -> {
                stage(u, "shipped");
                text(b, "reason");
                db.update("UPDATE asset_units SET stage='rejected' WHERE machine_id=:machine", p);
            }
            case "install" -> {
                stage(u, "received");
                p.addValue("target", uuid(b, "gym"))
                        .addValue("dealer", uuid(u, "dealer_id"))
                        .addValue("day", date(b, "date"));
                db.one(
                        "SELECT s.gym_id FROM asset_dealer_stores s JOIN gyms g ON g.id=s.gym_id"
                                + " WHERE s.dealer_id=:dealer AND s.gym_id=:target AND"
                                + " g.status='active'",
                        p);
                text(b, "record");
                var photos = b.path("media");
                db.mediaRefs(photos, p, "machine_id", machine, true);
                require(!photos.isEmpty(), "安装验收须附现场照片");
                db.update(
                        "UPDATE asset_units SET"
                                + " stage='installed',gym_id=:target,installed_date=:day WHERE"
                                + " machine_id=:machine",
                        p);
            }
            case "sendBack" -> {
                stage(u, "installed");
                text(b, "reason");
                db.update(
                        "UPDATE asset_units SET stage='received',gym_id=NULL,installed_date=NULL"
                                + " WHERE machine_id=:machine",
                        p);
            }
            case "book" -> {
                stage(u, "installed");
                var spec =
                        db.one(
                                "SELECT warranty_months FROM asset_model_specs WHERE"
                                        + " model_id=:model",
                                p.addValue("model", uuid(u, "model_id")));
                int months = spec.get("warranty_months").asInt();
                LocalDate day = date(u, "today");
                p.addValue("months", months)
                        .addValue("day", day)
                        .addValue("end", warrantyEnd(day, months))
                        .addValue("area", text(b, "area"))
                        .addValue("pos", text(b, "position"))
                        .addValue("person", text(b, "responsible"))
                        .addValue("target", uuid(u, "gym_id"));
                db.update(
                        "UPDATE asset_units SET"
                            + " stage='booked',booked_date=:day,warranty_end=:end,warranty_months=:months,area=:area,position=:pos,responsible=:person"
                            + " WHERE machine_id=:machine",
                        p);
                db.update(
                        "UPDATE machines SET org_id=g.org_id,gym_id=g.id FROM gyms g WHERE"
                                + " g.id=:target AND machines.id=:machine",
                        p);
            }
            case "enable" -> {
                stage(u, "booked");
                p.addValue("day", date(u, "today"))
                        .addValue("runs", optionalNumber(b, "runs", 0))
                        .addValue("minutes", optionalNumber(b, "minutes", 0))
                        .addValue("freq", text(b, "frequency"));
                db.update(
                        "UPDATE asset_units SET"
                            + " stage='enabled',enabled_date=:day,start_count=:runs,meter_count=:runs,start_minutes=:minutes,meter_minutes=:minutes,frequency=:freq"
                            + " WHERE machine_id=:machine",
                        p);
                db.update(
                        "UPDATE machines SET status='active' WHERE id=:machine AND NOT"
                                + " EXISTS(SELECT 1 FROM asset_work WHERE machine_id=:machine AND"
                                + " stopped AND status<>'closed')",
                        p);
                db.update(
                        "UPDATE asset_units SET resume_after_repair=true WHERE machine_id=:machine"
                            + " AND EXISTS(SELECT 1 FROM asset_work WHERE machine_id=:machine AND"
                            + " stopped AND status<>'closed')",
                        p);
            }
            default -> throw new IllegalArgumentException(action);
        }
        db.event(p, machine, action, b);
        return db.json.createObjectNode().put("sn", text(b, "sn"));
    }
}
