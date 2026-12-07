package com.ifitbest.server.module.locker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.ifitbest.server.common.auth.JwtCodec;
import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import com.ifitbest.server.common.error.BizException;
import org.junit.jupiter.api.AfterEach;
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
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_CLASS)
@EnabledIfEnvironmentVariable(named = "FITBEST_SYNC_PG_URL", matches = ".+")
@EnabledIfEnvironmentVariable(named = "FITBEST_FEEDBACK_REDIS_URL", matches = ".+")
class LockerPostgresTest {
    @Autowired JdbcTemplate db;
    @Autowired StoreLockers lockers;
    @Autowired LockerObservations observations;
    @Autowired TransactionTemplate transactions;
    @Autowired LockerDevicePhoto photos;
    @Autowired ObjectMapper json;
    @Autowired JwtCodec jwt;
    @Autowired TestRestTemplate http;
    @MockitoBean LockerGateway gateway;
    UUID org, gym, entrance, user, other, booking, cabinet, box, second, actor;
    String device;
    AdminPayload admin;

    @DynamicPropertySource
    static void configure(DynamicPropertyRegistry properties) {
        properties.add("spring.datasource.url", () -> System.getenv("FITBEST_SYNC_PG_URL"));
        properties.add("spring.datasource.username", () -> System.getenv("FITBEST_SYNC_PG_USER"));
        properties.add("spring.datasource.password", () -> System.getenv("FITBEST_SYNC_PG_PASSWORD"));
        properties.add("spring.data.redis.url", () -> System.getenv("FITBEST_FEEDBACK_REDIS_URL"));
        properties.add("FITBEST_LOCKER_POLL_MS", () -> "3600000");
        properties.add("server.address", () -> "127.0.0.1");
    }

    @BeforeEach
    void fixtures() {
        org=UUID.randomUUID(); gym=UUID.randomUUID(); entrance=UUID.randomUUID(); actor=UUID.randomUUID();
        user=UUID.randomUUID(); other=UUID.randomUUID(); device="T-"+gym;
        db.update("INSERT INTO orgs(id,name,code) VALUES (?,'locker org',?)",org,org.toString());
        db.update("INSERT INTO gyms(id,org_id,name,code) VALUES (?,?,'locker gym',?)",gym,org,gym.toString());
        db.update("""
            INSERT INTO door_access_teams(org_id,auth_team_no,department_no,enabled) VALUES (?,?,'DEP',true)
            """,org,device);
        db.update("""
            INSERT INTO door_access_devices(id,org_id,gym_id,auth_team_no,serial,name,enabled,managed)
            VALUES(?,?,?,?,?,'entrance',true,true)
            """,entrance,org,gym,device,device);
        db.update("""
            INSERT INTO admin_users(id,org_id,gym_id,name,phone,password_hash,role)
            VALUES(?,?,?,'staff',?,'test','super')
            """,actor,org,gym,"9"+Integer.toUnsignedString(actor.hashCode()));
        admin=new AdminPayload(actor.toString(),"super",org.toString(),gym.toString());
        for (UUID owner : List.of(user,other)) {
            db.update("INSERT INTO users(id,nickname,updated_at) VALUES (?,'member',now())",owner);
        }
        booking=booking(user);
        booking(other);
        when(gateway.configured()).thenReturn(true);
        cabinet=lockers.register(admin,gym,new StoreLockers.CabinetInput("Cabinet A",device,"F","10086",List.of(1,2)));
        lockers.mode(admin,gym,cabinet,new StoreLockers.CabinetMode(true,true));
        var boxes=db.queryForList("SELECT id FROM locker_compartments WHERE cabinet_id=? ORDER BY lock_no",UUID.class,cabinet);
        box=boxes.get(0); second=boxes.get(1);
        observed(true,false);
    }

