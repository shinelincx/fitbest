package com.ifitbest.server.module.asset;

import static org.assertj.core.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import com.ifitbest.server.common.error.BizException;

import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import java.sql.DriverManager;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;

@SpringBootTest
@org.springframework.test.annotation.DirtiesContext
@EnabledIfEnvironmentVariable(named = "FITBEST_SYNC_PG_URL", matches = ".+")
class AssetLifecyclePostgresTest {
    static final String schema = "asset_test_" + UUID.randomUUID().toString().replace("-", "");
    static final String url = System.getenv("FITBEST_SYNC_PG_URL"),
            user = System.getenv("FITBEST_SYNC_PG_USER"),
            password = System.getenv("FITBEST_SYNC_PG_PASSWORD");

    @DynamicPropertySource
    static void data(DynamicPropertyRegistry p) throws Exception {
        try (var cn = DriverManager.getConnection(url, user, password);
                var s = cn.createStatement()) {
            s.execute("CREATE SCHEMA " + schema);
        }
        p.add(
                "spring.datasource.url",
                () -> url + (url.contains("?") ? "&" : "?") + "currentSchema=" + schema);
        p.add("spring.datasource.username", () -> user);
        p.add("spring.datasource.password", () -> password);
        p.add("spring.flyway.default-schema", () -> schema);
        p.add("fitbest.assets.schedule-delay-ms", () -> 3600000);
    }

    @AfterAll
    static void clean(
            @Autowired
                    org.springframework.scheduling.annotation.ScheduledAnnotationBeanPostProcessor
                            tasks)
            throws Exception {
        tasks.destroy();
        try (var cn = DriverManager.getConnection(url, user, password);
                var s = cn.createStatement()) {
            s.execute("DROP SCHEMA " + schema + " CASCADE");
        }
    }

    @Autowired AssetOperations ops;
    @Autowired AssetController api;
    @Autowired AssetWork work;
    @Autowired JdbcTemplate db;
    @Autowired ObjectMapper json;
    AdminPayload maker, warehouse, channel, tech, store, other, producer;
    UUID factory, customer, gym, wh, dealer, model;

    UUID org() {
        UUID id = UUID.randomUUID();
        db.update("insert into orgs(id,name,code) values(?,?,?)", id, "测试组织", id.toString());
        return id;
    }

    AdminPayload actor(UUID org, UUID gym, String role) {
        UUID id = UUID.randomUUID();
        db.update(
                "insert into admin_users(id,org_id,gym_id,name,phone,role,password_hash)"
                        + " values(?,?,?,?,?,CAST(? AS \"AdminRole\"),'test')",
                id,
                org,
                gym,
                role,
                id.toString(),
                role);
        return new AdminPayload(
                id.toString(), role, org.toString(), gym == null ? null : gym.toString());
    }

    UUID gym(UUID org) {
        UUID id = UUID.randomUUID();
        db.update(
                "INSERT INTO gyms(id,org_id,code,name) VALUES(?,?,?,'门店')", id, org, id.toString());
        return id;
    }

    ObjectNode body(Object... pairs) {
        var n = json.createObjectNode();
        for (int i = 0; i < pairs.length; i += 2)
            n.set((String) pairs[i], json.valueToTree(pairs[i + 1]));
        return n;
    }

    JsonNode run(AdminPayload a, String op, Object... p) {
        return ops.execute(a, op, UUID.randomUUID(), body(p));
    }

    UUID id(JsonNode r) {
        return UUID.fromString(r.get("id").asText());
    }

