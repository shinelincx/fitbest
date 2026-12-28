package com.ifitbest.server.module.content;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;

import java.util.Set;
import java.util.UUID;

import com.ifitbest.server.common.error.BizException;

/** Canonical profile derived from distance, never from client-supplied grades. */
final class MapProfile {
    static void populate(JsonNode p,ObjectNode out) {

        require(p.path("scene_version").isInt() && p.path("scene_version").asInt()==2);
        out.put("scene_version",2);
        for(String key:TEXT) out.put(key,text(p,key,key.equals("description")?600:180));
        int step=p.path("segment_m").asInt();
        require(p.path("segment_m").isInt() && Set.of(50,100,200,500).contains(step));
        out.put("segment_m",step);
        var points=out.withArray("points");
        double length=out.path("distance_meters").asDouble();
        boolean complete=true;
        for(int i=0;i<points.size();i++){
            var source=p.path("points").get(i);
            var point=(ObjectNode)points.get(i);
            for(String key:new String[]{"elevation","raw_elevation"})
                if(source.hasNonNull(key))point.put(key,value(source,key,-500,9000));
            complete &= point.has("elevation");
        }
        var grades=out.putArray("grades");
        if(complete){
            int j=1;
            double last=points.get(0).path("elevation").asDouble();
            for(int start=0;start<length;start+=step){
                double end=Math.min(length,start+step);
                while(j<points.size()-1 && points.get(j).path("meters").asDouble()<end)j++;
                var a=points.get(j-1);var b=points.get(j);
                double x=a.path("meters").asDouble(),y=b.path("meters").asDouble();
                double h=a.path("elevation").asDouble();
                double next=h+(b.path("elevation").asDouble()-h)*(end-x)/(y-x);
                double grade=100*(next-last)/(end-start);
                require(Double.isFinite(grade));
                grades.addObject().put("start",start).put("end",end).put("grade",Math.round(grade*100)/100d);
                last=next;
            }
        }
        var markers=p.path("markers");
        require(markers.isArray() && markers.size()<=200);
        var result=out.putArray("markers");
        int count=0;
        for(var marker:markers){
            double start=value(marker,"start",0,length),end=value(marker,"end",start,length);
            String name=text(marker,"name",100);
            require(!name.isBlank());
            var images=result.addObject().put("name",name).put("start",start).put("end",end)
                .put("type",text(marker,"type",30)).put("note",text(marker,"note",600)).putArray("images");
            require(marker.path("images").isArray());
            for(var image:marker.path("images")){
                require(++count<=200 && image.path("media_asset_revision").canConvertToInt()
                    && image.path("media_asset_revision").isIntegralNumber());
                UUID id;
                try{id=UUID.fromString(image.path("media_asset_id").asText());}
                catch(IllegalArgumentException e){throw BizException.badRequest("图片标识不正确");}
                int revision=image.path("media_asset_revision").asInt();
                require(revision==1);
                images.addObject().put("media_asset_id",id.toString()).put("media_asset_revision",revision)
                    .put("media_url","/api/v1/map-scenes/assets/"+id+"/versions/"+revision+"/file");
            }
        }
    }
    private static final String[] TEXT={"city","description","source","smoothing"};
    private static String text(JsonNode p,String key,int max){
        require(!p.has(key)||p.path(key).isTextual());
        String s=p.path(key).asText("").trim();require(s.length()<=max);return s;
    }
    private static double value(JsonNode p,String key,double min,double max){
        double v=p.path(key).asDouble();require(p.path(key).isNumber()&&v>=min&&v<=max);return v;
    }
    private static void require(boolean valid){
        if(!valid)throw BizException.badRequest("请检查路线海拔、分段间距及标注范围");
    }
}
