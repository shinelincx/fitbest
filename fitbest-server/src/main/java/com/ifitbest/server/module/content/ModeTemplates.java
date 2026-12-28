package com.ifitbest.server.module.content;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.ifitbest.server.common.error.BizException;
import com.ifitbest.server.infra.persistence.AdminUser;
import com.ifitbest.server.module.admin.SystemAudit;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.util.*;

@Service
public class ModeTemplates {
    public record Entry(UUID id, long revision, String status, Long published_revision, JsonNode payload) {}
    public record Change(long revision, String action, ObjectNode payload) {}
    private final JdbcTemplate db;
    private final com.fasterxml.jackson.databind.ObjectMapper json;
    private final SystemAudit audit;

    public ModeTemplates(JdbcTemplate db, com.fasterxml.jackson.databind.ObjectMapper json, SystemAudit audit) {
        this.db = db;
        this.json = json;
        this.audit = audit;
    }

    private JsonNode parse(String raw) {
        try { return json.readTree(raw); }
        catch (java.io.IOException ex) { throw new IllegalStateException(ex); }
    }

    List<Entry> list() {
        return db.query("select * from mode_template order by payload->>'catalog_code', payload->>'name'",
            (r,n) -> new Entry(r.getObject("id", UUID.class), r.getLong("revision"), r.getString("status"),
                r.getObject("published_revision", Long.class), parse(r.getString("payload"))));
    }

    List<Map<String,Object>> cards(String machine) {
        String sport = switch (machine) {
            case "treadmill" -> "running";
            case "bike", "spin", "upright" -> "cycling";
            case "rep" -> "strength";
            case "stair" -> "K8";
            case "ski" -> "K7533W";
            case "rower" -> "rowing";
            default -> machine;
        };
        return db.query("""
            select id,published,published_revision from mode_template
            where published->>'public_visible'='true' and coalesce(published->>'sport',published->>'catalog_code')=?
            order by published->>'name'
            """, (r,n) -> {
                var p = parse(r.getString("published"));
                return Map.<String,Object>of("id",r.getString("id"),"kind","MODE_TEMPLATE","title",p.path("name").asText(),
                    "description",p.path("catalog_code").asText()+" · "+p.path("goal").asText()+" · "+p.path("difficulty").asText(),
                    "revision",r.getLong("published_revision"),"template",p);
            }, sport);
    }

    @Transactional
    public Entry change(AdminUser actor, UUID id, Change input) {
        int count;
        if ("save".equals(input.action())) {
            var p = input.payload();
            validate(p);
            count = input.revision()==0
                ? db.update("insert into mode_template(id,revision,status,payload) values (?,1,'DRAFT',?::jsonb) on conflict do nothing",id,p.toString())
                : db.update("update mode_template set revision=revision+1,status='DRAFT',payload=?::jsonb where id=? and revision=?",p.toString(),id,input.revision());
        } else if ("publish".equals(input.action())) {
            count = db.update("""
                update mode_template set published=payload,published_revision=revision,status='PUBLISHED'
                where id=? and revision=? and status<>'PUBLISHED'
                """, id,input.revision());
        } else if ("offline".equals(input.action())) {
            count = db.update("""
                update mode_template set published=null,published_revision=null,status='OFFLINE'
                where id=? and revision=? and published is not null
                """, id,input.revision());
        } else throw BizException.badRequest("不支持的操作");
        if (count!=1) throw BizException.conflict("模板已变更，请刷新");
        if ("save".equals(input.action())) {
            db.update("insert into mode_template_revision select id,revision,payload from mode_template where id=?",id);
        }
        audit.record(actor,null,null,"mode-template."+input.action(),"mode-template",id.toString(),Map.of("revision",input.revision()));
        return list().stream().filter(e -> e.id().equals(id)).findFirst().orElseThrow();
    }

    private static void check(boolean ok) {
        if (!ok) throw BizException.badRequest("请检查模板型号、动作、目标和训练参数");
    }

