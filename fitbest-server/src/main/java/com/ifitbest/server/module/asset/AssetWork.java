package com.ifitbest.server.module.asset;

import static com.ifitbest.server.module.asset.AssetData.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.ifitbest.server.common.error.BizException;

import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;

@Component
class AssetWork {
    final AssetData db;

    AssetWork(AssetData db) {
        this.db = db;
    }

    JsonNode plan(JsonNode b, MapSqlParameterSource p) {
        p.addValue("dealer", uuid(b, "dealer"));
        db.one("SELECT id FROM asset_dealers d WHERE id=:dealer AND " + DISPATCH, p);
        var items = b.path("items");
        require(items.isArray() && !items.isEmpty() && items.size() <= 100, "保养计划须有检查项");
        Set<String> names = new HashSet<>();
        items.forEach(i -> require(names.add(text(i, "name")), "检查项名称重复"));
        p.addValue("name", text(b, "name"))
                .addValue("type", text(b, "type"))
                .addValue("freq", text(b, "frequency"))
                .addValue("items", items.toString())
                .addValue("days", optionalNumber(b, "days", 1))
                .addValue("runs", optionalNumber(b, "runs", 1))
                .addValue("mins", optionalNumber(b, "minutes", 1));
        require(
                p.getValue("days") != null
                        || p.getValue("runs") != null
                        || p.getValue("mins") != null,
                "至少设置一个触发阈值");
        if (!b.path("plan").asText("").isBlank()) {
            UUID plan = uuid(b, "plan");
            db.changed(
                    "UPDATE asset_plans SET"
                        + " name=:name,machine_type=:type,frequency=:freq,days=:days,runs=:runs,minutes=:mins,items=CAST(:items"
                        + " AS jsonb) WHERE id=:plan AND dealer_id=:dealer",
                    p.addValue("plan", plan));
            return db.json.createObjectNode().put("id", plan.toString());
        }
        return db.returning(
                "INSERT INTO"
                    + " asset_plans(dealer_id,name,machine_type,frequency,days,runs,minutes,items)"
                    + " VALUES(:dealer,:name,:type,:freq,:days,:runs,:mins,CAST(:items AS jsonb))"
                    + " RETURNING id",
                p);
    }

    @Scheduled(fixedDelayString = "${fitbest.assets.schedule-delay-ms:60000}")
    @Transactional
    public void generateDue() {
        db.update(
                """
INSERT INTO asset_work(machine_id,dealer_id,plan_id,kind,status,description,checklist,previous_work,opened_count,opened_minutes)
SELECT u.machine_id,u.dealer_id,p.id,'maintenance','open',p.name,p.items,last.id,u.meter_count,u.meter_minutes
FROM asset_units u JOIN machines m ON m.id=u.machine_id JOIN machine_models mm ON mm.id=m.model_id
JOIN gyms g ON g.id=u.gym_id JOIN asset_plans p ON p.dealer_id=u.dealer_id
  AND p.machine_type=mm.type::text AND p.frequency=u.frequency
LEFT JOIN LATERAL (SELECT w.id,w.closed_date,w.closed_count,w.closed_minutes FROM asset_work w
  WHERE w.machine_id=u.machine_id AND w.plan_id=p.id AND w.status='closed' ORDER BY w.closed_date DESC,w.created_at DESC LIMIT 1) last ON true
WHERE u.stage IN ('enabled','legacy') AND m.status<>'retired' AND
((now() AT TIME ZONE g.timezone)::date >= coalesce(last.closed_date,u.enabled_date)+p.days
 OR u.meter_count-coalesce(last.closed_count,u.start_count)>=p.runs
 OR u.meter_minutes-coalesce(last.closed_minutes,u.start_minutes)>=p.minutes)
ON CONFLICT DO NOTHING
""",
                new MapSqlParameterSource());
    }