    @AfterEach
    void clearFixtures() {
        db.update("DELETE FROM locker_operations WHERE use_id IN (SELECT id FROM locker_uses WHERE gym_id=?)", gym);
        db.update("DELETE FROM locker_uses WHERE gym_id=?", gym);
        db.update("DELETE FROM locker_device_records WHERE cabinet_id IN (SELECT id FROM locker_cabinets WHERE gym_id=?)", gym);
        db.update("DELETE FROM locker_device_operations WHERE cabinet_id IN (SELECT id FROM locker_cabinets WHERE gym_id=?)", gym);
        db.update("DELETE FROM locker_compartments WHERE cabinet_id IN (SELECT id FROM locker_cabinets WHERE gym_id=?)", gym);
        db.update("DELETE FROM locker_cabinets WHERE gym_id=?", gym);
        db.update("DELETE FROM store_reservations WHERE gym_id=?", gym);
        db.update("DELETE FROM store_reservation_rules WHERE gym_id=?", gym);
        db.update("DELETE FROM door_access_devices WHERE id=?", entrance);
        db.update("DELETE FROM door_access_teams WHERE org_id=?", org);
        db.update("DELETE FROM admin_users WHERE id=?", actor);
        db.update("DELETE FROM users WHERE id IN (?,?)", user, other);
        db.update("DELETE FROM gyms WHERE id=?", gym);
        db.update("DELETE FROM orgs WHERE id=?", org);
    }

    private UUID booking(UUID owner) {
        UUID id=UUID.randomUUID();
        db.update("""
            INSERT INTO store_reservations(id,user_id,gym_id,device_id,starts_at,ends_at,opens_at,timezone,cutoff_minutes)
            VALUES (?,?,?,?,now()+interval '5 minutes',now()+interval '65 minutes',now()-interval '5 minutes','UTC',0)
            """,id,owner,gym,entrance);
        return id;
    }

    @Test
    void vendorBoxAndRecordSyncSurvivesMissingLockRouteAndKeepsExistingBoxIdentity() {
        lockers.mode(admin,gym,cabinet,new StoreLockers.CabinetMode(true,false));
        when(gateway.vendorProtocol()).thenReturn(true);
        var list=json.createObjectNode().put("code",0);
        var payload=list.putArray("data");
        for (int lock : List.of(1,3)) {
            payload.addObject().put("boxId","V" + lock).put("lockId",lock).put("boxName","箱格" + lock)
                .put("state","0").putNull("useUserId");
        }
        when(gateway.request(eq(device),any(UUID.class),eq("GET"),eq("/box/list"),anyMap(),any(Instant.class)))
            .thenReturn(list);
        when(gateway.request(eq(device),any(UUID.class),eq("GET"),eq("/lock/state"),anyMap(),any(Instant.class)))
            .thenReturn(json.createObjectNode().put("code",500).put("msg","The resource [/lock/state] is not found."));
        when(gateway.request(eq(device),any(UUID.class),eq("GET"),eq("/cabinet/get/state"),anyMap(),any(Instant.class)))
            .thenReturn(json.createObjectNode().put("code",0).put("data","开启"));
        var history=json.createObjectNode().put("code",0);
        history.putArray("data").addObject().put("recordId","event-1").put("boxId","V1").put("handleType","存入");
        when(gateway.request(eq(device),any(UUID.class),eq("GET"),eq("/record/list"),anyMap(),any(Instant.class)))
            .thenReturn(history);

        var sync=lockers.sync(admin,gym,cabinet);
        assertThat(sync).isEqualTo(new LockerObservations.SyncResult(true,true,false,true,true));
        lockers.syncDeviceRecords(admin,gym,cabinet,LocalDate.of(2026,12,1),LocalDate.of(2026,12,2),0);
        assertThat(db.queryForList("SELECT id FROM locker_compartments WHERE cabinet_id=? AND lock_no=1",UUID.class,cabinet))
            .containsExactly(box);
        assertThat(db.queryForObject("SELECT dedicated FROM locker_compartments WHERE cabinet_id=? AND lock_no=3",
            Boolean.class,cabinet)).isFalse();
        assertThat(db.queryForObject("SELECT present FROM locker_compartments WHERE id=?",Boolean.class,second)).isFalse();
        assertThat((List<?>) lockers.adminView(admin,gym,0,0).get("deviceRecords")).hasSize(1);
        assertThat(db.queryForObject("SELECT lock_state_error FROM locker_cabinets WHERE id=?",String.class,cabinet))
            .isEqualTo("当前固件未提供该接口");
        assertThatThrownBy(() -> lockers.mode(admin,gym,cabinet,new StoreLockers.CabinetMode(true,true)))
            .isInstanceOf(BizException.class);
    }

