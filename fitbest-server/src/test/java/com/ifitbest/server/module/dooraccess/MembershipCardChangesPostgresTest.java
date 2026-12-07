package com.ifitbest.server.module.dooraccess;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;

import com.ifitbest.server.common.auth.JwtCodec;
import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@EnabledIfEnvironmentVariable(named = "FITBEST_SYNC_PG_URL", matches = ".+")
@EnabledIfEnvironmentVariable(named = "FITBEST_FEEDBACK_REDIS_URL", matches = ".+")
class MembershipCardChangesPostgresTest {
    private final UUID org = UUID.randomUUID();
    private final UUID gym = UUID.randomUUID();
    private final UUID user = UUID.randomUUID();
    @Autowired JdbcTemplate db;
    @Autowired JwtCodec jwt;
    @Autowired TestRestTemplate http;

    @DynamicPropertySource
    static void configuration(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", () -> System.getenv("FITBEST_SYNC_PG_URL"));
        registry.add("spring.datasource.username", () -> System.getenv("FITBEST_SYNC_PG_USER"));
        registry.add("spring.datasource.password", () -> System.getenv("FITBEST_SYNC_PG_PASSWORD"));
        registry.add("spring.data.redis.url", () -> System.getenv("FITBEST_FEEDBACK_REDIS_URL"));
    }