    @BeforeEach
    void fixture() {
        factory = org();
        customer = org();
        gym = gym(customer);
        maker = actor(factory, null, "org_admin");
        warehouse = actor(factory, null, "ops");
        producer = actor(factory, null, "ops");
        channel = actor(org(), null, "ops");
        tech = actor(org(), null, "ops");
        store = actor(customer, gym, "gym_admin");
        other = actor(customer, gym(customer), "gym_admin");
        model = UUID.randomUUID();
        db.update(
                "INSERT INTO machine_models(id,org_id,type,model) VALUES(?,?,'treadmill','TM01')",
                model,
                factory);
        run(
                maker,
                "model",
                "model",
                model,
                "prefix",
                "TM" + model.toString().substring(0, 8),
                "template",
                "{model}-{year}-{seq}",
                "digits",
                6,
                "months",
                12,
                "parameters",
                Map.of("load", "120"),
                "attachments",
                List.of());
        wh = id(run(maker, "warehouse", "factory", factory, "name", "成品仓"));
        dealer =
                id(
                        run(
                                maker,
                                "dealer",
                                "factory",
                                factory,
                                "name",
                                "直营渠道",
                                "region",
                                "华东",
                                "tier",
                                "一级",
                                "qualification",
                                "资质已核对",
                                "credit",
                                10000,
                                "term",
                                30,
                                "overLimit",
                                true,
                                "overdue",
                                true,
                                "riskDate",
                                "2026-12-01",
                                "riskSource",
                                "财务登记"));
        run(maker, "grant", "kind", "warehouse", "target", wh, "member", warehouse.aid());
        run(maker, "grant", "kind", "production", "target", factory, "member", producer.aid());
        run(
                maker,
                "grant",
                "kind",
                "dealer",
                "target",
                dealer,
                "member",
                channel.aid(),
                "dispatcher",
                true);
        run(maker, "grant", "kind", "dealer", "target", dealer, "member", tech.aid());
        run(maker, "grant", "kind", "store", "target", dealer, "member", gym);
    }

    JsonNode mint(int n) {
        return run(
                producer,
                "mint",
                "model",
                model,
                "quantity",
                n,
                "batch",
                "LOT-1",
                "productionDate",
                "2026-11-20");
    }

    String stage(String sn) {
        return db.queryForObject(
                "select stage from asset_units u join machines m on u.machine_id=m.id where"
                        + " m.serial_no=?",
                String.class,
                sn);
    }

    String status(String sn) {
        return db.queryForObject(
                "select status::text from machines where serial_no=?", String.class, sn);
    }

    void stock(String sn) {
        run(
                warehouse,
                "inbound",
                "date",
                "2026-11-21",
                "warehouse",
                wh,
                "batch",
                "LOT-1",
                "sns",
                List.of(sn));
    }

    void sell(String sn) {
        run(
                warehouse,
                "sale",
                "date",
                "2026-11-24",
                "warehouse",
                wh,
                "dealer",
                dealer,
                "sns",
                List.of(sn));
    }

    String deploy() throws Exception {
        String sn = mint(1).get(0).asText();
        stock(sn);
        sell(sn);
        run(channel, "receive", "sn", sn);
        UUID photo = UUID.randomUUID();
        api.upload(
                channel,
                photo,
                null,
                sn,
                new MockMultipartFile("file", "现场.jpg", "image/jpeg", new byte[] {1, 2}));
        run(
                channel,
                "install",
                "sn",
                sn,
                "gym",
                gym,
                "date",
                "2026-12-01",
                "record",
                "调试通过",
                "media",
                List.of(photo));
        assertThat(api.todos(other)).isEmpty();
        assertThat(api.todos(store)).hasSize(1);
        run(store, "book", "sn", sn, "area", "有氧区", "position", "A-1", "responsible", "值班经理");
        assertThat(status(sn)).isEqualTo("maintenance");
        run(store, "enable", "sn", sn, "frequency", "普通", "runs", 10, "minutes", 100);
        assertThat(status(sn)).isEqualTo("active");
        return sn;
    }

    @Test
    void scopedCatalogAndLabelsUseTheExistingTrainingIdentity() {
        String sn = mint(1).get(0).asText();
        assertThat((List<?>) api.context(warehouse).get("warehouses")).hasSize(1);
        assertThat((List<?>) api.context(other).get("warehouses")).isEmpty();
        assertThat((List<?>) api.context(producer).get("models")).hasSize(1);
        assertThat(api.units(maker, sn, 0)).hasSize(1);
        assertThat(api.units(other, sn, 0)).isEmpty();
        var label = api.labels(producer, List.of(sn)).get(0);
        assertThat(api.lookup(warehouse, label.get("qr")).get("qr")).isEqualTo(label.get("qr"));
        assertThatThrownBy(() -> api.labels(other, List.of(sn))).isInstanceOf(BizException.class);
    }