    @Test
    void cabinetWithoutLockTelemetryAllowsOnlyApprovedSingleBoxMaintenance() {
        lockers.mode(admin,gym,cabinet,new StoreLockers.CabinetMode(true,false));
        clearInvocations(gateway);
        when(gateway.vendorProtocol()).thenReturn(true);
        when(gateway.deviceWritesEnabled()).thenReturn(true);
        when(gateway.skipsLockTelemetry(device)).thenReturn(true);
        var inventory=json.createObjectNode().put("code",0);
        inventory.putArray("data").addObject().put("lockId",1).put("boxId","V1").put("state","F").putNull("useUserId");
        when(gateway.request(eq(device),any(UUID.class),eq("GET"),eq("/box/list"),anyMap(),any(Instant.class))).thenReturn(inventory);
        when(gateway.request(eq(device),any(UUID.class),eq("GET"),eq("/cabinet/get/state"),anyMap(),any(Instant.class)))
            .thenReturn(json.createObjectNode().put("code",0).put("data","开启"));
        assertThat(observations.refresh(cabinet,device)).isTrue();
        verify(gateway,never()).request(eq(device),any(UUID.class),eq("GET"),eq("/lock/state"),anyMap(),any(Instant.class));
        assertThat(db.queryForObject("SELECT lock_observed_at IS NULL AND unlocked IS NULL AND door_closed IS NULL "
            + "FROM locker_compartments WHERE id=?",Boolean.class,box)).isTrue();

        var commands=new LockerDeviceControls(db,transactions,gateway,photos,json,
            device+":OPEN,"+device+":LOCK,"+device+":UNLOCK,"+device+":CLEAR",false);
        assertThat(commands.actions(device)).extracting(LockerDeviceControls.ActionInfo::id)
            .containsExactly("OPEN","LOCK","UNLOCK");
        assertThatThrownBy(() -> commands.execute(actor,gym,cabinet,
            new LockerDeviceControls.Input(UUID.randomUUID(),"CLEAR",List.of(1),null,"不在此柜机的验收范围"),null))
            .isInstanceOf(BizException.class);
        assertThatThrownBy(() -> commands.execute(actor,gym,cabinet,
            new LockerDeviceControls.Input(UUID.randomUUID(),"OPEN",List.of(1,2),null,"多格测试"),null))
            .isInstanceOf(BizException.class);
        assertThatThrownBy(() -> lockers.mode(admin,gym,cabinet,new StoreLockers.CabinetMode(true,true)))
            .isInstanceOf(BizException.class).hasMessageContaining("开箱操作尚未通过");

        when(gateway.requestPayload(eq(device),any(UUID.class),eq("POST"),anyString(),any(),any(Instant.class)))
            .thenReturn(json.createObjectNode().put("code",0));
        var expected=json.createObjectNode().put("type",0).put("startLock",1).put("endLock",1);
        expected.putArray("boxList").add(1);
        for (String action : List.of("OPEN","LOCK","UNLOCK")) {
            if (action.equals("UNLOCK")) db.update("UPDATE locker_compartments SET vendor_state='L' WHERE id=?",box);
            UUID id=UUID.randomUUID();
            var input=new LockerDeviceControls.Input(id,action,List.of(1),null,"现场确认空置");
            assertThat(commands.execute(actor,gym,cabinet,input,null).state()).isEqualTo("acknowledged");
            assertThat(commands.execute(actor,gym,cabinet,input,null).state()).isEqualTo("acknowledged");
            verify(gateway,times(1)).requestPayload(eq(device),eq(id),eq("POST"),eq("/box/"+action.toLowerCase(java.util.Locale.ROOT)),
                eq(expected),any(Instant.class));
        }
        assertThat(commands.audit(gym)).hasSize(3);
    }