    @Test
    void permissionsIdempotencyWholeCardTransferAndRefund() {
        UUID original = UUID.randomUUID(), target = UUID.randomUUID();
        UUID product = UUID.randomUUID(), card = UUID.randomUUID(), other = UUID.randomUUID();
        var end = LocalDate.now().plusMonths(1);
        db.update("INSERT INTO orgs(id,name,code) VALUES (?,'卡务验收',?)", org, org.toString());
        db.update("INSERT INTO gyms(id,org_id,name,code) VALUES (?,?,'门店',?)",gym,org,gym.toString());
        db.update("INSERT INTO door_member_profiles(id,org_id,gym_id,name) VALUES (?,?,?,'原会员'),(?,?,?,'受让人')",
            original,org,gym,target,org,gym);
        db.update("""
            INSERT INTO membership_products(id,org_id,name,price,duration_months,gym_ids,benefits)
            VALUES(?,?,'组合卡',100,1,ARRAY[?]::uuid[],'[{"kind":"term","amount":0},{"kind":"personal","amount":5}]')
            """,product,org,gym);
        for (UUID item : new UUID[]{card,other}) {
            db.update("""
                INSERT INTO membership_cards(id,product_id,member_id,org_id,gym_id,name,gym_ids,starts_on,ends_on)
                VALUES(?,?,?,?,?,'已发卡',ARRAY[?]::uuid[],CURRENT_DATE,?)
                """, item,product,original,org,gym,gym,end);
        }
        UUID benefit = UUID.randomUUID();
        db.update("INSERT INTO membership_benefits(id,card_id,kind,balance) VALUES(?,?,'personal',4)",benefit,card);
        db.update("""
            INSERT INTO membership_entries(id,card_id,member_id,gym_id,kind,benefit_id,delta,remaining,details,operation_id)
            VALUES(?,?,?,?,'lesson',?,-1,4,'已上课',?)
            """, UUID.randomUUID(),card,original,gym,benefit,UUID.randomUUID());
        String clerk = admin(org,gym,"gym_admin"), manager = admin(org,null,"org_admin");
        String base = "/api/v1/admin/membership/gyms/" + gym, open = base + "/cards/" + card + "/changes";
        UUID device = UUID.randomUUID(), visits = UUID.randomUUID();
        db.update("INSERT INTO users(id,nickname,updated_at) VALUES (?,'王怡',now())",user);
        db.update("UPDATE door_member_profiles SET user_id=? WHERE id=?",user,original);
        db.update("INSERT INTO door_access_devices(id,gym_id,org_id,auth_team_no,serial,name) VALUES (?,?,?,'team',?,'入口')",
            device,gym,org,device.toString());
        db.update("INSERT INTO membership_benefits(id,card_id,kind,balance) VALUES(?,?,'visit',3)",visits,card);
        UUID future = booking(user,gym,device,card,original,visits,OffsetDateTime.now().plusDays(1));
        UUID stop = UUID.randomUUID();
        var stopping = Map.of("operationId",stop,"memberId",original,"kind","stop","reason","暂时停用");
        post(open,clerk,stopping,200);
        post(open,clerk,stopping,200);
        assertThat(db.queryForObject("SELECT count(*) FROM notifications WHERE user_id=? AND title='预约用卡变更'",Integer.class,user)).isOne();
        assertThat(db.queryForObject("SELECT pending_change FROM membership_cards WHERE id=?",Boolean.class,card)).isTrue();
        post(base+"/changes/"+stop+"/review",clerk,Map.of("approved",true),403);
        post(base+"/changes/"+stop+"/review",manager,Map.of("approved",true),200);
        post(base+"/changes/"+stop+"/review",manager,Map.of("approved",true),200);
        assertThat(db.queryForObject("SELECT state FROM store_reservations WHERE id=?",String.class,future)).isEqualTo("cancelled");
        assertThat(db.queryForObject("SELECT state FROM membership_reservations WHERE booking_id=?",String.class,future)).isEqualTo("released");
        assertThat(db.queryForObject("SELECT held FROM membership_benefits WHERE id=?",Integer.class,visits)).isZero();
        assertThat(db.queryForObject("SELECT state FROM membership_cards WHERE id=?",String.class,card)).isEqualTo("stopped");
        assertThat(db.queryForObject("SELECT ends_on FROM membership_cards WHERE id=?",LocalDate.class,card)).isEqualTo(end);
        UUID resume = UUID.randomUUID(), extend = UUID.randomUUID();
        post(open,clerk, Map.of("operationId",resume,"memberId",original,"kind","resume","reason","恢复使用"),200);
        post(base+"/changes/"+resume+"/review",manager,Map.of("approved",true),200);
        post(open,clerk,Map.of("operationId",extend,"memberId",original,"kind","extend","reason","延长有效期","newEndsOn",end.plusDays(15)),200);
        post(base+"/changes/"+extend+"/review",manager,Map.of("approved",true),200);
        assertThat(db.queryForObject("SELECT old_ends_on FROM membership_card_changes WHERE id=?",LocalDate.class,extend)).isEqualTo(end);
        UUID transfer = UUID.randomUUID();
        UUID openBooking = booking(user,gym,device,card,original,visits,OffsetDateTime.now().minusMinutes(5));
        post(open,clerk,Map.of("operationId",transfer,"kind","transfer","memberId",original,"reason","整卡转交","targetMemberId",UUID.randomUUID()),400);
        var transferring = Map.of("operationId",transfer,"kind","transfer","memberId",original,"reason","整卡转交","targetMemberId",target);
        db.update("UPDATE door_member_profiles SET enabled=false WHERE id=?",target);
        post(open,clerk,transferring,409);
        db.update("UPDATE door_member_profiles SET enabled=true WHERE id=?",target);
        post(open,clerk,transferring,200);
        post(base+"/changes/"+transfer+"/review",manager,Map.of("approved",true),409);
        assertThat(db.queryForObject("SELECT state FROM membership_card_changes WHERE id=?",String.class,transfer)).isEqualTo("pending");
        assertThat(db.queryForObject("SELECT held FROM membership_benefits WHERE id=?",Integer.class,visits)).isOne();
        post("/api/v1/admin/store-reservations/"+openBooking+"/cancel",manager,Map.of("reason","门店核实并取消","verifiedNoEntry",true),200);
        assertThat(db.queryForObject("SELECT state FROM store_reservations WHERE id=?",String.class,openBooking)).isEqualTo("cancel_pending");
        post(base+"/changes/"+transfer+"/review",manager,Map.of("approved",true),409);
        db.update("UPDATE door_access_grants SET state='revoked',effective_allowed=false WHERE reservation_id=?",openBooking);
        post("/api/v1/admin/store-reservations/"+openBooking+"/cancel",manager,Map.of("reason","已核实未入场且设备确认撤权","verifiedNoEntry",true),200);
        db.update("UPDATE door_member_profiles SET enabled=false WHERE id=?",target);
        post(base+"/changes/"+transfer+"/review",manager,Map.of("approved",true),409);
        db.update("UPDATE door_member_profiles SET enabled=true WHERE id=?",target);
        post(base+"/changes/"+transfer+"/review",manager,Map.of("approved",true),200);
        assertThat(db.queryForObject("SELECT member_id FROM membership_cards WHERE id=?",UUID.class,card)).isEqualTo(target);
        assertThat(db.queryForObject("SELECT member_id FROM membership_cards WHERE id=?",UUID.class,other)).isEqualTo(original);
        assertThat(db.queryForObject("SELECT member_id FROM membership_entries WHERE card_id=?",UUID.class,card)).isEqualTo(original);
        assertThat(db.queryForObject("SELECT balance FROM membership_benefits WHERE id=?",Integer.class,benefit)).isEqualTo(4);
        assertThat(db.queryForObject("SELECT ends_on FROM membership_cards WHERE id=?",LocalDate.class,card)).isEqualTo(end.plusDays(15));
        UUID refund = UUID.randomUUID();
        post(open,clerk,Map.of("operationId",refund,"memberId",original,"kind","refund","reason","退卡"),409);
        post(open,clerk,Map.of("operationId",refund,"memberId",target,"kind","refund","reason","退卡"),200);
        String req = base+"/changes/"+refund;
        post(req+"/refund",clerk,Map.of("actualAmount",50,"receipt","A001"),409);
        post(req+"/review",manager,Map.of("approved",true,"approvedAmount",50),200);
        post(req+"/refund",clerk,Map.of("actualAmount",51,"receipt","A001"),400);
        post(req+"/refund",clerk,Map.of("actualAmount",50,"receipt","A001"),200);
        post(req+"/refund",clerk,Map.of("actualAmount",50,"receipt","A001"),200);
        post(req+"/refund",clerk,Map.of("actualAmount",40,"receipt","other"),409);
        assertThat(db.queryForObject("SELECT actual_amount FROM membership_card_changes WHERE id=?",Integer.class,refund)).isEqualTo(50);
        assertThat(db.queryForObject("SELECT state FROM membership_cards WHERE id=?",String.class,card)).isEqualTo("refunded");
    }