    JsonNode meter(JsonNode b, MapSqlParameterSource p) {
        var u = db.unit(text(b, "sn"), CHANNEL, p, true);
        stage(u, "enabled", "legacy");
        Object runs = optionalNumber(b, "runs", 0), mins = optionalNumber(b, "minutes", 0);
        require(runs != null || mins != null, "请填写表计读数");
        text(b, "evidence");
        UUID id = uuid(u, "machine_id");
        p.addValue("machine", id)
                .addValue("r", runs)
                .addValue("t", mins)
                .addValue("freq", b.path("frequency").asText("").strip());
        db.changed(
                """
UPDATE asset_units SET start_count=coalesce(start_count,:r),start_minutes=coalesce(start_minutes,:t),
meter_count=coalesce(:r,meter_count),meter_minutes=coalesce(:t,meter_minutes),
enabled_date=coalesce(enabled_date,CAST(:today AS date)),frequency=coalesce(nullif(:freq,''),frequency)
WHERE machine_id=:machine AND coalesce(CAST(:r AS bigint),meter_count,0)>=coalesce(meter_count,0)
AND coalesce(CAST(:t AS bigint),meter_minutes,0)>=coalesce(meter_minutes,0)
""",
                p.addValue("today", date(u, "today")));
        db.event(p, id, "meter", b);
        generateDue();
        return db.json.createObjectNode().put("saved", true);
    }

    static String warranty(JsonNode u) {
        if (u.path("warranty_end").isNull() || u.path("booked_date").isNull()) return "待核实";
        LocalDate day = date(u, "today");
        return !day.isBefore(date(u, "booked_date")) && !day.isAfter(date(u, "warranty_end"))
                ? "在保"
                : "过保";
    }

    JsonNode report(String kind, JsonNode b, MapSqlParameterSource p) {
        var u = db.unit(text(b, "sn"), STORE, p, true);
        stage(u, "booked", "enabled", "legacy");
        UUID id = uuid(u, "machine_id");
        p.addValue("machine", id).addValue("dealer", uuid(u, "dealer_id"));
        var media = b.path("media");
        db.mediaRefs(media, p, "machine_id", id, false);
        boolean stop = b.path("stop").asBoolean();
        p.addValue("kind", kind)
                .addValue("desc", text(b, "description"))
                .addValue("media", media.toString())
                .addValue("stop", stop)
                .addValue("warranty", warranty(u));
        var w =
                db.returning(
                        "INSERT INTO"
                            + " asset_work(machine_id,dealer_id,kind,status,description,media,stopped,warranty)"
                            + " VALUES(:machine,:dealer,:kind,'open',:desc,CAST(:media AS"
                            + " jsonb),:stop,:warranty) RETURNING id",
                        p);
        if (stop) stop(p);
        db.event(p, id, kind, w);
        return w;
    }

    void stop(MapSqlParameterSource p) {
        db.update(
                "UPDATE asset_units SET resume_after_repair=true WHERE machine_id=:machine AND"
                        + " EXISTS(SELECT 1 FROM machines WHERE id=:machine AND status='active')",
                p);
        db.update(
                "UPDATE machines SET status='maintenance' WHERE id=:machine AND status='active'",
                p);
    }