    @Test
    void memberCanReturnAnAcknowledgedPickupUsingOnlyFreshFreeInventory() {
        lockers.mode(admin,gym,cabinet,new StoreLockers.CabinetMode(true,false));
        clearInvocations(gateway);
        when(gateway.vendorProtocol()).thenReturn(true);
        when(gateway.deviceWritesEnabled()).thenReturn(true);
        when(gateway.skipsLockTelemetry(device)).thenReturn(true);
        var controls=new LockerDeviceControls(db,transactions,gateway,photos,json,device+":OPEN",false);
        var members=new StoreLockers(db,transactions,gateway,observations,controls);
        var inventory=json.createObjectNode().put("code",0);
        var first=inventory.putArray("data").addObject().put("lockId",1).put("boxId","V1").put("state","F").putNull("useUserId");
        when(gateway.request(eq(device),any(UUID.class),eq("GET"),eq("/box/list"),anyMap(),any(Instant.class)))
            .thenReturn(inventory);
        when(gateway.request(eq(device),any(UUID.class),eq("GET"),eq("/cabinet/get/state"),anyMap(),any(Instant.class)))
            .thenReturn(json.createObjectNode().put("code",0).put("data","开启"));
        var acknowledged=json.createObjectNode().put("code",0).put("data","操作成功");
        when(gateway.request(eq(device),any(UUID.class),eq("POST"),eq("/box/open"),anyMap(),any(Instant.class)))
            .thenReturn(acknowledged);

        db.update("UPDATE locker_compartments SET dedicated=false WHERE cabinet_id=?",cabinet);
        observations.refresh(cabinet,device);
        var openMode=new StoreLockers.CabinetMode(true,true);
        assertThatThrownBy(() -> members.mode(admin,gym,cabinet,openMode))
            .isInstanceOf(BizException.class).hasMessageContaining("专用箱格");
        db.update("UPDATE locker_compartments SET dedicated=true WHERE id=?",box);
        members.mode(admin,gym,cabinet,openMode);
        assertThat((List<?>) members.mobile(user,gym).get("boxes")).singleElement().satisfies(item -> {
            var selected=(StoreLockers.MobileBox)item;
            assertThat(selected.state()).isEqualTo("available");
            assertThat(selected.lockTelemetry()).isFalse();
        });
        var deposit=members.deposit(user,gym,box,UUID.randomUUID());
        assertThat(deposit.result()).isEqualTo("acknowledged");
        assertThatThrownBy(() -> members.deposit(other,gym,box,UUID.randomUUID())).isInstanceOf(BizException.class);
        assertThatThrownBy(() -> members.finish(user,deposit.useId())).isInstanceOf(BizException.class);

        expire();
        assertThatThrownBy(() -> members.reopen(user,deposit.useId(),UUID.randomUUID(),"add")).isInstanceOf(BizException.class);
        assertThatThrownBy(() -> members.reopen(other,deposit.useId(),UUID.randomUUID(),"pickup")).isInstanceOf(BizException.class);
        when(gateway.request(eq(device),any(UUID.class),eq("POST"),eq("/box/open"),anyMap(),any(Instant.class)))
            .thenReturn(null).thenReturn(acknowledged);
        assertThat(members.reopen(user,deposit.useId(),UUID.randomUUID(),"pickup").result()).isEqualTo("unknown");
        db.update("UPDATE locker_operations SET expires_at=clock_timestamp() WHERE use_id=? AND state='unknown'",deposit.useId());
        assertThatThrownBy(() -> members.finish(user,deposit.useId())).isInstanceOf(BizException.class);
        assertThat(members.reopen(user,deposit.useId(),UUID.randomUUID(),"pickup").result()).isEqualTo("acknowledged");

        first.put("useUserId","local-user");
        assertThatThrownBy(() -> members.finish(user,deposit.useId())).isInstanceOf(BizException.class);
        first.putNull("useUserId");
        first.put("state","L");
        assertThatThrownBy(() -> members.finish(user,deposit.useId())).isInstanceOf(BizException.class);
        first.put("state","F");
        when(gateway.request(eq(device),any(UUID.class),eq("GET"),eq("/box/list"),anyMap(),any(Instant.class)))
            .thenReturn(null).thenReturn(inventory);
        assertThatThrownBy(() -> members.finish(user,deposit.useId())).isInstanceOf(BizException.class);
        assertThat(active(deposit.useId())).isTrue();

        members.finish(user,deposit.useId());
        members.finish(user,deposit.useId());
        assertThat(active(deposit.useId())).isFalse();
        assertThat(db.queryForObject("SELECT count(*) FROM locker_operations WHERE use_id=? AND kind='finish'",
            Integer.class,deposit.useId())).isEqualTo(1);
        assertThat(members.deposit(other,gym,box,UUID.randomUUID()).result()).isEqualTo("acknowledged");
        verify(gateway,never()).request(eq(device),any(UUID.class),eq("GET"),eq("/lock/state"),anyMap(),any(Instant.class));
    }

