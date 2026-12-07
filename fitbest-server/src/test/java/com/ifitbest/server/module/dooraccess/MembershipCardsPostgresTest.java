package com.ifitbest.server.module.dooraccess;

import static org.assertj.core.api.Assertions.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;

import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import com.ifitbest.server.common.auth.JwtCodec;
import com.fasterxml.jackson.databind.JsonNode;
import com.ifitbest.server.common.error.BizException;
import org.junit.jupiter.api.BeforeEach;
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

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
@EnabledIfEnvironmentVariable(named="FITBEST_SYNC_PG_URL",matches=".+")
@EnabledIfEnvironmentVariable(named="FITBEST_FEEDBACK_REDIS_URL",matches=".+")
class MembershipCardsPostgresTest {
    @DynamicPropertySource
    static void configuration(DynamicPropertyRegistry p) {
        p.add("spring.datasource.url",() -> System.getenv("FITBEST_SYNC_PG_URL"));
        p.add("spring.datasource.username",() -> System.getenv("FITBEST_SYNC_PG_USER"));
        p.add("spring.datasource.password",() -> System.getenv("FITBEST_SYNC_PG_PASSWORD"));
        p.add("spring.data.redis.url",() -> System.getenv("FITBEST_FEEDBACK_REDIS_URL"));
        p.add("FITBEST_MEMBERSHIP_REMINDER_MS",() -> "3600000");
    }

    @Autowired JdbcTemplate db;
    @Autowired MembershipCards cards;
    @Autowired MembershipExpiry expiry;
    @Autowired TestRestTemplate http;
    @Autowired JwtCodec jwt;

    final UUID org=UUID.randomUUID(), gym=UUID.randomUUID(), user=UUID.randomUUID(), member=UUID.randomUUID();
    final AdminPayload admin=new AdminPayload(UUID.randomUUID().toString(),"org_admin",org.toString(),null);
    final AdminPayload staff=new AdminPayload(UUID.randomUUID().toString(),"gym_admin",org.toString(),gym.toString());
    final ZoneId zone=ZoneId.of("America/Los_Angeles");
    final LocalDate today=LocalDate.now(zone);

    @BeforeEach void setup() {
        db.update("INSERT INTO orgs(id,name,code) VALUES (?,'卡务组织',?)",org,org.toString());
        db.update("INSERT INTO gyms(id,org_id,name,code,timezone) VALUES (?,?,'西部门店',?,'America/Los_Angeles')",gym,org,gym.toString());
        db.update("INSERT INTO users(id,nickname,updated_at) VALUES (?,'本人',now())",user);
        db.update("INSERT INTO door_member_profiles(id,org_id,gym_id,name,user_id) VALUES (?,?,?,'卡务会员',?)",member,org,gym,user);
    }

    UUID product() {
        var product = new MembershipCards.Product("月卡和课程储值组合",BigDecimal.TEN,1,List.of(gym),List.of(
            new MembershipCards.Benefit("term",BigDecimal.ZERO),new MembershipCards.Benefit("stored",BigDecimal.TEN),
            new MembershipCards.Benefit("personal",BigDecimal.valueOf(3))));
        assertThatThrownBy(() -> cards.saveProduct(staff,gym,null,product)).isInstanceOf(BizException.class);
        return cards.saveProduct(admin,gym,null,product).get("id");
    }