    JsonNode change(String action, JsonNode b, MapSqlParameterSource p) {
        boolean accept = action.equals("accept") || action.equals("rework");
        var u = db.unit(text(b, "sn"), accept ? STORE : CHANNEL, p, true);
        UUID machine = uuid(u, "machine_id");
        p.addValue("machine", machine).addValue("work", uuid(b, "work"));
        var w =
                db.one(
                        "SELECT * FROM asset_work WHERE machine_id=:machine AND id=:work FOR"
                                + " UPDATE",
                        p);
        String status = text(w, "status"), kind = text(w, "kind");
        if (status.equals("closed")) throw BizException.conflict("工单已关闭，请保留现场记录并联系渠道负责人");
        switch (action) {
            case "assign" -> {
                db.one(
                        "SELECT id FROM asset_dealers d WHERE id=:dealer AND " + DISPATCH,
                        p.addValue("dealer", uuid(w, "dealer_id")));
                require(!status.equals("review"), "工单待门店验收");
                p.addValue("tech", uuid(b, "technician")).addValue("dealer", uuid(w, "dealer_id"));
                db.one(
                        "SELECT admin_id FROM asset_dealer_staff WHERE dealer_id=:dealer AND"
                                + " admin_id=:tech",
                        p);
                db.update(
                        "UPDATE asset_work SET technician=:tech,status='assigned',stopped=stopped"
                                + " OR :stop WHERE id=:work",
                        p.addValue(
                                "stop", !kind.equals("maintenance") && b.path("stop").asBoolean()));
                if (!kind.equals("maintenance") && b.path("stop").asBoolean()) stop(p);
            }
            case "complete" -> {
                if (!Set.of("assigned", "waiting").contains(status)
                        || !w.path("technician").asText().equals(p.getValue("actor").toString()))
                    throw BizException.conflict("工单已改派或状态已变化，请联系渠道负责人");
                if (kind.equals("maintenance")) {
                    var answers = b.path("answers");
                    require(answers.isObject(), "请完成检查项");
                    for (var item : w.path("checklist")) {
                        var answer = answers.path(text(item, "name"));
                        if (item.path("required").asBoolean(true)) text(answer, "result");
                        var media = answer.path("media");
                        if (item.path("photo").asBoolean())
                            require(media.isArray() && !media.isEmpty(), "检查项缺少照片");
                        if (!media.isMissingNode())
                            db.mediaRefs(media, p, "machine_id", machine, true);
                    }
                } else {
                    text(b, "record");
                    db.mediaRefs(b.path("media"), p, "machine_id", machine, false);
                    var outstanding =
                            db.rows(
                                    "SELECT part_id FROM asset_part_moves WHERE work_id=:work GROUP"
                                            + " BY part_id HAVING sum(CASE WHEN kind='issue' THEN"
                                            + " quantity ELSE -quantity END)>0",
                                    p);
                    require(outstanding.isEmpty(), "请先登记配件实耗或退回余料");
                }
                LocalDate day = date(u, "today");
                Object count = null, minutes = null;
                if (kind.equals("maintenance")) {
                    try {
                        var zone = java.time.ZoneId.of(text(u, "timezone"));
                        day =
                                java.time.Instant.parse(text(b, "finishedAt"))
                                        .atZone(zone)
                                        .toLocalDate();
                        LocalDate opened =
                                java.time.OffsetDateTime.parse(text(w, "created_at"))
                                        .atZoneSameInstant(zone)
                                        .toLocalDate();
                        require(
                                !day.isBefore(opened) && !day.isAfter(date(u, "today")),
                                "完工日期不在工单有效范围");
                    } catch (java.time.DateTimeException e) {
                        throw BizException.badRequest("完工时间格式无效");
                    }
                    count =
                            w.path("opened_count").isNull()
                                    ? optionalNumber(b, "runs", 0)
                                    : number(
                                            b,
                                            "runs",
                                            w.path("opened_count").asLong(),
                                            Long.MAX_VALUE);
                    minutes =
                            w.path("opened_minutes").isNull()
                                    ? optionalNumber(b, "minutes", 0)
                                    : number(
                                            b,
                                            "minutes",
                                            w.path("opened_minutes").asLong(),
                                            Long.MAX_VALUE);
                    db.update(
                            "UPDATE asset_units SET meter_count=greatest(meter_count,CAST(:count AS"
                                + " bigint)),meter_minutes=greatest(meter_minutes,CAST(:minutes AS"
                                + " bigint)) WHERE machine_id=:machine",
                            p.addValue("count", count).addValue("minutes", minutes));
                }
                p.addValue("result", b.toString())
                        .addValue("count", count)
                        .addValue("minutes", minutes)
                        .addValue("day", day)
                        .addValue("maint", kind.equals("maintenance"));
                db.update(
                        """
UPDATE asset_work SET status=CASE WHEN :maint THEN 'closed' ELSE 'review' END,
completion=CAST(:result AS jsonb),closed_date=CASE WHEN :maint THEN CAST(:day AS date) END,
closed_count=:count,closed_minutes=:minutes WHERE asset_work.id=:work
""",
                        p);
            }
            case "rework", "accept" -> {
                require(status.equals("review"), "须先完成维修并提交验收");
                text(b, "record");
                if (action.equals("rework"))
                    db.update("UPDATE asset_work SET status='assigned' WHERE id=:work", p);
                else {
                    db.update(
                            "UPDATE asset_work SET status='closed',closed_date=:day WHERE id=:work",
                            p.addValue("day", date(u, "today")));
                    if (kind.equals("return")) {
                        if (!b.path("replacement").asText("").isBlank()) {
                            JsonNode replacement = db.unit(text(b, "replacement"), STORE, p, true);
                            require(
                                    uuid(replacement, "machine_id").compareTo(machine) != 0
                                            && replacement.get("gym_id").equals(u.get("gym_id")),
                                    "换新机须为本店另一台器械");
                            db.update(
                                    "UPDATE asset_work SET replacement_id=:repl WHERE id=:work",
                                    p.addValue("repl", uuid(replacement, "machine_id")));
                        }
                        db.update(
                                "UPDATE asset_units SET stage='returned',resume_after_repair=false"
                                        + " WHERE machine_id=:machine",
                                p);
                        db.update("UPDATE machines SET status='retired' WHERE id=:machine", p);
                    } else if (b.path("restore").asBoolean()) restore(p);
                }
            }
            default -> throw new IllegalArgumentException(action);
        }
        db.event(p, machine, action, b);
        return db.json.createObjectNode().put("id", text(b, "work"));
    }