    @Test
    void deviceCommandTimeoutIsAuditedAndCannotBeReplayed() {
        lockers.mode(admin,gym,cabinet,new StoreLockers.CabinetMode(true,false));
        when(gateway.vendorProtocol()).thenReturn(true);
        when(gateway.deviceWritesEnabled()).thenReturn(true);
        var commands=new LockerDeviceControls(db,transactions,gateway,photos,json,device + ":OPEN",false);
        UUID request=UUID.randomUUID();
        var input=new LockerDeviceControls.Input(request,"OPEN",List.of(1),null,"现场确认目标后测试");
        var result=commands.execute(actor,gym,cabinet,input,null);
        assertThat(result.state()).isEqualTo("unknown");
        assertThat(commands.execute(actor,gym,cabinet,input,null)).isEqualTo(result);
        verify(gateway,times(1)).requestPayload(eq(device),eq(request),eq("POST"),eq("/box/open"),any(),any(Instant.class));
        assertThat(commands.unresolved(cabinet)).isTrue();
        commands.reconcile(actor,gym,cabinet,request,"现场核实并记录");
        assertThat(commands.unresolved(cabinet)).isFalse();
        assertThat(commands.audit(gym)).singleElement().satisfies(row -> assertThat(row.get("reconciled_at")).isNotNull());
    }

    @Test
    void preWindowAndEndBoundariesUseReservationSnapshotWithoutEntryEvent() {
        db.update("""
            UPDATE store_reservations SET starts_at=now()+interval '15 minutes',opens_at=now()+interval '5 minutes' WHERE id=?
            """,booking);
        assertThatThrownBy(() -> lockers.deposit(user,gym,box,UUID.randomUUID())).isInstanceOf(BizException.class);
        db.update("UPDATE store_reservations SET opens_at=clock_timestamp() WHERE id=?",booking);
        openReply(0,true);
        assertThat(lockers.deposit(user,gym,box,UUID.randomUUID()).result()).isEqualTo("opened");
        assertThat(db.queryForObject("SELECT entered_at IS NULL FROM store_reservations WHERE id=?",Boolean.class,booking)).isTrue();
        expire();
        assertThatThrownBy(() -> lockers.deposit(user,gym,second,UUID.randomUUID())).isInstanceOf(BizException.class);
    }

    @Test
    void pickupSurvivesExpiredCancelledReservationAndRequiresProvenPhysicalClosure() {
        openReply(0,true);
        UUID request=UUID.randomUUID();
        var deposit=lockers.deposit(user,gym,box,request);
        assertThat(lockers.deposit(user,gym,box,request)).isEqualTo(deposit);
        expire();
        db.update("UPDATE store_reservations SET state='cancelled' WHERE id=?",booking);
        assertThatThrownBy(() -> lockers.reopen(other,deposit.useId(),UUID.randomUUID(),"pickup")).isInstanceOf(BizException.class);
        assertThatThrownBy(() -> lockers.reopen(user,deposit.useId(),UUID.randomUUID(),"add")).isInstanceOf(BizException.class);
        assertThat(lockers.reopen(user,deposit.useId(),UUID.randomUUID(),"pickup").result()).isEqualTo("opened");
        observed(false,false);
        assertThatThrownBy(() -> lockers.finish(user,deposit.useId())).isInstanceOf(BizException.class);
        observed(true,false);
        lockers.finish(user,deposit.useId());
        lockers.finish(user,deposit.useId());
        assertThat(active(deposit.useId())).isFalse();
        assertThat(lockers.deposit(other,gym,box,UUID.randomUUID()).result()).isEqualTo("opened");
    }