    @AfterEach
    void removeTestData() {
        db.update("DELETE FROM door_access_grants WHERE gym_id=?", gym);
        db.update("DELETE FROM store_reservations WHERE gym_id=?", gym);
        db.update("DELETE FROM audit_logs WHERE org_id=?", org);
        db.update("DELETE FROM notifications WHERE user_id=?", user);
        db.update("DELETE FROM membership_card_changes WHERE card_id IN (SELECT id FROM membership_cards WHERE gym_id=?)", gym);
        db.update("DELETE FROM membership_expiry_reminders WHERE card_id IN (SELECT id FROM membership_cards WHERE gym_id=?)", gym);
        db.update("DELETE FROM membership_entries WHERE gym_id=?", gym);
        db.update("DELETE FROM membership_benefits WHERE card_id IN (SELECT id FROM membership_cards WHERE gym_id=?)", gym);
        db.update("DELETE FROM membership_cards WHERE gym_id=?", gym);
        db.update("DELETE FROM membership_products WHERE org_id=?", org);
        db.update("DELETE FROM door_member_profiles WHERE org_id=?", org);
        db.update("DELETE FROM door_access_devices WHERE gym_id=?", gym);
        db.update("DELETE FROM admin_users WHERE org_id=?", org);
        db.update("DELETE FROM users WHERE id=?", user);
        db.update("DELETE FROM gyms WHERE id=?", gym);
        db.update("DELETE FROM orgs WHERE id=?", org);
    }

    private UUID booking(UUID user, UUID gym, UUID device, UUID card, UUID member, UUID benefit, OffsetDateTime start) {
        UUID id = UUID.randomUUID();
        db.update("""
            INSERT INTO store_reservations(id,user_id,gym_id,device_id,starts_at,ends_at,opens_at,timezone,cutoff_minutes)
            VALUES(?,?,?,?,?,?,?,'UTC',0)
            """, id,user,gym,device,start,start.plusHours(1),start);
        db.update("""
            INSERT INTO door_access_grants(id,user_id,gym_id,device_id,reservation_id,allowed,expires_at)
            VALUES(?,?,?,?,?,true,?)
            """,id,user,gym,device,id,start.plusHours(1));
        db.update("INSERT INTO membership_reservations(booking_id,card_id,member_id,benefit_id,amount) VALUES (?,?,?,?,1)",
            id,card,member,benefit);
        db.update("UPDATE membership_benefits SET held=held+1 WHERE id=?",benefit);
        return id;
    }

    private void post(String path, String token, Object body, int expected) {
        var headers = new HttpHeaders();
        headers.setBearerAuth(token);
        var response = http.exchange(path,HttpMethod.POST,new HttpEntity<>(body,headers),String.class);
        assertThat(response.getStatusCode().value()).as("%s %s",path,response.getBody()).isEqualTo(expected);
    }

    private String admin(UUID org, UUID gym, String role) {
        UUID id = UUID.randomUUID();
        String phone = "13"+ThreadLocalRandom.current().nextInt(100000000,999999999);
        db.update("INSERT INTO admin_users(id,org_id,gym_id,name,phone,password_hash,role) VALUES(?,?,?,'卡务测试',?,'test',?::\"AdminRole\")",
            id,org,gym,phone,role);
        return jwt.signAdmin(new AdminPayload(id.toString(),role,org.toString(),gym==null?null:gym.toString(),0));
    }
}
