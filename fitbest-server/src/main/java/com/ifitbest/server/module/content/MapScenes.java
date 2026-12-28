package com.ifitbest.server.module.content;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.ifitbest.server.common.error.BizException;
import com.ifitbest.server.infra.persistence.AdminUser;
import com.ifitbest.server.module.admin.SystemAudit;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;

@Service
public class MapScenes {
    private final JdbcTemplate db;
    private final ObjectMapper json;
    private final SystemAudit audit;

    public MapScenes(JdbcTemplate db, ObjectMapper json, SystemAudit audit) {
        this.db=db;
        this.json=json;
        this.audit=audit;
    }

    record Entry(UUID id,long revision,Long published_revision,String status,JsonNode payload) {}
    record Save(UUID id,long expected_revision,ObjectNode payload) {}
    record Change(long revision,String action) {}
    record Option(String id,String kind,long revision,String name) {}

    private JsonNode parse(String raw) {
        try { return json.readTree(raw); }
        catch (java.io.IOException ex) { throw new IllegalStateException(ex); }
    }

    Map<String,Object> list(boolean admin,int page,int size,String q,String status,String sport,String difficulty) {
        check(page>0 && page<=1000000 && size>0 && size<=100 && q.length()<=120);
        String source=admin ? """
            FROM map_scene s JOIN map_scene_revision r USING(id,revision)
            """ : """
            FROM (SELECT id,revision,revision published_revision,'PUBLISHED' status,name,distance,point_count,payload
                FROM available_map) r
            """;
        String where=" WHERE strpos(lower(name),lower(?))>0 AND (?='' OR status=?)"
            +" AND (?='' OR payload->>'sport'=?) AND (?='' OR payload->>'difficulty'=?)";
        var total=db.queryForObject("SELECT count(*) "+source+where,Long.class,q,status,status,sport,sport,difficulty,difficulty);
        var rows=db.query("SELECT id,revision,published_revision,status,name,distance,point_count, payload->>'sport',payload->>'difficulty',payload->>'goal',payload->>'media_url' "+source+where+
            " ORDER BY name,id LIMIT ? OFFSET ?",(r,n)->new Entry(r.getObject(1,UUID.class),r.getLong(2),
                r.getObject(3,Long.class),r.getString(4),json.createObjectNode().put("name",r.getString(5))
                    .put("distance_meters",r.getDouble(6)).put("point_count",r.getInt(7))
                    .put("sport",r.getString(8)).put("difficulty",r.getString(9)).put("goal",r.getString(10))
                    .put("media_url",r.getString(11))),q,status,status,sport,sport,difficulty,difficulty,size,(page-1)*size);
        return Map.of("total",total,"items",rows);
    }

    Entry detail(UUID id,boolean admin) {
        var sql=admin ? "SELECT id,revision,published_revision,status,payload FROM map_scene JOIN map_scene_revision USING(id,revision) WHERE id=?"
            : "SELECT id,revision,revision,'PUBLISHED',payload FROM available_map WHERE id=?";
        return db.query(sql,(r,n)->new Entry(id,r.getLong(2),r.getObject(3,Long.class),r.getString(4),
            parse(r.getString(5))),id).stream().findFirst().orElseThrow(()->BizException.notFound("地图场景不存在或已下线"));
    }

    Map<String,List<Map<String,String>>> dictionaries() {
        Map<String,List<Map<String,String>>> result=new LinkedHashMap<>();
        db.query("SELECT kind,code,label FROM map_dictionary ORDER BY position",r->{
            result.computeIfAbsent(r.getString(1),k->new ArrayList<>()).add(Map.of("value",r.getString(2),"label",r.getString(3)));
        });
        return result;
    }

    Map<String,Object> options(String keyword,String selected) {
        check(keyword.length()<=120 && selected.length()<=6000);
        var rows=db.query("""
            SELECT id,kind,revision,name FROM map_reference
            WHERE strpos(lower(name),lower(?))>0 OR id=ANY(string_to_array(?,','))
            ORDER BY (id=ANY(string_to_array(?,','))) DESC,name,id LIMIT 121
            """,(r,n)->new Option(r.getString(1),r.getString(2),r.getLong(3),r.getString(4)),keyword,selected,selected);
        int limit=20+(int)rows.stream().filter(r->Arrays.asList(selected.split(",")).contains(r.id())).count();
        return Map.of("items",rows.stream().limit(limit).toList(),"limited",rows.size()>limit);
    }

    private static void check(boolean ok) {
        if(!ok) throw BizException.badRequest("请检查地图场景字段、路线点位和关联内容");
    }

    private String code(String kind,String label) {
        return db.query("SELECT code FROM map_dictionary WHERE kind=? AND label=?",(r,n)->r.getString(1),kind,label)
            .stream().findFirst().orElseThrow(()->BizException.badRequest("请选择有效的目标、难度和路线标签"));
    }

    private static double number(JsonNode p,String key,double min,double max) {
        var v=p.path(key);
        check(v.isNumber() && v.asDouble()>=min && v.asDouble()<=max);
        return v.asDouble();
    }

