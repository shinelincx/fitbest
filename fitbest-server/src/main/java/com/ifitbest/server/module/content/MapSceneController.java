package com.ifitbest.server.module.content;

import java.net.URI;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.ifitbest.server.common.auth.AuthedAdmin;
import com.ifitbest.server.common.auth.CurrentAdmin;
import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import com.ifitbest.server.infra.persistence.AdminUser;
import com.ifitbest.server.module.admin.SystemAdminService;
import java.time.LocalDate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.http.MediaType;
import com.ifitbest.server.common.error.BizException;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
public class MapSceneController {
    static final String ADMIN="/api/v1/admin/system/map-scenes";
    static final String PUBLIC="/api/v1/map-scenes";
    private final JdbcTemplate db;
    private final MapScenes maps;
    private final SystemAdminService accounts;

    public MapSceneController(JdbcTemplate db,MapScenes maps,SystemAdminService accounts) {
        this.db=db;
        this.maps=maps;
        this.accounts=accounts;
    }

    private AdminUser admin(AdminPayload payload){
        var actor=accounts.current(payload);
        SystemAdminService.requirePlatform(actor);
        return actor;
    }

    @AuthedAdmin
    @GetMapping(ADMIN+"/content/maps")
    public Object list(@CurrentAdmin AdminPayload actor,@RequestParam(defaultValue="1") int page,
                       @RequestParam(defaultValue="20") int size,@RequestParam(defaultValue="") String q,
                       @RequestParam(defaultValue="") String status){
        admin(actor);
        return maps.list(true,page,size,q,status,"","");
    }

    @GetMapping(PUBLIC)
    public Object browse(@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int size,
                         @RequestParam(defaultValue="") String q,@RequestParam(defaultValue="") String sport,
                         @RequestParam(defaultValue="") String difficulty){
        return maps.list(false,page,size,q,"",sport,difficulty);
    }

    @GetMapping(PUBLIC+"/{id}")
    public Object scene(@PathVariable UUID id){return maps.detail(id,false);}

    @AuthedAdmin
    @GetMapping(ADMIN+"/content/maps/{id}")
    public Object detail(@CurrentAdmin AdminPayload actor,@PathVariable UUID id){
        admin(actor);
        return maps.detail(id,true);
    }

    @AuthedAdmin
    @GetMapping(ADMIN+"/dictionaries")
    public Object dictionaries(@CurrentAdmin AdminPayload actor){
        admin(actor);
        return maps.dictionaries();
    }

    @AuthedAdmin
    @GetMapping(ADMIN+"/content/maps/options")
    public Object options(@CurrentAdmin AdminPayload actor,@RequestParam(defaultValue="") String keyword,
                          @RequestParam(defaultValue="") String selected){
        admin(actor);
        return maps.options(keyword,selected);
    }

    @AuthedAdmin
    @PostMapping(ADMIN+"/content")
    public Object save(@CurrentAdmin AdminPayload actor,@RequestBody MapScenes.Save input){
        return maps.save(admin(actor),input);
    }

    @AuthedAdmin
    @PostMapping(ADMIN+"/content/{id}/state")
    public Object change(@CurrentAdmin AdminPayload actor,@PathVariable UUID id,@RequestBody MapScenes.Change input){
        return maps.change(admin(actor),id,input);
    }

    @AuthedAdmin
    @GetMapping(ADMIN+"/content/assets")
    public Object library(@CurrentAdmin AdminPayload actor){
        admin(actor);
        return Map.of("items",db.queryForList("""
            SELECT id,revision,name,media_type,archived,expires<current_date AS expired
            FROM map_asset WHERE NOT archived AND expires>=current_date ORDER BY name,id
            """));
    }

    record Upload(UUID id,String name,LocalDate expires_on) {}

    @AuthedAdmin
    @PostMapping(ADMIN+"/content/assets")
    public Object upload(@CurrentAdmin AdminPayload actor,@RequestPart Upload metadata,
                         @RequestPart MultipartFile file)throws java.io.IOException{
        admin(actor);
        if(metadata.id()==null || metadata.name()==null || metadata.name().isBlank() || metadata.name().length()>120
            || metadata.expires_on()==null || metadata.expires_on().isBefore(LocalDate.now()) || file.getSize()>5242880)
            throw BizException.badRequest("请检查素材名称、有效期和图片大小");
        byte[] b=file.getBytes();
        String mime;
        if(b.length>3 && b[0]==-1 && b[1]==-40 && b[2]==-1)mime="image/jpeg";
        else if(b.length>8 && java.nio.ByteBuffer.wrap(b).getLong()==0x89504e470d0a1a0aL)mime="image/png";
        else throw BizException.badRequest("仅支持 JPG 和 PNG");
        if(db.update("""
            INSERT INTO map_asset(id,revision,name,media_type,expires,bytes,sha256)
            VALUES (?,1,?,?,?,?,encode(sha256(?),'hex')) ON CONFLICT DO NOTHING
            """,metadata.id(),metadata.name(),mime,metadata.expires_on(),b,b)!=1)
            throw BizException.conflict("图片已上传");
        return Map.of("id",metadata.id(),"revision",1);
    }

    @GetMapping(PUBLIC+"/assets/{id}/versions/1/file")
    public ResponseEntity<byte[]> photo(@PathVariable UUID id){return photo(id,false);}

    @AuthedAdmin
    @GetMapping(ADMIN+"/assets/{id}/versions/1/file")
    public ResponseEntity<byte[]> image(@CurrentAdmin AdminPayload actor,@PathVariable UUID id){
        admin(actor);
        return photo(id,true);
    }

    private ResponseEntity<byte[]> photo(UUID id,boolean admin){
        return db.query("""
            SELECT media_type,bytes FROM map_asset a WHERE a.id=? AND expires>=current_date AND
            (? OR EXISTS(SELECT FROM map_scene_image i JOIN available_map m USING(id,revision) WHERE i.asset=a.id))
            """,(r,n)->ResponseEntity.ok().cacheControl(CacheControl.noStore()).contentType(MediaType.parseMediaType(r.getString(1)))
            .body(r.getBytes(2)),id,admin).stream().findFirst().orElseThrow(()->BizException.notFound("图片不可用"));
    }

    @GetMapping(value=PUBLIC+"/boston.csv",produces="text/csv;charset=UTF-8")
    public String example(){
        var rows=db.queryForList("""
            SELECT concat_ws(',',p->>'longitude',p->>'latitude',p->>'elevation',p->>'meters')
            FROM available_map CROSS JOIN LATERAL jsonb_array_elements(payload->'points') WITH ORDINALITY t(p,n)
            WHERE id=? ORDER BY n
            """,String.class,UUID.fromString("80ebdc04-f849-4757-b8b7-bf94cea757e1"));
        if(rows.isEmpty())throw BizException.notFound("示例已下线");
        return "longitude,latitude,elevation,meters\n"+String.join("\n",rows);
    }
}