    @Test void scopedIssuingRechargeLessonsAndHistoricalOwnership() {
        UUID product=product();
        var issue=new MembershipCards.Issue(UUID.randomUUID(),product,member,today.minusDays(1),null);
        var first=CompletableFuture.supplyAsync(() -> cards.issue(staff,gym,issue).get("id"));
        var second=CompletableFuture.supplyAsync(() -> cards.issue(staff,gym,issue).get("id"));
        UUID card=first.join();
        assertThat(second.join()).isEqualTo(card);
        assertThat(cards.mine(user,0)).hasSize(1);
        assertThat(cards.mine(user,0).get(0).get("ends_on").asText()).isEqualTo(issue.startsOn().plusMonths(1).minusDays(1).toString());
        assertThat(cards.mine(user,0).get(0).get("benefits").isArray()).isTrue();
        assertThat(cards.products(staff,gym).get(0).get("benefits").size()).isEqualTo(3);
        assertThat(cards.cards(staff,gym,member,0)).hasSize(1);
        assertThat(cards.price(staff,gym).price()).isNull();
        cards.setPrice(staff,gym,new MembershipCards.Price(new BigDecimal("12.99")));
        assertThat(cards.price(staff,gym).price()).isEqualByComparingTo("12.99");
        assertThatThrownBy(() -> cards.cards(staff,UUID.randomUUID(),member,0)).isInstanceOf(BizException.class);

        var recharge=new MembershipCards.Recharge(UUID.randomUUID(),member,new BigDecimal("1.57"));
        var a=CompletableFuture.supplyAsync(() -> cards.recharge(staff,gym,card,recharge));
        var b=CompletableFuture.supplyAsync(() -> cards.recharge(staff,gym,card,recharge));
        assertThat(a.join()).isEqualTo(b.join());
        assertThatThrownBy(() -> cards.recharge(staff,gym,card,new MembershipCards.Recharge(recharge.operationId(),member,BigDecimal.TEN)))
            .isInstanceOf(BizException.class);
        var lesson=new MembershipCards.Lesson(UUID.randomUUID(),member,"personal","私教授课",OffsetDateTime.now().minusMinutes(10),2);
        assertThat(cards.lesson(staff,gym,card,lesson)).isEqualTo(cards.lesson(staff,gym,card,lesson));
        assertThatThrownBy(() -> cards.lesson(staff,gym,card,new MembershipCards.Lesson(UUID.randomUUID(),member,"personal",
            lesson.course(),lesson.attendedAt(),2))).isInstanceOf(BizException.class);
        assertThat(db.queryForObject("SELECT balance FROM membership_benefits WHERE card_id=? AND kind='stored'",BigDecimal.class,card))
            .isEqualByComparingTo("11.57");
        assertThat(db.queryForObject("SELECT count(*) FROM notifications WHERE user_id=? AND title='课程课时核销'",Integer.class,user))
            .isEqualTo(1);
        assertThat(cards.entries(staff,gym,member,card,0)).hasSize(5);

        UUID next=UUID.randomUUID(), nextUser=UUID.randomUUID();
        db.update("INSERT INTO users(id,nickname,updated_at) VALUES (?,'受让人',now())",nextUser);
        db.update("INSERT INTO door_member_profiles(id,org_id,gym_id,name,user_id) VALUES (?,?,?,'受让人',?)",next,org,gym,nextUser);
        db.update("UPDATE membership_cards SET member_id=? WHERE id=?",next,card);
        assertThat(cards.mine(user,0)).isEmpty();
        assertThat(cards.mine(nextUser,0)).hasSize(1);
        assertThat(cards.myEntries(nextUser,card,0)).isEmpty();
        assertThat(cards.myEntries(user,card,0)).hasSize(5);
        assertThatThrownBy(() -> cards.recharge(staff,gym,card,new MembershipCards.Recharge(UUID.randomUUID(),member,BigDecimal.TEN)))
            .isInstanceOf(BizException.class);
    }