    @Test
    void fixedCycleAndSeparateFailuresDoNotReactivateEachOther() throws Exception {
        String sn = deploy();
        UUID plan =
                id(
                        run(
                                channel,
                                "plan",
                                "dealer",
                                dealer,
                                "name",
                                "周检",
                                "type",
                                "treadmill",
                                "frequency",
                                "普通",
                                "days",
                                7,
                                "items",
                                List.of(Map.of("name", "外观", "required", true))));
        db.update(
                "UPDATE asset_units SET enabled_date=current_date-8 WHERE machine_id=(SELECT id"
                        + " FROM machines WHERE serial_no=?)",
                sn);
        work.generateDue();
        work.generateDue();
        assertThat(
                        db.queryForObject(
                                "SELECT count(*) FROM asset_work WHERE plan_id=?",
                                Integer.class,
                                plan))
                .isOne();
        assertThat(
                        id(
                                run(
                                        channel,
                                        "plan",
                                        "plan",
                                        plan,
                                        "dealer",
                                        dealer,
                                        "name",
                                        "月检",
                                        "type",
                                        "treadmill",
                                        "frequency",
                                        "普通",
                                        "days",
                                        30,
                                        "items",
                                        List.of(Map.of("name", "新检查项", "required", true)))))
                .isEqualTo(plan);
        assertThat(
                        db.queryForObject(
                                "SELECT checklist->0->>'name' FROM asset_work WHERE plan_id=?",
                                String.class,
                                plan))
                .isEqualTo("外观");
        UUID a =
                id(
                        run(
                                store,
                                "repair",
                                "sn",
                                sn,
                                "description",
                                "故障一",
                                "media",
                                List.of(),
                                "stop",
                                true));
        UUID b =
                id(
                        run(
                                store,
                                "repair",
                                "sn",
                                sn,
                                "description",
                                "故障二",
                                "media",
                                List.of(),
                                "stop",
                                true));
        for (UUID job : List.of(a, b)) {
            run(channel, "assign", "sn", sn, "work", job, "technician", tech.aid());
            run(tech, "complete", "sn", sn, "work", job, "record", "完成", "media", List.of());
            run(store, "accept", "sn", sn, "work", job, "record", "验收通过", "restore", true);
            assertThat(status(sn)).isEqualTo(job.equals(a) ? "maintenance" : "active");
        }
    }

    @Test
    void historicalIdentityAndReturnWithReplacement() throws Exception {
        UUID legacy = UUID.randomUUID();
        String sn = "HIST-" + legacy;
        db.update(
                "INSERT INTO machines(id,model_id,org_id,gym_id,serial_no) VALUES(?,?,?,?,?)",
                legacy,
                model,
                customer,
                gym,
                sn);
        run(maker, "adopt", "sn", sn, "dealer", dealer);
        assertThat(status(sn)).isEqualTo("active");
        assertThat(ops.detail(store, sn).get("warranty")).isEqualTo("待核实");
        run(
                maker,
                "adopt",
                "sn",
                sn,
                "dealer",
                dealer,
                "warrantyStart",
                "2020-01-31",
                "months",
                1,
                "evidence",
                "原始交接单");
        assertThat(ops.detail(store, sn).get("warranty")).isEqualTo("过保");
        assertThat(
                        db.queryForObject(
                                "SELECT warranty_end::text FROM asset_units WHERE machine_id=?",
                                String.class,
                                legacy))
                .isEqualTo("2020-02-29");
        String replacement = deploy();
        UUID job =
                id(
                        run(
                                store,
                                "return",
                                "sn",
                                sn,
                                "description",
                                "更换原机",
                                "media",
                                List.of(),
                                "stop",
                                true));
        run(channel, "assign", "sn", sn, "work", job, "technician", tech.aid());
        run(tech, "complete", "sn", sn, "work", job, "record", "旧机收回", "media", List.of());
        run(store, "accept", "sn", sn, "work", job, "record", "换新完成", "replacement", replacement);
        assertThat(stage(sn)).isEqualTo("returned");
        assertThat(
                        db.queryForObject(
                                "SELECT m.serial_no FROM asset_work w JOIN machines m ON"
                                        + " m.id=w.replacement_id WHERE w.id=?",
                                String.class,
                                job))
                .isEqualTo(replacement);
        var forward = (List<?>) ops.detail(store, sn).get("exchanges");
        var reverse = (List<?>) ops.detail(store, replacement).get("exchanges");
        assertThat(forward).hasSize(1);
        assertThat(reverse).hasSize(1);
        assertThat(((JsonNode) forward.get(0)).path("related_sn").asText()).isEqualTo(replacement);
        assertThat(((JsonNode) reverse.get(0)).path("related_sn").asText()).isEqualTo(sn);
        assertThat(((JsonNode) reverse.get(0)).path("original").asBoolean()).isFalse();
        assertThatThrownBy(() -> ops.detail(other, replacement)).isInstanceOf(BizException.class);
    }