    @Test
    void missingDoorEvidenceRetainsOccupancyUntilAuditedAssistance() {
        openReply(0,null);
        var deposit=lockers.deposit(user,gym,box,UUID.randomUUID());
        assertThat(deposit.result()).isEqualTo("unknown");
        assertThat(active(deposit.useId())).isTrue();
        assertThatThrownBy(() -> lockers.deposit(other,gym,box,UUID.randomUUID())).isInstanceOf(BizException.class);
        db.update("UPDATE locker_operations SET expires_at=now()-interval '1 second' WHERE id=?",deposit.requestId());
        assertThatThrownBy(() -> lockers.assist(admin,gym,deposit.useId(),new StoreLockers.Assistance("test",false,true)))
            .isInstanceOf(BizException.class);
        lockers.assist(admin,gym,deposit.useId(),new StoreLockers.Assistance("身份、空箱与关门已核实",true,true));
        assertThat(active(deposit.useId())).isFalse();
        assertThat(db.queryForObject("SELECT count(*) FROM locker_operations WHERE use_id=? AND admin_id=?",Integer.class,deposit.useId(),actor)).isEqualTo(1);
        openReply(500,false);
        var failed=lockers.deposit(user,gym,second,UUID.randomUUID());
        assertThat(failed.result()).isEqualTo("not_opened");
        assertThat(active(failed.useId())).isFalse();
    }

