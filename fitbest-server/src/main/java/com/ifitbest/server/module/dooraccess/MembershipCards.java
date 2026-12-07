package com.ifitbest.server.module.dooraccess;

import static com.ifitbest.server.common.error.BizException.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class MembershipCards {
    record Benefit(String kind, BigDecimal amount) {}
    record Product(String name, BigDecimal price, Integer durationMonths, List<UUID> gymIds, List<Benefit> benefits) {}
    record Issue(UUID operationId, UUID productId, UUID memberId, LocalDate startsOn, LocalDate endsOn) {}
    record Recharge(UUID operationId, UUID memberId, BigDecimal amount) {}
    record Lesson(UUID operationId, UUID memberId, String kind, String course, OffsetDateTime attendedAt, Integer hours) {}
    record Price(BigDecimal price) {}
    record Operation(UUID id, boolean replay) {}

    private static final Set<String> KINDS = Set.of("term", "visit", "stored", "personal", "group");
    private static final String CARD = """
        SELECT c.id,c.name,c.member_id,m.name AS member_name,m.enabled AS member_enabled,c.starts_on,c.ends_on,c.state,c.pending_change,
               c.gym_id,g.name AS gym_name,c.gym_ids,c.sale_price,
               CASE WHEN c.state<>'active' THEN c.state WHEN c.ends_on < (now() AT TIME ZONE g.timezone)::date THEN 'expired'
                    WHEN c.starts_on > (now() AT TIME ZONE g.timezone)::date THEN 'upcoming' ELSE 'active' END AS current_status,
               (SELECT jsonb_agg(jsonb_build_object('id',b.id,'kind',b.kind,'balance',b.balance,
                         'held',b.held,'available',b.balance-b.held) ORDER BY b.kind)
                FROM membership_benefits b WHERE b.card_id=c.id) AS benefits
        FROM membership_cards c JOIN door_member_profiles m ON m.id=c.member_id JOIN gyms g ON g.id=c.gym_id
        """;
    private static final String ENTRY = """
        SELECT e.id,e.card_id,c.name AS card_name,e.member_id,m.name AS member_name,g.name AS gym_name,
               e.kind,b.kind AS benefit_kind,e.delta,e.remaining,e.details,e.created_at,e.operation_id,
               e.course_name,e.attended_at
        FROM membership_entries e JOIN membership_cards c ON c.id=e.card_id
        JOIN door_member_profiles m ON m.id=e.member_id JOIN gyms g ON g.id=e.gym_id
        LEFT JOIN membership_benefits b ON b.id=e.benefit_id
        """;

    private final JdbcTemplate db;
    private final DoorAccessService access;
    private final ObjectMapper json;

    MembershipCards(JdbcTemplate db, DoorAccessService access, ObjectMapper json) {
        this.db = db;
        this.access = access;
        this.json = json;
    }

    private List<JsonNode> rows(String sql, Object... args) {
        return db.query("SELECT row_to_json(row)::text FROM (" + sql + ") row", (rs, i) -> {
            try {
                return json.readTree(rs.getString(1));
            } catch (JsonProcessingException e) {
                throw new IllegalStateException(e);
            }
        }, args);
    }

    private String encode(Object value) {
        try {
            return json.writeValueAsString(value);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }

    UUID org(AdminPayload actor, UUID gym) {
        return (UUID) access.gym(actor, gym).get("org_id");
    }

    private static BigDecimal number(BigDecimal value, boolean money, boolean allowZero) {
        if (value == null || value.signum() < (allowZero ? 0 : 1)
            || value.stripTrailingZeros().scale() > (money ? 2 : 0)
            || value.compareTo(new BigDecimal("1000000000000")) >= 0) {
            throw badRequest(money ? "请输入有效金额，最多两位小数" : "请输入有效整数数量");
        }
        return value;
    }

    List<JsonNode> products(AdminPayload actor, UUID gym) {
        return rows("""
            SELECT id,name,price,duration_months,gym_ids,benefits FROM membership_products
            WHERE org_id=? AND (? OR ?=ANY(gym_ids)) ORDER BY name,id
            """, org(actor, gym), !"gym_admin".equals(actor.role()), gym);
    }

    @Transactional
    public Map<String, UUID> saveProduct(AdminPayload actor, UUID gym, UUID id, Product product) {
        UUID org = org(actor, gym);
        if ("gym_admin".equals(actor.role())) throw forbidden("组织管理员负责配置卡产品");
        if (product == null || product.name() == null || product.name().isBlank() || product.name().strip().length() > 120
            || product.gymIds() == null || product.gymIds().isEmpty() || product.gymIds().stream().anyMatch(java.util.Objects::isNull)
            || product.benefits() == null || product.benefits().isEmpty()
            || (product.durationMonths() != null && product.durationMonths() <= 0)) throw badRequest("请检查产品名称、门店、期限和权益");
        var kinds = new HashSet<String>();
        for (var benefit : product.benefits()) {
            if (benefit == null || benefit.kind() == null || !KINDS.contains(benefit.kind()) || !kinds.add(benefit.kind())) {
                throw badRequest("请检查权益类型，每种权益只能配置一次");
            }
            boolean term = "term".equals(benefit.kind());
            var amount = number(benefit.amount(), "stored".equals(benefit.kind()), term || "stored".equals(benefit.kind()));
            if (term && amount.signum() != 0) throw badRequest("期限权益不计次数或金额");
        }
        var price = number(product.price(), true, true);
        var gyms = product.gymIds().stream().distinct().toList();
        var coverage = gyms.stream().map(UUID::toString).collect(Collectors.joining(",", "{", "}"));
        var count = db.queryForObject("SELECT count(*) FROM gyms WHERE org_id=? AND id=ANY(?::uuid[])", Integer.class, org, coverage);
        if (count != gyms.size()) throw badRequest("适用门店必须属于发卡组织");
        var name = product.name().strip();
        var benefits = encode(product.benefits());
        if (id == null) {
            id = UUID.randomUUID();
            db.update("""
                INSERT INTO membership_products (id,org_id,name,price,duration_months,gym_ids,benefits)
                VALUES (?,?,?,?,?,?::uuid[],?::jsonb)
                """, id,org,name,price,product.durationMonths(),coverage,benefits);
        } else if (db.update("""
            UPDATE membership_products SET name=?,price=?,duration_months=?,gym_ids=?::uuid[],benefits=?::jsonb
            WHERE id=? AND org_id=?
            """, name,price,product.durationMonths(),coverage,benefits,id,org) == 0) throw notFound("卡产品不存在");
        return Map.of("id", id);
    }

    List<JsonNode> cards(AdminPayload actor, UUID gym, UUID member, int offset) {
        return rows(CARD + """
            WHERE c.org_id=? AND (? OR ?=ANY(c.gym_ids)) AND (CAST(? AS uuid) IS NULL OR c.member_id=?)
            ORDER BY c.starts_on DESC,c.id LIMIT 50 OFFSET ?
            """, org(actor,gym), !"gym_admin".equals(actor.role()), gym, member, member, Math.max(0,offset));
    }

    List<JsonNode> mine(UUID user, int offset) {
        return rows(CARD + " WHERE m.user_id=? ORDER BY c.starts_on DESC,c.id LIMIT 50 OFFSET ?", user,Math.max(0,offset));
    }

    List<JsonNode> entries(AdminPayload actor, UUID gym, UUID member, UUID card, int offset) {
        return rows(ENTRY + """
            WHERE c.org_id=? AND (? OR e.gym_id=?) AND (CAST(? AS uuid) IS NULL OR e.member_id=?)
              AND (CAST(? AS uuid) IS NULL OR e.card_id=?) ORDER BY e.created_at DESC,e.id LIMIT 50 OFFSET ?
            """,org(actor,gym),!"gym_admin".equals(actor.role()),gym,member,member,card,card,Math.max(0,offset));
    }

    List<JsonNode> myEntries(UUID user, UUID card, int offset) {
        return rows(ENTRY + """
            WHERE m.user_id=? AND (CAST(? AS uuid) IS NULL OR e.card_id=?) ORDER BY e.created_at DESC,e.id LIMIT 50 OFFSET ?
            """,user,card,card,Math.max(0,offset));
    }

    List<JsonNode> myChanges(UUID user, int offset) {
        return rows("""
            SELECT h.id,c.name AS card_name,
                   CASE WHEN owner.user_id=? THEN h.kind ELSE 'transfer_in' END AS kind,
                   CASE WHEN owner.user_id=? THEN h.reason END AS reason,
                   h.state,h.old_ends_on,h.new_ends_on,h.approved_amount,h.actual_amount,h.refund_receipt,
                   h.refunded_at,h.requested_at
            FROM membership_card_changes h JOIN membership_cards c ON c.id=h.card_id
            JOIN door_member_profiles owner ON owner.id=h.member_id
            LEFT JOIN door_member_profiles recipient ON recipient.id=h.target_member_id
            WHERE owner.user_id=? OR (h.kind='transfer' AND h.state='approved' AND recipient.user_id=?)
            ORDER BY h.requested_at DESC,h.id LIMIT 50 OFFSET ?
            """,user,user,user,user,Math.max(0,offset));
    }

    private Operation operation(AdminPayload actor, UUID gym, UUID key, String kind, Object payload) {
        if (key == null) throw badRequest("缺少业务操作号");
        UUID result = UUID.randomUUID();
        String body = encode(payload);
        UUID operator = UUID.fromString(actor.aid());
        if (db.update("""
            INSERT INTO membership_operations(id,actor_id,gym_id,kind,payload,result_id)
            VALUES (?,?,?,?,?::jsonb,?) ON CONFLICT (id) DO NOTHING
            """,key,operator,gym,kind,body,result) == 1) return new Operation(result,false);
        var previous = access.first("""
            SELECT result_id FROM membership_operations WHERE id=? AND actor_id=? AND gym_id=? AND kind=? AND payload=?::jsonb
            """,key,operator,gym,kind,body);
        if (previous == null) throw conflict("操作号已用于其他业务，请核对记录");
        return new Operation((UUID) previous.get("result_id"),true);
    }

    @Transactional
    public Map<String, UUID> issue(AdminPayload actor, UUID gym, Issue input) {
        UUID org = org(actor,gym);
        if (input == null || input.productId() == null || input.memberId() == null || input.startsOn() == null) {
            throw badRequest("请选择产品、会员和生效日期");
        }
        var op = operation(actor,gym,input.operationId(),"issue",input);
        if (op.replay()) return Map.of("id",op.id());
        var member = access.first("SELECT enabled FROM door_member_profiles WHERE id=? AND org_id=? AND (? OR gym_id=?) FOR SHARE",
            input.memberId(),org,!"gym_admin".equals(actor.role()),gym);
        if (member == null) throw notFound("该会员不在经办范围");
        DoorMemberProfiles.requireEnabled(member.get("enabled"));
        var products = rows("""
            SELECT id,name,price,duration_months,benefits FROM membership_products
            WHERE id=? AND org_id=? AND ?=ANY(gym_ids) FOR SHARE
            """,input.productId(),org,gym);
        if (products.isEmpty()) throw notFound("本店未配置该产品");
        var product = products.get(0);
        LocalDate end = input.endsOn();
        if (end == null && product.get("duration_months").isInt()) {
            end = input.startsOn().plusMonths(product.get("duration_months").intValue()).minusDays(1);
        }
        if (end != null && end.isBefore(input.startsOn())) throw badRequest("到期日不能早于生效日");
        db.update("""
            INSERT INTO membership_cards(id,product_id,member_id,org_id,gym_id,name,gym_ids,starts_on,ends_on,sale_price)
            SELECT ?,id,?,org_id,?,name,gym_ids,?,?,price FROM membership_products WHERE id=?
            """,op.id(),input.memberId(),gym,input.startsOn(),end,input.productId());
        for (var benefit : product.get("benefits")) {
            String kind = benefit.get("kind").asText();
            if ("term".equals(kind) && end == null) throw badRequest("期限卡须确认到期日期");
            UUID benefitId = UUID.randomUUID();
            BigDecimal amount = benefit.get("amount").decimalValue();
            db.update("INSERT INTO membership_benefits(id,card_id,kind,balance) VALUES (?,?,?,?)", benefitId,op.id(),kind,amount);
            db.update("""
                INSERT INTO membership_entries(id,card_id,member_id,gym_id,kind,benefit_id,delta,remaining,details,actor_id,operation_id)
                VALUES(?,?,?,?,?,?,?,?,?,?,?)
                """, UUID.randomUUID(),op.id(),input.memberId(),gym,"issue_"+kind,benefitId,amount,amount,
                "发卡："+product.get("name").asText()+"，售价 "+product.get("price").asText()+" 元",UUID.fromString(actor.aid()),input.operationId());
        }
        return Map.of("id",op.id());
    }

    private Map<String,Object> usable(UUID org, UUID gym, UUID card, UUID member, String kind, LocalDate date) {
        var row = access.first("""
            SELECT c.member_id,c.state,c.pending_change,c.starts_on,c.ends_on,b.id AS benefit_id,
                   m.user_id,m.enabled,c.name FROM membership_cards c JOIN membership_benefits b ON b.card_id=c.id
            JOIN door_member_profiles m ON m.id=c.member_id
            WHERE c.id=? AND c.org_id=? AND ?=ANY(c.gym_ids) AND b.kind=? FOR UPDATE OF c,b FOR SHARE OF m
            """,card,org,gym,kind);
        if (row == null) throw notFound("本店没有该卡或相应权益");
        if (!row.get("member_id").equals(member)) throw conflict("持卡会员已变更，请重新核对");
        DoorMemberProfiles.requireEnabled(row.get("enabled"));
        if (!"active".equals(row.get("state")) || Boolean.TRUE.equals(row.get("pending_change"))
            || ((java.sql.Date)row.get("starts_on")).toLocalDate().isAfter(date)
            || row.get("ends_on") instanceof java.sql.Date end && end.toLocalDate().isBefore(date)) {
            throw conflict("该卡在业务日期不可用");
        }
        return row;
    }

    @Transactional
    public Map<String,UUID> recharge(AdminPayload actor, UUID gym, UUID card, Recharge input) {
        var site = access.gym(actor,gym);
        if (input == null || input.memberId()==null) throw badRequest("请确认持卡会员");
        BigDecimal amount = number(input.amount(),true,false);
        var op = operation(actor,gym,input.operationId(),"recharge",List.of(card,input));
        if (op.replay()) return Map.of("id",op.id());
        var row = usable((UUID)site.get("org_id"),gym,card,input.memberId(),"stored",LocalDate.now(ZoneId.of((String)site.get("timezone"))));
        var balances = db.query("""
            UPDATE membership_benefits SET balance=balance+? WHERE id=? AND balance+? < 1000000000000 RETURNING balance
            """, (rs,i)->rs.getBigDecimal(1), amount,row.get("benefit_id"),amount);
        if (balances.isEmpty()) throw conflict("充值后余额超出支持的金额范围");
        db.update("""
            INSERT INTO membership_entries(id,card_id,member_id,gym_id,kind,benefit_id,delta,remaining,details,actor_id,operation_id)
            VALUES(?,?,?,?,'recharge',?,?,?,'储值充值',?,?)
            """,op.id(),card,input.memberId(),gym,row.get("benefit_id"),amount,balances.get(0),UUID.fromString(actor.aid()),input.operationId());
        return Map.of("id",op.id());
    }

    @Transactional
    public Map<String,UUID> lesson(AdminPayload actor, UUID gym, UUID card, Lesson input) {
        var site = access.gym(actor,gym);
        if (input==null || input.memberId()==null || !("personal".equals(input.kind()) || "group".equals(input.kind()))
            || input.course()==null || input.course().isBlank() || input.course().strip().length()>160 || input.attendedAt()==null
            || input.attendedAt().isAfter(OffsetDateTime.now()) || input.hours()==null || input.hours()<=0) {
            throw badRequest("请核对持卡会员、课程名称、实际授课时间和正整数课时");
        }
        var op=operation(actor,gym,input.operationId(),"lesson",List.of(card,input));
        if (op.replay()) return Map.of("id",op.id());
        var local = input.attendedAt().atZoneSameInstant(ZoneId.of((String)site.get("timezone")));
        var row = usable((UUID)site.get("org_id"),gym,card,input.memberId(),input.kind(),local.toLocalDate());
        var balances = db.query("""
            UPDATE membership_benefits SET balance=balance-? WHERE id=? AND balance-held>=? RETURNING balance
            """,(rs,i)->rs.getBigDecimal(1),input.hours(),row.get("benefit_id"),input.hours());
        if (balances.isEmpty()) throw conflict("可用课时不足");
        String details = "%s %s，%s核销 %d 课时，剩余 %s 课时".formatted(site.get("name"),
            local.format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")),input.course().strip(),input.hours(),balances.get(0).stripTrailingZeros().toPlainString());
        db.update("""
            INSERT INTO membership_entries(id,card_id,member_id,gym_id,kind,benefit_id,delta,remaining,details,actor_id,operation_id,course_name,attended_at)
            VALUES(?,?,?,?,'lesson',?,?,?,?,?,?,?,?)
            """,op.id(),card,input.memberId(),gym,row.get("benefit_id"),-input.hours(),balances.get(0),details,
            UUID.fromString(actor.aid()),input.operationId(),input.course().strip(),input.attendedAt());
        if (row.get("user_id")!=null) db.update("""
            INSERT INTO notifications(id,user_id,type,title,body,link,created_at)
            VALUES(?,?,'membership','课程课时核销',?,'/profile/membership',now() AT TIME ZONE 'UTC')
            """,UUID.randomUUID(),row.get("user_id"),details);
        return Map.of("id",op.id());
    }

    Price price(AdminPayload actor, UUID gym) {
        org(actor,gym);
        return new Price(db.queryForObject("SELECT (SELECT price FROM membership_gym_prices WHERE gym_id=?)",BigDecimal.class,gym));
    }

    void setPrice(AdminPayload actor, UUID gym, Price price) {
        org(actor,gym);
        if (price == null) throw badRequest("请输入储值入场价");
        db.update("""
            INSERT INTO membership_gym_prices(gym_id,price) VALUES(?,?)
            ON CONFLICT(gym_id) DO UPDATE SET price=EXCLUDED.price
            """,gym,number(price.price(),true,false));
    }
}