    @Test
    void stockIsAtomicAndIdempotentAndSerialsAreUnique() throws Exception {
        var one = CompletableFuture.supplyAsync(() -> mint(3));
        var two = mint(3);
        var sns = new java.util.HashSet<String>();
        one.get().forEach(x -> sns.add(x.asText()));
        two.forEach(x -> sns.add(x.asText()));
        assertThat(sns).hasSize(6);
        String voided = two.get(2).asText();
        run(maker, "voidCode", "sn", voided, "reason", "标签损坏");
        assertThatThrownBy(() -> stock(voided)).isInstanceOf(BizException.class);
        assertThat(stage(voided)).isEqualTo("voided");
        assertThat(mint(1).get(0).asText()).isNotIn(sns);
        String sn = two.get(0).asText();
        var args =
                body(
                        "date",
                        "2026-11-21",
                        "warehouse",
                        wh,
                        "batch",
                        "LOT-1",
                        "sns",
                        List.of(sn, "ZZ-NOT-REGISTERED"));
        assertThatThrownBy(() -> ops.execute(warehouse, "inbound", UUID.randomUUID(), args))
                .isInstanceOf(BizException.class);
        assertThat(stage(sn)).isEqualTo("coded");
        args.set("sns", json.valueToTree(List.of(sn, sn)));
        UUID key = UUID.randomUUID();
        var r = ops.execute(warehouse, "inbound", key, args);
        assertThat(r.get("quantity").asInt()).isOne();
        assertThat(ops.execute(warehouse, "inbound", key, args)).isEqualTo(r);
        assertThatThrownBy(
                        () -> ops.execute(warehouse, "inbound", key, args.put("batch", "changed")))
                .isInstanceOf(BizException.class);
        sell(sn);
        assertThatThrownBy(() -> run(other, "receive", "sn", sn)).isInstanceOf(BizException.class);
        run(channel, "reject", "sn", sn, "reason", "运输破损");
        run(warehouse, "returnStock", "warehouse", wh, "date", "2026-11-25", "sns", List.of(sn));
        assertThat(stage(sn)).isEqualTo("stored");
    }