    @Test void disabledMembershipBlocksCardWritesAndCanBeReenabled() {
        UUID actor = UUID.fromString(admin.aid());
        String phone = "139" + "%08d".formatted(Math.floorMod(actor.hashCode(),100_000_000));
        db.update("INSERT INTO admin_users(id,org_id,name,phone,password_hash,role) VALUES (?,?,'卡务主管',?,'test','org_admin')",
            actor, org, phone);
        var headers = new HttpHeaders();
        headers.setBearerAuth(jwt.signAdmin(admin));
        String memberPath = "/api/v1/admin/door-access/gyms/" + gym + "/members";
        String office = "/api/v1/admin/membership/gyms/" + gym;
        UUID product = product();
        var issued = new MembershipCards.Issue(UUID.randomUUID(), product, member, today, null);
        UUID card = cards.issue(staff, gym, issued).get("id");
        var recharge = new MembershipCards.Recharge(UUID.randomUUID(), member, BigDecimal.ONE);
        var lesson = new MembershipCards.Lesson(UUID.randomUUID(), member, "personal", "私教课", OffsetDateTime.now().minusMinutes(1), 1);

        var disable = new HttpEntity<>(Map.of("enabled", false), headers);
        for (int attempt = 0; attempt < 2; attempt++) {
            var switched = http.exchange(memberPath + "/" + member + "/status", HttpMethod.PUT, disable, JsonNode.class);
            assertThat(switched.getStatusCode().value()).isEqualTo(200);
            assertThat(switched.getBody().path("enabled").asBoolean(true)).isFalse();
        }
        assertThat(db.queryForObject("SELECT count(*) FROM audit_logs WHERE action='door.member.status' AND target_id=?",
            Integer.class, member.toString())).isOne();
        assertThat(cards.cards(staff,gym,member,0).get(0).path("member_enabled").asBoolean(true)).isFalse();
        assertThat(cards.mine(user,0)).hasSize(1);
        assertThat(cards.issue(staff,gym,issued)).containsEntry("id",card);
        assertThatThrownBy(() -> cards.issue(staff,gym,new MembershipCards.Issue(UUID.randomUUID(),product,member,today,null)))
            .hasMessage(DoorMemberProfiles.DISABLED_MESSAGE);
        assertThatThrownBy(() -> cards.recharge(staff,gym,card,recharge)).hasMessage(DoorMemberProfiles.DISABLED_MESSAGE);
        assertThatThrownBy(() -> cards.lesson(staff,gym,card,lesson)).hasMessage(DoorMemberProfiles.DISABLED_MESSAGE);
        var change = http.exchange(office+"/cards/"+card+"/changes",HttpMethod.POST,new HttpEntity<>(Map.of(
            "operationId",UUID.randomUUID(),"kind","stop","memberId",member,"reason","测试停卡"),headers),JsonNode.class);
        assertThat(change.getStatusCode().value()).isEqualTo(409);
        assertThat(http.exchange(office+"/member-options?enabledOnly=true",HttpMethod.GET,new HttpEntity<>(headers),JsonNode.class)
            .getBody()).isEmpty();
        assertThat(http.exchange(office+"/member-options",HttpMethod.GET,new HttpEntity<>(headers),JsonNode.class)
            .getBody()).hasSize(1);

        var enabled = http.exchange(memberPath + "/" + member + "/status",HttpMethod.PUT,
            new HttpEntity<>(Map.of("enabled",true),headers),JsonNode.class);
        assertThat(enabled.getBody().path("enabled").asBoolean()).isTrue();
        assertThat(cards.recharge(staff,gym,card,recharge)).containsKey("id");
        assertThat(cards.lesson(staff,gym,card,lesson)).containsKey("id");
    }

    @Test void reminderUsesIssuerDateCurrentOwnerAndNewExpiry() {
        var start=today.plusDays(3);
        var end=start.plusDays(30);
        UUID card=cards.issue(staff,gym,new MembershipCards.Issue(UUID.randomUUID(),product(),member,today,end)).get("id");
        // At UTC midnight Los Angeles still has one day before the 30-day node.
        var midnight = start.atStartOfDay(zone).toOffsetDateTime();
        expiry.runAt(midnight.minusMinutes(1));
        assertThat(reminders(card)).isZero();
        expiry.runAt(midnight);
        expiry.runAt(midnight.plusHours(2));
        assertThat(reminders(card)).isOne();
        assertThat(inbox(user)).isOne();
        db.update("UPDATE membership_cards SET ends_on=? WHERE id=?",end.plusDays(5),card);
        expiry.runAt(midnight.plusDays(15));
        assertThat(reminders(card)).isOne();
        UUID next=UUID.randomUUID(), nextUser=UUID.randomUUID();
        db.update("INSERT INTO users(id,nickname,updated_at) VALUES (?,'提醒收件人',now())",nextUser);
        db.update("INSERT INTO door_member_profiles(id,org_id,gym_id,name,user_id) VALUES (?,?,?,'受让人',?)",next,org,gym,nextUser);
        db.update("UPDATE membership_cards SET member_id=? WHERE id=?",next,card);
        expiry.runAt(midnight.plusDays(20));
        expiry.runAt(midnight.plusDays(28));
        assertThat(inbox(nextUser)).isEqualTo(2);
        assertThat(inbox(user)).isOne();
        db.update("UPDATE membership_cards SET state='refunded',ends_on=? WHERE id=?",end.plusDays(10),card);
        expiry.runAt(midnight.plusDays(33));
        assertThat(reminders(card)).isEqualTo(3);
        assertThat(inbox(nextUser)).isEqualTo(2);
    }