    private ObjectNode normalize(ObjectNode p) {
        check(p!=null && p.path("name").isTextual() && !p.path("name").asText().isBlank() && p.path("name").asText().length()<=120);
        var out=json.createObjectNode().put("name",p.path("name").asText().trim());
        String sport=p.path("sport").asText();
        check(Set.of("running","cycling").contains(sport));
        out.put("sport",sport);
        for(String key:List.of("goal","difficulty")){
            String label=p.path(key).asText();
            out.put(key,label).put(key+"_code",code("training_"+key,label));
        }
        out.put("difficulty_label",out.path("difficulty").asText());
        var tags=out.putArray("tags");
        var codes=out.putArray("tag_codes");
        check(!p.has("tags") || p.get("tags").isArray() && p.get("tags").size()<=20);
        for(var tag:p.path("tags")){
            tags.add(tag.asText());
            codes.add(code("route_scene_tag",tag.asText()));
        }
        var points=p.path("points");
        check(points.isArray() && points.size()>=2 && points.size()<=20000);
        var track=out.putArray("points");
        double last=-1;
        for(var point:points) {
            double meters=number(point,"meters",0,1000000);
            check(last<0 ? meters==0 : meters>last);
            String label=point.path("label").asText("");
            check(label.length()<=100);
            track.addObject().put("longitude",number(point,"longitude",-180,180))
                .put("latitude",number(point,"latitude",-90,90)).put("meters",meters).put("label",label);
            last=meters;
        }
        out.put("distance_meters",last);
        MapProfile.populate(p,out);
        if(p.hasNonNull("media_asset_id")){
            UUID asset=assetId(p);
            check(p.path("media_asset_revision").asInt()==1);
            out.put("media_asset_id",asset.toString()).put("media_asset_revision",1)
                .put("media_url","/api/v1/map-scenes/assets/"+asset+"/versions/1/file");
        }
        var links=out.putArray("associations");
        check(p.path("associations").isArray() && p.path("associations").size()<=100);
        for(var ref:p.path("associations")){
            String id=ref.path("id").asText(),kind=ref.path("kind").asText();
            long revision=ref.path("revision").asLong();
            String name=db.query("SELECT name FROM map_reference WHERE id=? AND kind=? AND revision=?",
                (r,n)->r.getString(1),id,kind,revision).stream().findFirst()
                .orElseThrow(()->BizException.conflict("关联内容已变更，请重新选择"));
            links.addObject().put("id",id).put("kind",kind).put("revision",revision).putObject("snapshot").put("name",name);
        }
        return out;
    }

    private static UUID assetId(JsonNode p) {
        try {return UUID.fromString(p.path("media_asset_id").asText());}
        catch(IllegalArgumentException ex){throw BizException.badRequest("无效的图片标识");}
    }

    @Transactional
    public Entry save(AdminUser actor,Save input) {
        check(input.id()!=null && input.expected_revision()>=0);
        var data=normalize(input.payload());
        long next=input.expected_revision()+1;
        UUID id=input.id();
        int count=next==1 ? db.update("INSERT INTO map_scene(id,revision,status) VALUES (?,1,'DRAFT') ON CONFLICT DO NOTHING",id)
            : db.update("UPDATE map_scene SET revision=revision+1,status='DRAFT' WHERE id=? AND revision=?",id,next-1);
        if(count!=1)throw BizException.conflict("版本已变更，请刷新后重试");
        db.update("INSERT INTO map_scene_revision(id,revision,payload) VALUES (?,?,?::jsonb)",id,next,data.toString());
        Set<UUID> images=new HashSet<>();
        if(data.has("media_asset_id"))images.add(assetId(data));
        for(var marker:data.path("markers"))for(var image:marker.path("images"))images.add(assetId(image));
        for(UUID image:images){
            if(db.update("""
                INSERT INTO map_scene_image SELECT ?,?,id FROM map_asset
                WHERE id=? AND NOT archived AND expires>=current_date
                """,id,next,image)!=1)throw BizException.badRequest("图片已过期或不存在");
        }
        audit.record(actor,null,null,"map.save","map-scene",id.toString(),Map.of("revision",next));
        return detail(id,true);
    }

    @Transactional
    public Entry change(AdminUser actor,UUID id,Change change) {
        boolean publish="PUBLISH".equals(change.action());
        check(publish || "OFFLINE".equals(change.action()));
        var row=detail(id,true);
        if(publish) {
            normalize((ObjectNode)row.payload());
            if(row.payload().path("grades").isEmpty())throw BizException.badRequest("请先完成海拔计算");
        }
        int count=db.update(publish
            ? "UPDATE map_scene SET status='PUBLISHED',published_revision=revision WHERE id=? AND revision=? AND status<>'PUBLISHED'"
            : "UPDATE map_scene SET status='OFFLINE',published_revision=NULL WHERE id=? AND revision=? AND published_revision IS NOT NULL",
            id,change.revision());
        if(count!=1)throw BizException.conflict("状态或版本已变更，请刷新");
        if(publish)detail(id,false);
        audit.record(actor,null,null,"map."+change.action(),"map-scene",id.toString(),Map.of("revision",change.revision()));
        return detail(id,true);
    }
}