    @Test
    void concurrentClaimsAllowOnlyOneUserAndOneBoxPerGym() throws Exception {
        var pool=Executors.newFixedThreadPool(2);
        var ready=new CountDownLatch(2);
        var begin=new CountDownLatch(1);
        openReply(0,true);
        try {
            var tasks=List.of(user,other).stream().map(owner -> pool.submit(() -> {
                ready.countDown();
                begin.await();
                try {
                    return lockers.deposit(owner,gym,box,UUID.randomUUID()).useId();
                } catch (BizException busy) {
                    return null;
                }
            })).toList();
            assertThat(ready.await(5,TimeUnit.SECONDS)).isTrue();
            begin.countDown();
            int wins=0;
            for (var task : tasks) if (task.get(10,TimeUnit.SECONDS)!=null) wins++;
            assertThat(wins).isEqualTo(1);
            UUID winner=db.queryForObject("SELECT user_id FROM locker_uses WHERE compartment_id=? AND ended_at IS NULL",UUID.class,box);
            assertThatThrownBy(() -> lockers.deposit(winner,gym,second,UUID.randomUUID())).isInstanceOf(BizException.class);
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void editingCabinetMetadataKeepsDedicatedBoxesAndVerificationWithoutLocksInRequest() {
        openReply(0,true);
        var deposit = lockers.deposit(user,gym,box,UUID.randomUUID());
        var headers = new HttpHeaders();
        headers.setBearerAuth(jwt.signAdmin(admin));
        var input = Map.of("name","Updated Cabinet","deviceKey",device,"freeState","F","contact","20086");
        var saved = http.exchange("/api/v1/admin/lockers/gyms/"+gym+"/cabinets/"+cabinet,
            HttpMethod.PUT,new HttpEntity<>(input,headers),String.class);
        assertThat(saved.getStatusCode().value()).isEqualTo(204);
        assertThat(db.queryForMap("SELECT name,verified,enabled,contact FROM locker_cabinets WHERE id=?",cabinet))
            .containsEntry("name","Updated Cabinet").containsEntry("contact","20086")
            .containsEntry("verified",true).containsEntry("enabled",true);
        assertThat(db.queryForList("SELECT id FROM locker_compartments WHERE cabinet_id=? AND dedicated ORDER BY lock_no",
            UUID.class,cabinet)).containsExactly(box,second);
        assertThat(active(deposit.useId())).isTrue();
        assertThatThrownBy(() -> lockers.edit(admin,gym,cabinet,
            new StoreLockers.CabinetInput("Updated Cabinet",device,"F","20086",List.of(2))))
            .isInstanceOf(BizException.class).hasMessageContaining("不能移出正在使用的专用箱格");
    }

    @Test
    void mergedActivityFiltersExactCabinetAndBoxBeforePagingAcrossSources() {
        openReply(0,true);
        lockers.deposit(user,gym,box,UUID.randomUUID());
        UUID another = lockers.register(admin,gym,new StoreLockers.CabinetInput("Cabinet B",device+"-B","F","10086",null));
        assertThat(db.queryForObject("SELECT count(*) FROM locker_compartments WHERE cabinet_id=?",Long.class,another)).isZero();
        db.update("UPDATE locker_compartments SET vendor_box_id='V1' WHERE id=?",box);
        db.update("""
            INSERT INTO locker_device_records(cabinet_id,record_id,vendor_box_id,lock_no,kind,reported_time)
            VALUES (?,'imported','V1',NULL,'存物','2024-01-02 18:31:05'),
                   (?,'invalid-time','V1',NULL,'手动开箱','2024-02-31 18:31:05'),
                   (?,'other-box',NULL,2,'存物','2024-01-02T10:32:05Z'),
                   (?,'other-cabinet',NULL,1,'存物','2024-01-02T10:33:05Z')
            """,cabinet,cabinet,cabinet,another);
        db.update("UPDATE locker_device_records SET imported_at='2024-01-02T10:00:00Z' WHERE cabinet_id=?",cabinet);
        db.update("""
            INSERT INTO locker_device_operations(id,cabinet_id,kind,state,admin_id,lock_numbers,note,started_at,expires_at)
            SELECT gen_random_uuid(),?,'UNLOCK','acknowledged',?,'1,2','箱格管理',
              now()+n*interval '1 second',now() FROM generate_series(1,29) n
            """,cabinet,actor);
        var first = lockers.activities(admin,gym,cabinet,1,0);
        assertThat(first.hasMore()).isTrue();
        assertThat(first.items()).hasSize(30).extracting(row -> row.get("source"))
            .contains("control","storage");
        var pageTwo = lockers.activities(admin,gym,cabinet,1,30);
        assertThat(pageTwo.hasMore()).isFalse();
        assertThat(pageTwo.items()).anySatisfy(row -> assertThat(row).containsEntry("record_id","imported")
            .containsEntry("occurred_at","2024-01-02 18:31:05").containsEntry("box_no","1"));
        assertThat(pageTwo.items()).anySatisfy(row -> assertThat(row).containsEntry("record_id","invalid-time")
            .containsEntry("occurred_at",null));
        assertThat(java.util.stream.Stream.concat(first.items().stream(),pageTwo.items().stream()))
            .hasSize(32).allSatisfy(row -> assertThat(row).containsEntry("cabinet_id",cabinet))
            .noneSatisfy(row -> assertThat(row.get("record_id")).isIn("other-box","other-cabinet"));
        assertThat(lockers.activities(admin,gym,cabinet,2,0).items()).anySatisfy(row ->
            assertThat(row).containsEntry("record_id","other-box").containsEntry("occurred_at","2024-01-02 18:32:05"));
        assertThat(lockers.deviceAudit(admin,gym,cabinet,"acknowledged",0).items()).hasSize(29);
        assertThat(lockers.deviceAudit(admin,gym,cabinet,"unknown",0).items()).isEmpty();
        assertThat(lockers.deviceAudit(admin,gym,another,null,0).items()).isEmpty();
        var otherScope=new AdminPayload(actor.toString(),"org_admin",UUID.randomUUID().toString(),null);
        assertThatThrownBy(() -> lockers.activities(otherScope,gym,cabinet,1,0)).isInstanceOf(BizException.class);
    }

    @Test
    void httpAuthorizationAndAvailabilityRespectsScopeAndOfflineState() {
        assertThat(http.getForEntity("/api/v1/me/lockers",String.class).getStatusCode().value()).isEqualTo(401);
        var userHeaders=new HttpHeaders();
        userHeaders.setBearerAuth(jwt.signAccess(user.toString()));
        var initial=http.exchange("/api/v1/me/lockers/gyms/"+gym,HttpMethod.GET,new HttpEntity<>(userHeaders),String.class);
        assertThat(initial.getStatusCode().value()).withFailMessage(initial.getBody()).isEqualTo(200);
        assertThat(initial.getBody()).contains("available").doesNotContain("device_key","nickname");
        var otherScope=new AdminPayload(actor.toString(),"org_admin",UUID.randomUUID().toString(),null);
        assertThatThrownBy(() -> lockers.adminView(otherScope,gym,0)).isInstanceOf(BizException.class);
        db.update("UPDATE locker_cabinets SET last_seen_at=now()-interval '90 seconds' WHERE id=?",cabinet);
        assertThatThrownBy(() -> lockers.deposit(user,gym,box,UUID.randomUUID())).isInstanceOf(BizException.class);
    }

    @Test
    void explicitStoreClosureKeepsPickupClaimAndOffersAssistance() {
        openReply(0,true);
        var deposit=lockers.deposit(user,gym,box,UUID.randomUUID());
        db.update("""
            INSERT INTO store_reservation_rules(gym_id,exceptions)
            SELECT id,jsonb_build_array(jsonb_build_object('date',to_char(clock_timestamp() AT TIME ZONE timezone,
              'YYYY-MM-DD'),'periods',jsonb_build_array())) FROM gyms WHERE id=?
            """,gym);
        assertThat(lockers.gyms(user).get(0).get("can_store")).isEqualTo(false);
        assertThatThrownBy(() -> lockers.reopen(user,deposit.useId(),UUID.randomUUID(),"pickup"))
            .isInstanceOf(BizException.class).hasMessageContaining("取物资格仍保留");
        assertThat(active(deposit.useId())).isTrue();
        lockers.assist(admin,gym,deposit.useId(),new StoreLockers.Assistance("现场已核实",true,true));
        assertThat(active(deposit.useId())).isFalse();
    }

    private void openReply(int code, Boolean opened) {
        var reply=json.createObjectNode().put("code",code);
        if (opened!=null) reply.put("doorOpened",opened);
        when(gateway.request(eq(device),any(UUID.class),eq("POST"),eq("/box/open"),anyMap(),any(Instant.class)))
            .thenReturn(reply);
    }

    private void observed(boolean closed, boolean unlocked) {
        var listReply=json.createObjectNode().put("code",0);
        var lockReply=json.createObjectNode().put("code",0);
        var list=listReply.putArray("data");
        var locks=lockReply.putArray("data");
        for (int no : List.of(1,2)) {
            list.addObject().put("lockId",Integer.toString(no)).put("state","F").put("useUserId","");
            locks.addObject().put("lockId",Integer.toString(no)).put("unLock",unlocked).put("doorClosed",closed);
        }
        when(gateway.request(eq(device),any(UUID.class),eq("GET"),eq("/box/list"),anyMap(),any(Instant.class)))
            .thenReturn(listReply);
        when(gateway.request(eq(device),any(UUID.class),eq("GET"),eq("/lock/state"),anyMap(),any(Instant.class)))
            .thenReturn(lockReply);
        assertThat(observations.refresh(cabinet,device)).isTrue();
    }

    private void expire() {
        db.update("""
            UPDATE store_reservations SET opens_at=now()-interval '2 day',starts_at=now()-interval '47 hour',
              ends_at=now()-interval '1 day' WHERE id=?
            """,booking);
    }

    private boolean active(UUID use) {
        return Boolean.TRUE.equals(db.queryForObject("SELECT ended_at IS NULL FROM locker_uses WHERE id=?",Boolean.class,use));
    }
}