    @Test void unlinkedContactListTracksActualHolderAndIssuingGym() {
        db.update("UPDATE door_member_profiles SET user_id=NULL,contact_phone='13900000000' WHERE id=?",member);
        UUID card=cards.issue(staff,gym,new MembershipCards.Issue(UUID.randomUUID(),product(),member,today,today.plusDays(7))).get("id");
        expiry.runAt(today.atTime(12,0).atZone(zone).toOffsetDateTime());
        assertThat(expiry.contacts(staff,gym,0)).singleElement().satisfies(contact -> {
            assertThat(contact.get("id")).isEqualTo(card);
            assertThat(contact.get("node_days")).isEqualTo(7);
            assertThat(contact.get("contact_phone")).isEqualTo("13900000000");
        });
        assertThat(inbox(user)).isZero();
        db.update("UPDATE door_member_profiles SET user_id=? WHERE id=?",user,member);
        assertThat(expiry.contacts(staff,gym,0)).isEmpty();
        assertThat(cards.mine(user,0)).hasSize(1);
    }

    int inbox(UUID recipient) {
        return db.queryForObject("SELECT count(*) FROM notifications WHERE user_id=? AND type='membership'",Integer.class,recipient);
    }

    int reminders(UUID card) {
        return db.queryForObject("SELECT count(*) FROM membership_expiry_reminders WHERE card_id=?",Integer.class,card);
    }

    @Test void issuedCardAndRefundVisibleThroughAuthenticatedRoutes() {
        UUID actor = UUID.fromString(admin.aid());
        String phone = "139" + "%08d".formatted(Math.floorMod(actor.hashCode(),100_000_000));
        db.update("INSERT INTO admin_users(id,org_id,name,phone,password_hash,role) VALUES (?,?,'卡务主管',?,'test','org_admin')",
            actor,org,phone);
        var headers = new HttpHeaders();
        headers.setBearerAuth(jwt.signAdmin(admin));
        String office = "/api/v1/admin/membership/gyms/" + gym;
        var product = http.exchange(office+"/products",HttpMethod.POST,new HttpEntity<>(Map.of(
            "name","体验次卡","price",20,"gymIds",List.of(gym),"benefits",List.of(Map.of("kind","visit","amount",2))),headers),JsonNode.class);
        assertThat(product.getStatusCode().value()).isEqualTo(200);
        var issue = http.exchange(office+"/cards",HttpMethod.POST,new HttpEntity<>(Map.of(
            "operationId",UUID.randomUUID(),"productId",product.getBody().get("id").asText(),"memberId",member,
            "startsOn",today.toString(),"endsOn",today.plusMonths(1).toString()),headers),JsonNode.class);
        assertThat(issue.getStatusCode().value()).isEqualTo(200);
        UUID card = UUID.fromString(issue.getBody().get("id").asText());
        var own = new HttpHeaders();
        own.setBearerAuth(jwt.signAccess(user.toString()));
        var cardRows = http.exchange("/api/v1/me/membership/cards",HttpMethod.GET,new HttpEntity<>(own),JsonNode.class);
        assertThat(cardRows.getBody().get(0).get("benefits").get(0).get("balance").intValue()).isEqualTo(2);
        assertThat(http.exchange("/api/v1/me/membership/entries",HttpMethod.GET,new HttpEntity<>(own),JsonNode.class)
            .getBody().get(0).get("kind").asText()).isEqualTo("issue_visit");
        db.update("""
            INSERT INTO membership_card_changes(id,card_id,member_id,kind,reason,state,requested_by,approved_amount,actual_amount,refund_receipt)
            VALUES(?,?,?,'refund','测试退卡','approved',?,20,18,'退款单 123')
            """,UUID.randomUUID(),card,member,actor);
        var history = http.exchange("/api/v1/me/membership/changes",HttpMethod.GET,new HttpEntity<>(own),JsonNode.class);
        assertThat(history.getStatusCode().value()).as("%s",history.getBody()).isEqualTo(200);
        assertThat(history.getBody().path(0).path("actual_amount").intValue()).as("%s",history.getBody()).isEqualTo(18);
        assertThat(http.getForEntity("/api/v1/me/membership/cards",String.class).getStatusCode().value()).isEqualTo(401);
        assertThat(http.exchange(office+"/products",HttpMethod.GET,new HttpEntity<>(own),String.class)
            .getStatusCode().is4xxClientError()).isTrue();
    }
}