    boolean restore(MapSqlParameterSource p) {
        int ok =
                db.update(
                        """
UPDATE asset_units SET resume_after_repair=false WHERE machine_id=:machine AND resume_after_repair AND stage IN ('legacy','enabled')
AND NOT EXISTS(SELECT 1 FROM asset_work WHERE machine_id=:machine AND stopped AND status<>'closed')
""",
                        p);
        if (ok == 1)
            db.update(
                    "UPDATE machines SET status='active' WHERE id=:machine AND"
                            + " status='maintenance'",
                    p);
        return ok == 1;
    }

    JsonNode conflict(boolean resolve, JsonNode b, MapSqlParameterSource p) {
        if (resolve) {
            p.addValue("id", uuid(b, "id")).addValue("resolution", text(b, "resolution"));
            db.changed(
                    "UPDATE asset_visit_conflicts c SET resolution=:resolution,resolved_by=:actor"
                            + " FROM asset_work w JOIN asset_dealers d ON d.id=w.dealer_id WHERE"
                            + " w.id=c.work_id AND c.id=:id AND c.resolution IS NULL AND "
                            + DISPATCH,
                    p);
            return db.json.createObjectNode().put("saved", true);
        }
        var u = db.unit(text(b, "sn"), CHANNEL, p, false);
        UUID machine = uuid(u, "machine_id");
        p.addValue("machine", machine).addValue("work", uuid(b, "work"));
        db.one(
                """
SELECT w.id FROM asset_work w WHERE w.id=:work AND w.machine_id=:machine AND w.kind='maintenance'
AND (w.technician=:actor OR EXISTS(SELECT 1 FROM asset_events e WHERE e.machine_id=:machine
AND e.action='assign' AND e.detail->>'work'=CAST(:work AS text) AND e.detail->>'technician'=CAST(:actor AS text)))
""",
                p);
        JsonNode answers = b.path("answers");
        require(answers.isObject() && !answers.isEmpty(), "缺少现场记录");
        answers.forEach(
                item -> {
                    if (item.has("media"))
                        db.mediaRefs(item.get("media"), p, "machine_id", machine, true);
                });
        return db.returning(
                "INSERT INTO asset_visit_conflicts(work_id,technician,evidence)"
                        + " VALUES(:work,:actor,CAST(:evidence AS jsonb)) RETURNING id",
                p.addValue("evidence", answers.toString()));
    }

