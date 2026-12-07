package com.ifitbest.server.module.dooraccess;

import static com.ifitbest.server.common.error.BizException.badRequest;
import static com.ifitbest.server.common.error.BizException.conflict;
import static com.ifitbest.server.common.error.BizException.notFound;

import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class DoorMemberProfiles {
    record Input(String name, String cardNo, String phone, UUID accountId, String contactPhone) {}
    record Status(Boolean enabled) {}

    static final String DISABLED_MESSAGE = "会员已禁用，请联系门店";

    private static final String PROFILE = """
        SELECT p.id,p.name,p.contact_phone,p.card_no,p.user_id,p.enabled,u.nickname,
          CASE WHEN u.status='active' THEN array_to_string(u.sport_preferences,'、') END AS sport_preferences,
          CASE WHEN u.status='active' THEN u.habit_sessions END AS habit_sessions,
          CASE WHEN u.status='active' THEN u.habit_minutes END AS habit_minutes,
          (SELECT r.id FROM door_access_requests r WHERE r.user_id=u.id AND u.status='active'
              AND r.kind='face' AND r.state='approved' AND r.oss_key IS NOT NULL AND r.consent_at IS NOT NULL) AS face_id,
          CASE WHEN u.status='active' THEN (
            SELECT left(i.identifier,3)||'****'||right(i.identifier,4) FROM user_identities i
            WHERE i.user_id=p.user_id AND i.type='phone' AND i.verified_at IS NOT NULL LIMIT 1
          ) END AS phone_hint
        FROM door_member_profiles p LEFT JOIN users u ON u.id=p.user_id
        """;

    private final JdbcTemplate db;
    private final DoorAccessService access;

    DoorMemberProfiles(JdbcTemplate db, DoorAccessService access) {
        this.db = db;
        this.access = access;
    }

    List<Map<String, Object>> list(AdminPayload actor, UUID gym, int offset) {
        UUID org = (UUID) access.gym(actor, gym).get("org_id");
        return db.queryForList(PROFILE + """
            WHERE p.org_id=? AND (? OR p.gym_id=?) ORDER BY p.name,p.id LIMIT 100 OFFSET ?
            """, org, !"gym_admin".equals(actor.role()), gym, Math.max(0, offset));
    }

    Map<String, Object> profile(AdminPayload actor, UUID gym, UUID id) {
        UUID org = (UUID) access.gym(actor, gym).get("org_id");
        var profile = access.first(PROFILE + " WHERE p.id=? AND p.org_id=? AND (? OR p.gym_id=?)",
            id, org, !"gym_admin".equals(actor.role()), gym);
        if (profile == null) throw notFound("会员不存在或不在管理范围");
        return profile;
    }

    @Transactional
    public Map<String, Object> setStatus(AdminPayload actor, UUID gym, UUID id, Status input) {
        if (input == null || input.enabled() == null) throw badRequest("请选择启用或禁用");
        var member = profile(actor, gym, id);
        UUID user = (UUID) member.get("user_id");
        // Reservation mutations lock this same account row before checking membership.
        if (user != null) access.first("SELECT id FROM users WHERE id=? FOR UPDATE", user);
        var current = access.first("SELECT user_id,enabled FROM door_member_profiles WHERE id=? FOR UPDATE", id);
        if (current == null || !Objects.equals(current.get("user_id"), user)) {
            throw conflict("会员关联已更新，请刷新后重试");
        }
        if (!input.enabled().equals(current.get("enabled"))) {
            db.update("UPDATE door_member_profiles SET enabled=? WHERE id=?", input.enabled(), id);
            UUID org = (UUID) access.gym(actor, gym).get("org_id");
            access.record(actor, org, gym, "door.member.status", id, Map.of("enabled", input.enabled()));
        }
        return profile(actor, gym, id);
    }

    boolean isDisabled(UUID org, UUID user) {
        return access.first("SELECT 1 FROM door_member_profiles WHERE org_id=? AND user_id=? AND NOT enabled", org, user) != null;
    }

    void requireEnabledForUser(UUID org, UUID user) {
        requireEnabled(!isDisabled(org, user));
    }

    void requireEnabledMember(UUID org, UUID id, String missingMessage) {
        var member = access.first("SELECT enabled FROM door_member_profiles WHERE org_id=? AND id=? FOR SHARE", org, id);
        if (member == null) throw badRequest(missingMessage);
        requireEnabled(member.get("enabled"));
    }

    static void requireEnabled(Object enabled) {
        if (!Boolean.TRUE.equals(enabled)) throw conflict(DISABLED_MESSAGE);
    }

    @Transactional
    public Map<String, Object> save(AdminPayload actor, UUID gym, UUID id, Input input) {
        var target = access.gym(actor, gym);
        UUID org = (UUID) target.get("org_id");
        boolean gymOperator = "gym_admin".equals(actor.role());
        String name = input.name() == null ? "" : input.name().strip();
        if (name.isEmpty() || name.length() > 120) throw badRequest("请输入 1 至 120 个字符的会员姓名");
        String card = input.cardNo() == null || input.cardNo().isBlank() ? null : DoorAccessService.cardNumber(input.cardNo());
        var current = id == null ? null : access.first(
            "SELECT name,user_id,card_no,contact_phone FROM door_member_profiles WHERE id=? AND org_id=? AND (? OR gym_id=?)",
            id, org, !gymOperator, gym);
        if (id != null && current == null) throw notFound("会员不存在或不在管理范围");
        String contact = input.contactPhone() == null && current != null
            ? (String) current.get("contact_phone") : input.contactPhone();
        if (contact != null) {
            contact = contact.strip();
            if (contact.isEmpty()) contact = null;
            else if (!contact.matches("[+0-9][0-9 ()-]{2,31}")) throw badRequest("请输入有效的联系电话");
        }
        UUID oldUser = current == null ? null : (UUID) current.get("user_id");
        String oldCard = current == null ? null : (String) current.get("card_no");
        UUID user = input.accountId() == null ? oldUser : input.accountId();
        if (oldUser != null && !oldUser.equals(user)) throw conflict("请先处理该会员已关联账号的门禁授权");
        if (input.accountId() != null || (input.phone() != null && !input.phone().isBlank())) {
            access.requireLinkedAccount(actor, target, input.accountId(), input.phone());
        } else if (user != null) {
            access.lockUser(user);
        }
        access.lockCard(org, card);
        if (current != null && !Objects.equals(current, access.first(
                "SELECT name,user_id,card_no,contact_phone FROM door_member_profiles WHERE id=? AND org_id=? FOR UPDATE", id, org))) {
            throw conflict("会员资料已更新，请刷新后再保存");
        }
        UUID profileId = id == null ? UUID.randomUUID() : id;
        try {
            if (current == null) {
                db.update("INSERT INTO door_member_profiles(id,org_id,gym_id,name,user_id,card_no,contact_phone) VALUES (?,?,?,?,?,?,?)",
                    profileId, org, gym, name, user, card, contact);
            } else {
                db.update("UPDATE door_member_profiles SET name=?,user_id=?,card_no=?,contact_phone=? WHERE id=?",
                    name, user, card, contact, profileId);
            }
        } catch (DuplicateKeyException ex) {
            throw conflict("该账号或卡号已关联本组织的其他会员");
        }
        if (card != null && user == null && access.first(
            "SELECT user_id FROM door_access_card_claims WHERE org_id=? AND card_no=?", org, card) != null) {
            throw conflict("该卡已关联训练账号，请先确认会员关联");
        }
        if (user != null && (!Objects.equals(user, oldUser) || !Objects.equals(card, oldCard))) {
            if (gymOperator && access.first("""
                SELECT 1 FROM door_access_members m JOIN door_access_requests r ON r.id=m.card_id
                WHERE m.org_id=? AND m.user_id=? AND r.card_no IS DISTINCT FROM ?
                """, org, user, card) != null) {
                DoorAccessService.requireOrgOperator(actor, org);
            }
            access.assignMemberCard(org, user, oldCard, card);
        }
        access.record(actor, org, gym, "door.member.save", profileId,
            Map.of("accountLinked", user != null, "cardRecorded", card != null));
        return profile(actor, gym, profileId);
    }
}