    @Test
    void handoverWarrantyRepairAndParts() throws Exception {
        String sn = deploy();
        assertThat(ops.detail(store, sn).get("warranty")).isEqualTo("在保");
        assertThatThrownBy(() -> ops.detail(other, sn)).isInstanceOf(BizException.class);
        assertThatThrownBy(() -> ops.detail(warehouse, sn)).isInstanceOf(BizException.class);
        UUID w =
                id(
                        run(
                                store,
                                "repair",
                                "sn",
                                sn,
                                "description",
                                "异响",
                                "media",
                                List.of(),
                                "stop",
                                true));
        assertThat(status(sn)).isEqualTo("maintenance");
        run(channel, "assign", "sn", sn, "work", w, "technician", tech.aid());
        run(
                channel,
                "part",
                "dealer",
                dealer,
                "kind",
                "opening",
                "sku",
                "B1",
                "name",
                "轴承",
                "quantity",
                2);
        assertThat(
                        run(
                                        tech,
                                        "part",
                                        "sn",
                                        sn,
                                        "dealer",
                                        dealer,
                                        "kind",
                                        "issue",
                                        "work",
                                        w,
                                        "sku",
                                        "B1",
                                        "quantity",
                                        3)
                                .path("status")
                                .asText())
                .isEqualTo("waiting");
        for (String op : List.of("issue", "use", "return"))
            run(
                    tech,
                    "part",
                    "sn",
                    sn,
                    "dealer",
                    dealer,
                    "kind",
                    op,
                    "work",
                    w,
                    "sku",
                    "B1",
                    "quantity",
                    op.equals("issue") ? 2 : 1,
                    "position",
                    "滚筒");
        run(tech, "complete", "sn", sn, "work", w, "record", "更换完成", "media", List.of());
        run(store, "rework", "sn", sn, "work", w, "record", "复检");
        run(tech, "complete", "sn", sn, "work", w, "record", "完成复检", "media", List.of());
        run(store, "accept", "sn", sn, "work", w, "record", "通过", "restore", true);
        assertThat(status(sn)).isEqualTo("active");
        assertThat(
                        db.queryForObject(
                                "select stock from asset_parts where dealer_id=?",
                                Integer.class,
                                dealer))
                .isOne();
        assertThat(AssetDelivery.warrantyEnd(LocalDate.of(2026, 1, 31), 1)).isEqualTo("2026-02-28");
    }

    @Test
    void maintenanceTriggersOnceAndConflictingOfflineSubmissionCannotCloseIt() throws Exception {
        String sn = deploy();
        UUID plan =
                id(
                        run(
                                channel,
                                "plan",
                                "dealer",
                                dealer,
                                "name",
                                "保养",
                                "type",
                                "treadmill",
                                "frequency",
                                "普通",
                                "minutes",
                                60,
                                "runs",
                                10,
                                "days",
                                5,
                                "items",
                                List.of(Map.of("name", "润滑", "required", true, "photo", true))));
        run(tech, "meter", "sn", sn, "minutes", 160, "runs", 20, "evidence", "仪表");
        work.generateDue();
        UUID w = db.queryForObject("select id from asset_work where plan_id=?", UUID.class, plan);
        run(channel, "assign", "sn", sn, "work", w, "technician", tech.aid());
        assertThatThrownBy(() -> run(tech, "complete", "sn", sn, "work", w, "answers", Map.of()))
                .isInstanceOf(BizException.class);
        UUID photo = UUID.randomUUID();
        api.upload(
                tech,
                photo,
                null,
                sn,
                new MockMultipartFile("file", "润滑.jpg", "image/jpeg", new byte[] {1, 2}));
        var answers = Map.of("润滑", Map.of("result", "已润滑", "media", List.of(photo)));
        run(channel, "assign", "sn", sn, "work", w, "technician", channel.aid());
        assertThatThrownBy(() -> run(tech, "complete", "sn", sn, "work", w, "answers", answers))
                .isInstanceOf(BizException.class);
        var conflict = run(tech, "visitConflict", "sn", sn, "work", w, "answers", answers);
        assertThat(api.conflicts(channel)).isNotEmpty();
        assertThat(api.conflicts(tech)).isEmpty();
        run(channel, "resolveVisit", "id", id(conflict), "resolution", "已核对，交新技师复检");
        run(
                channel,
                "complete",
                "sn",
                sn,
                "work",
                w,
                "answers",
                answers,
                "finishedAt",
                java.time.Instant.now().toString(),
                "runs",
                20,
                "minutes",
                160);
        work.generateDue();
        assertThat(
                        db.queryForObject(
                                "select count(*) from asset_work where plan_id=?",
                                Integer.class,
                                plan))
                .isOne();
        run(tech, "meter", "sn", sn, "minutes", 220, "evidence", "仪表");
        assertThat(
                        db.queryForObject(
                                "select count(*) from asset_work where plan_id=?",
                                Integer.class,
                                plan))
                .isEqualTo(2);
    }
}