    private static int number(JsonNode v,int min,int max) {
        check(v.isIntegralNumber() && v.canConvertToInt() && v.asInt()>=min && v.asInt()<=max);
        return v.asInt();
    }

    private void validate(ObjectNode p) {
        check(p!=null && p.path("name").isTextual() && !p.path("name").asText().isBlank()
            && p.path("name").asText().length()<=120 && p.path("public_visible").isBoolean());
        var sources = db.query("select payload from mode_template_revision where revision=1 and payload->>'catalog_id'=?",
            (r,n)->parse(r.getString(1)),p.path("catalog_id").asText());
        check(!sources.isEmpty());
        var model = sources.get(0);
        for (String key : List.of("catalog_name","catalog_code","training_category","sport","exercise_id","exercise_revision","exercise_name")) {
            if (model.has(key)) check(model.path(key).equals(p.path(key)));
            else check(!p.has(key));
        }
        for (String key : List.of("difficulty","goal")) {
            check(Boolean.TRUE.equals(db.queryForObject("select exists(select from mode_template_revision where revision=1 and payload->>?=? and payload->>?=?)",
                Boolean.class,key,p.path(key).asText(),key+"_code",p.path(key+"_code").asText())));
        }
        if ("strength".equals(p.path("training_category").asText())) {
            check(!p.has("stages"));
            var sets = p.path("sets");
            check(sets.isArray() && !sets.isEmpty() && sets.size()<=100);
            for (var set : sets) {
                if ("time".equals(set.path("by").asText())) number(set.path("seconds"),1,3600);
                else {
                    check("reps".equals(set.path("by").asText()));
                    number(set.path("max_reps"),number(set.path("min_reps"),1,1000),1000);
                }
                number(set.path("rest_seconds"),0,3600);
                var load = set.path("load");
                check(Set.of("choose","kg","level","bodyweight","assistance_kg").contains(load.path("kind").asText()));
                if (load.hasNonNull("value")) check(load.get("value").isNumber() && load.get("value").asDouble()>=0 && load.get("value").asDouble()<=2000);
            }
            return;
        }
        check(!p.has("sets"));
        var stages = p.path("stages");
        var mode = p.path("mode_type").asText();
        check(Set.of("free","continuous","interval").contains(mode) && stages.isArray() && stages.size()<=100);
        boolean legacy = !model.has("sport");
        check(!legacy || mode.equals("interval"));
        check(mode.equals("free") ? stages.isEmpty() : stages.size()>=(mode.equals("interval")?2:1));
        int repeats = legacy ? 1 : number(p.path("repeats"),1,mode.equals("interval")?100:1);
        long seconds=0, meters=0;
        for (var stage : stages) {
            if (legacy) {
                seconds += number(stage.path("seconds"),1,86400);
                continue;
            }
            check(Set.of("warmup","work","recovery","cooldown").contains(stage.path("phase").asText()));
            if ("time".equals(stage.path("by").asText())) seconds += number(stage.path("target"),1,86400);
            else {
                check("distance".equals(stage.path("by").asText()));
                meters += number(stage.path("target"),1,1000000);
            }
            var intensity=stage.path("intensity");
            if (!intensity.isMissingNode() && !intensity.isNull()) {
                var low=intensity.path("min");
                var high=intensity.path("max");
                check(low.isNumber() && high.isNumber() && low.asDouble()>=0 && high.asDouble()>=low.asDouble() && high.asDouble()<=7200);
                var metrics = switch(model.path("sport").asText()) {
                    case "running" -> Set.of("speed_kmh","pace_s_km","incline_pct");
                    case "rowing" -> Set.of("pace_s_500m","power_w","stroke_rate","level");
                    case "cycling" -> Set.of("power_w","cadence_rpm","level","speed_kmh");
                    default -> Set.of("level","cadence_rpm","speed_kmh");
                };
                check(metrics.contains(intensity.path("metric").asText()));
            }
        }
        check(seconds*repeats<=86400 && meters*repeats<=1000000);
        p.put("duration_seconds",seconds*repeats);
        p.put("distance_meters",meters*repeats);
    }
}