    JsonNode part(JsonNode b, MapSqlParameterSource p) {
        String kind = text(b, "kind");
        require(Set.of("opening", "stockin", "issue", "use", "return").contains(kind), "配件操作无效");
        boolean stock = kind.equals("opening") || kind.equals("stockin");
        p.addValue("dealer", uuid(b, "dealer"));
        db.one(
                "SELECT id FROM asset_dealers d WHERE d.id=:dealer AND "
                        + (stock ? DISPATCH : DEALER_ACCESS),
                p);
        p.addValue("sku", text(b, "sku"))
                .addValue("q", number(b, "quantity", 1, 1000000))
                .addValue("kind", kind);
        UUID work = null, machine = null;
        if (stock)
            db.update(
                    "INSERT INTO asset_parts(dealer_id,sku,name) VALUES(:dealer,:sku,:name) ON"
                            + " CONFLICT DO NOTHING",
                    p.addValue("name", text(b, "name")));
        else {
            var u = db.unit(text(b, "sn"), CHANNEL, p, true);
            machine = uuid(u, "machine_id");
            work = uuid(b, "work");
            p.addValue("work", work).addValue("machine", machine);
            db.one(
                    "SELECT id FROM asset_work WHERE id=:work AND machine_id=:machine AND"
                        + " dealer_id=:dealer AND technician=:actor AND kind IN ('repair','return')"
                        + " AND status IN ('assigned','waiting') FOR UPDATE",
                    p);
        }
        var part =
                db.one(
                        "SELECT * FROM asset_parts WHERE dealer_id=:dealer AND sku=:sku FOR UPDATE",
                        p);
        p.addValue("part", uuid(part, "id"))
                .addValue("work", work)
                .addValue("pos", kind.equals("use") ? text(b, "position") : null);
        if (kind.equals("opening"))
            require(
                    db.rows("SELECT id FROM asset_part_moves WHERE part_id=:part LIMIT 1", p)
                            .isEmpty(),
                    "已建立期初库存");
        if (kind.equals("issue")
                && part.get("stock").asLong() < number(b, "quantity", 1, 1000000)) {
            db.update("UPDATE asset_work SET status='waiting' WHERE id=:work", p);
            db.event(p, machine, "waiting", b);
            return db.json.createObjectNode().put("status", "waiting");
        }
        if (kind.equals("use") || kind.equals("return")) {
            var balance =
                    db.one(
                            "SELECT coalesce(sum(CASE WHEN kind='issue' THEN quantity ELSE"
                                    + " -quantity END),0) AS held FROM asset_part_moves WHERE"
                                    + " part_id=:part AND work_id=:work",
                            p);
            require(
                    balance.get("held").asLong() >= number(b, "quantity", 1, 1000000),
                    "数量超过工单尚未核销的领用数量");
        }
        db.update(
                "UPDATE asset_parts SET stock=stock+CASE WHEN :kind='issue' THEN -CAST(:q AS"
                        + " integer) WHEN :kind='use' THEN 0 ELSE CAST(:q AS integer) END WHERE"
                        + " id=:part",
                p);
        db.update(
                "INSERT INTO asset_part_moves(part_id,work_id,actor_id,kind,quantity,position)"
                        + " VALUES(:part,:work,:actor,:kind,:q,:pos)",
                p);
        if (machine != null) db.event(p, machine, "part", b);
        return db.json.createObjectNode().put("saved", true);
    }
}
