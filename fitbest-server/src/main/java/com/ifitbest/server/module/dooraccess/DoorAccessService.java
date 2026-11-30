package com.ifitbest.server.module.dooraccess;

import static com.ifitbest.server.common.error.BizException.badRequest;
import static com.ifitbest.server.common.error.BizException.conflict;
import static com.ifitbest.server.common.error.BizException.forbidden;
import static com.ifitbest.server.common.error.BizException.notFound;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

import com.ifitbest.server.common.auth.JwtCodec;
import com.ifitbest.server.infra.persistence.AdminUser;
import com.ifitbest.server.infra.persistence.AdminUserRepo;
import com.ifitbest.server.module.admin.SystemAudit;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class DoorAccessService {
    static final String REQUEST = """
        r.id, r.kind, r.state, r.created_at, r.reviewed_at,
        CASE WHEN r.card_no IS NOT NULL THEN '••••' || right(r.card_no, 4) END AS card_hint
        """;
    static final String GRANT = """
        SELECT g.id, g.gym_id, s.name AS gym_name, s.org_id, u.nickname, g.allowed, g.state,
               g.expires_at, g.face_state, g.card_state, g.failure
        FROM door_access_grants g JOIN gyms s ON s.id = g.gym_id JOIN users u ON u.id=g.user_id
        """;
    static final String RESET = """
        revision = g.revision + 1, failure = NULL, attempts = 0, next_attempt = now()
        """;

    private final JdbcTemplate db;
    private final AdminUserRepo admins;
    private final SystemAudit audit;
    private final DoorAccessPhotos photos;
    private final DoorAccessCloud cloud;

    DoorAccessService(JdbcTemplate db, AdminUserRepo admins, SystemAudit audit,
                      DoorAccessPhotos photos, DoorAccessCloud cloud) {
        this.db = db;
        this.admins = admins;
        this.audit = audit;
        this.photos = photos;
        this.cloud = cloud;
    }

    Map<String, Object> mine(UUID user) {
        return Map.of("phoneReady", phone(user) != null, "requests", requests(user, null, true),
            "grants", db.queryForList(GRANT + " WHERE g.user_id = ? ORDER BY s.name", user));
    }

    @Transactional
    public UUID submit(UUID user, String kind, String cardNo, byte[] photo, boolean consent) {
        return saveRequest(user, null, kind, cardNo, photo, consent, false);
    }

    @Transactional
    public UUID enroll(JwtCodec.AdminPayload admin, UUID gymId, String phone, String kind,
                       String cardNo, byte[] photo, boolean consent) {
        Map<String, Object> gym = gym(admin, gymId);
        UUID user = findUser(phone);
        UUID org = (UUID) gym.get("org_id");
        UUID request = saveRequest(user, org, kind, cardNo, photo, consent, true);
        record(admin, org, gymId, "door.enroll", request, Map.of("kind", kind, "userId", user));
        return request;
    }

    private UUID saveRequest(UUID user, UUID org, String kind, String cardNo,
                             byte[] photo, boolean consent, boolean approved) {
        lockUser(user);
        if (phone(user) == null) throw badRequest("请先绑定已验证的手机号");
        UUID id = UUID.randomUUID();
        byte[] storedPhoto = null;
        if ("face".equals(kind)) {
            if (!consent || photo == null) throw badRequest("请单独确认人脸处理授权并提供照片");
            storedPhoto = photos.store(photo);
            cardNo = null;
        } else if ("card".equals(kind)) {
            cardNo = cardNo == null ? "" : cardNo.trim().toUpperCase(java.util.Locale.ROOT);
            if (!cardNo.matches("[A-Z0-9]{1,20}") || photo != null) throw badRequest("卡号须为 1 至 20 位字母或数字");
        } else {
            throw badRequest("无效的门禁凭证类型");
        }
        if (!approved && !db.queryForList("""
            SELECT id FROM door_access_requests WHERE user_id = ? AND kind = ? AND state = 'pending'
            """, user, kind).isEmpty()) throw conflict("已有同类申请等待审核");
        var now = OffsetDateTime.now();
        db.update("""
            INSERT INTO door_access_requests(id,user_id,org_id,kind,state,card_no,photo,photo_until,created_at,consent_at,reviewed_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?)
            """, id, user, org, kind, approved ? "approved" : "pending", cardNo, storedPhoto,
            storedPhoto == null ? null : now.plusDays(7), now, storedPhoto == null ? null : now, approved ? now : null);
        return id;
    }

    List<Map<String, Object>> queue(JwtCodec.AdminPayload admin, int offset) {
        platform(admin);
        return db.queryForList("SELECT " + REQUEST + """
            , r.user_id, r.card_no, u.nickname FROM door_access_requests r JOIN users u ON u.id = r.user_id
            WHERE r.state = 'pending' AND u.status = 'active'
            ORDER BY r.created_at, r.id LIMIT 50 OFFSET ?
            """, Math.max(offset, 0));
    }

    @Transactional
    public void review(JwtCodec.AdminPayload admin, UUID id, boolean approve) {
        platform(admin);
        var request = first("SELECT user_id, kind FROM door_access_requests WHERE id = ?", id);
        if (request == null) throw notFound("申请不存在");
        lockUser((UUID) request.get("user_id"));
        int count = db.update("""
            UPDATE door_access_requests SET state=?, reviewed_at=now(),
                photo=CASE WHEN ? THEN photo ELSE NULL END,
                card_no=CASE WHEN ? THEN card_no ELSE NULL END
            WHERE id=? AND state='pending' AND (NOT ? OR kind='card' OR (photo IS NOT NULL AND photo_until>now()))
            """, approve ? "approved" : "rejected", approve, approve, id, approve);
        if (count == 0) throw conflict("申请已处理，请刷新");
        record(admin, UUID.fromString(admin.orgId()), null, approve ? "door.approve" : "door.reject",
            id, Map.of("kind", request.get("kind")));
    }

    byte[] reviewPhoto(JwtCodec.AdminPayload admin, UUID id) {
        platform(admin);
        var photo = first("SELECT photo FROM door_access_requests WHERE id=? AND state='pending' AND kind='face' AND photo_until>now()", id);
        if (photo == null || photo.get("photo") == null) throw notFound("照片不存在");
        return photos.read((byte[]) photo.get("photo"));
    }

    @Transactional
    public Map<String, Object> lookup(JwtCodec.AdminPayload admin, UUID gymId, String phone) {
        Map<String, Object> gym = gym(admin, gymId);
        UUID user = findUser(phone);
        var row = first("SELECT nickname FROM users WHERE id = ?", user);
        UUID org = (UUID) gym.get("org_id");
        record(admin, org, gymId, "door.lookup", user, Map.of());
        return Map.of("userId", user, "nickname", row.get("nickname"), "phoneHint",
            phone.substring(0, 3) + "****" + phone.substring(7),
            "requests", requests(user, org, false), "grants", grants(admin, user));
    }

    private List<Map<String, Object>> requests(UUID user, UUID org, boolean mine) {
        return db.queryForList("SELECT " + REQUEST + """
            FROM door_access_requests r WHERE r.user_id = ?
              AND (? OR (r.state='approved' AND (r.org_id IS NULL OR r.org_id = ?)))
            ORDER BY r.created_at DESC LIMIT 100
            """, user, mine, org);
    }

    List<Map<String, Object>> gyms(JwtCodec.AdminPayload admin) {
        requireOperator(admin);
        return db.queryForList("""
            SELECT id, name, org_id FROM gyms WHERE status='active' AND
                (? = 'super' OR (? = 'org_admin' AND org_id = ?) OR id = ?)
            ORDER BY name
            """, admin.role(), admin.role(), UUID.fromString(admin.orgId()), adminGym(admin)).stream()
            .map(row -> {
                var result = new LinkedHashMap<>(row);
                result.put("configured", cloud.configured((UUID) row.get("id"), (UUID) row.get("org_id")));
                return (Map<String, Object>) result;
            }).toList();
    }

    List<Map<String, Object>> grants(JwtCodec.AdminPayload admin, UUID user) {
        requireOperator(admin);
        return db.queryForList(GRANT + """
            WHERE (?::uuid IS NULL OR g.user_id=?::uuid)
              AND (?='super' OR (?='org_admin' AND s.org_id=?) OR s.id=?)
            ORDER BY g.next_attempt DESC, g.id LIMIT 100
            """, user, user, admin.role(), admin.role(), UUID.fromString(admin.orgId()), adminGym(admin));
    }

    @Transactional
    public void authorize(JwtCodec.AdminPayload admin, UUID user, List<UUID> gymIds,
                          UUID faceId, UUID cardId, LocalDate endDate) {
        requireOperator(admin);
        lockUser(user);
        if (phone(user) == null) throw badRequest("该账号尚未绑定已验证手机号");
        if (gymIds == null || gymIds.isEmpty() || gymIds.size() > 30 || gymIds.stream().anyMatch(Objects::isNull)) {
            throw badRequest("请选择授权门店");
        }
        var selected = gymIds.stream().distinct().map(id -> gym(admin, id)).toList();
        UUID org = (UUID) selected.get(0).get("org_id");
        if (selected.stream().anyMatch(g -> !org.equals(g.get("org_id")))) throw badRequest("请按组织分别授权");
        if (selected.stream().anyMatch(g -> !"active".equals(g.get("status")) || !cloud.configured((UUID) g.get("id"), org))) {
            throw conflict("所选门店尚未配置并确认海康试点设备");
        }
        db.update("INSERT INTO door_access_members(org_id,user_id) VALUES (?,?) ON CONFLICT DO NOTHING", org, user);
        var member = first("SELECT face_id,card_id FROM door_access_members WHERE org_id=? AND user_id=? FOR UPDATE", org, user);
        UUID oldFace = (UUID) member.get("face_id");
        UUID oldCard = (UUID) member.get("card_id");
        UUID face = faceId == null ? oldFace : faceId;
        UUID card = cardId == null ? oldCard : cardId;
        var faceRequest = approved(face, org, user, "face");
        var cardRequest = approved(card, org, user, "card");
        if (faceRequest == null && cardRequest == null) throw badRequest("请至少选择一项已审核凭证");
        if (!Objects.equals(oldFace, face) || !Objects.equals(oldCard, card)) {
            var existing = db.queryForList("""
                SELECT g.gym_id FROM door_access_grants g JOIN gyms s ON s.id=g.gym_id
                WHERE g.user_id=? AND s.org_id=? AND g.allowed
                """, UUID.class, user, org);
            if (!gymIds.containsAll(existing)) throw conflict("凭证变更需明确选择同组织内所有已授权门店");
            if (existing.size() > 1) requireOrgOperator(admin, org);
            if (faceRequest != null && !Objects.equals(face, oldFace) && !Boolean.TRUE.equals(faceRequest.get("has_photo"))) {
                throw conflict("人脸原图已清理，请重新采集");
            }
        }
        if (cardRequest != null) claimCard(org, user, (String) cardRequest.get("card_no"));
        db.update("""
            UPDATE door_access_requests SET org_id=? WHERE user_id=? AND org_id IS NULL AND (id=? OR id=?)
            """, org, user, face, card);
        db.update("UPDATE door_access_members SET face_id=?,card_id=? WHERE org_id=? AND user_id=?", face, card, org, user);
        for (var gym : selected) {
            UUID gymId = (UUID) gym.get("id");
            var expiresAt = endDate == null ? null : endDate.plusDays(1)
                .atStartOfDay(ZoneId.of(gym.get("timezone").toString())).toOffsetDateTime();
            if (expiresAt != null && !expiresAt.isAfter(OffsetDateTime.now())) throw badRequest("结束日期不能早于今天");
            db.update("""
                INSERT INTO door_access_grants AS g(id,user_id,gym_id,allowed,expires_at,face_state,card_state)
                VALUES (?,?,?,true,?,?,?)
                ON CONFLICT (user_id,gym_id) DO UPDATE SET allowed=true, expires_at=excluded.expires_at,
                    state='queued', face_state=excluded.face_state, card_state=excluded.card_state,
                """ + RESET, UUID.randomUUID(), user, gymId, expiresAt,
                face == null ? null : "queued", card == null ? null : "queued");
            record(admin, org, gymId, "door.authorize", user, Map.of());
        }
    }

    private void claimCard(UUID org, UUID user, String cardNo) {
        int claimed = db.update("""
            INSERT INTO door_access_card_claims AS c (org_id,card_no,user_id) VALUES (?,?,?)
            ON CONFLICT (org_id,card_no) DO UPDATE SET touched_at=now() WHERE c.user_id=excluded.user_id
            """, org, cardNo, user);
        if (claimed == 0) throw conflict("该卡号正在被同组织的其他账号使用或撤销");
    }

    @Transactional
    public void revoke(JwtCodec.AdminPayload admin, UUID grantId) {
        var grant = first("SELECT gym_id,user_id FROM door_access_grants WHERE id=?", grantId);
        if (grant == null) throw notFound("门店授权不存在");
        UUID gymId = (UUID) grant.get("gym_id");
        var gym = gym(admin, gymId);
        if (db.update("UPDATE door_access_grants g SET allowed=false,state='revoking'," + RESET
            + " WHERE id=? AND allowed", grantId) != 0) {
            record(admin, (UUID) gym.get("org_id"), gymId, "door.revoke", grantId, Map.of());
        }
    }

    @Transactional
    public void linkPerson(JwtCodec.AdminPayload admin, UUID user, UUID gymId, String person) {
        var gym = gym(admin, gymId);
        UUID org = (UUID) gym.get("org_id");
        requireOrgOperator(admin, org);
        lockUser(user);
        if (person == null || !person.matches("[A-Za-z0-9_:-]{1,64}")) throw badRequest("请输入有效的海康人员编号");
        String phone = phone(user);
        if (phone == null) throw badRequest("该账号尚未绑定已验证手机号");
        if (!cloud.enabled()) throw conflict("海康同步尚未启用");
        db.update("INSERT INTO door_access_members(org_id,user_id) VALUES (?,?) ON CONFLICT DO NOTHING", org, user);
        var member = first("SELECT remote_person FROM door_access_members WHERE org_id=? AND user_id=? FOR UPDATE", org, user);
        if (member.get("remote_person") != null) throw conflict("当前账号已关联海康人员");
        try {
            var site = cloud.site(gymId, org);
            db.update("UPDATE door_access_members SET remote_team=?,remote_person=? WHERE org_id=? AND user_id=?",
                site.authTeamNo(), cloud.confirmPerson(site, phone, person), org, user);
        } catch (DoorAccessCloud.Failure | IllegalStateException e) {
            throw conflict(e.getMessage());
        } catch (DuplicateKeyException duplicate) {
            throw conflict("该海康人员已关联其他训练账号");
        }
        record(admin, org, gymId, "door.linkPerson", user, Map.of());
    }

    @Transactional
    public void removeCredential(JwtCodec.AdminPayload admin, UUID user, UUID gymId, String kind) {
        var gym = gym(admin, gymId);
        UUID org = (UUID) gym.get("org_id");
        requireOrgOperator(admin, org);
        lockUser(user);
        String column = credentialColumn(kind);
        db.update("""
            UPDATE door_access_requests SET state='withdrawn', photo=NULL, photo_until=NULL
            WHERE id IN (SELECT %s FROM door_access_members WHERE org_id=? AND user_id=?)
            """.formatted(column), org, user);
        remove(user, org, kind);
        record(admin, org, gymId, "door.removeCredential", user, Map.of("kind", kind));
    }

    @Transactional
    public void removeFace(UUID user) {
        lockUser(user);
        db.update("""
            UPDATE door_access_requests SET state='withdrawn', photo=NULL, photo_until=NULL
            WHERE user_id=? AND kind='face' AND state IN ('pending','approved')
            """, user);
        remove(user, null, "face");
    }

    @Transactional
    public void withdraw(UUID user, UUID id) {
        lockUser(user);
        if (db.update("""
            UPDATE door_access_requests SET state='withdrawn', photo=NULL, card_no=NULL
            WHERE user_id=? AND id=? AND state='pending'
            """, user, id) == 0) throw notFound("待审核申请不存在");
    }

    @Transactional
    public void accountDeleted(UUID user) {
        db.update("""
            UPDATE door_access_requests SET state='withdrawn',photo=NULL,photo_until=NULL,
                card_no=CASE WHEN state='approved' THEN card_no ELSE NULL END WHERE user_id=?
            """, user);
        remove(user, null, "face");
        remove(user, null, "card");
        db.update("UPDATE door_access_grants g SET allowed=false,state='revoking'," + RESET + " WHERE user_id=? AND allowed", user);
    }

    private void remove(UUID user, UUID org, String kind) {
        String column = credentialColumn(kind);
        db.update("UPDATE door_access_members SET " + column + "=NULL WHERE user_id=? AND (?::uuid IS NULL OR org_id=?)",
            user, org, org);
        db.update("""
            UPDATE door_access_grants g SET %s_state=CASE WHEN g.effective_%s IS NULL THEN NULL ELSE 'revoking' END,
                allowed=g.allowed AND (m.face_id IS NOT NULL OR m.card_id IS NOT NULL),
                state=CASE WHEN g.allowed AND (m.face_id IS NOT NULL OR m.card_id IS NOT NULL)
                           THEN 'queued' ELSE 'revoking' END,
            """.formatted(kind, column) + RESET + """
             FROM gyms s JOIN door_access_members m ON m.org_id=s.org_id
             WHERE g.gym_id=s.id AND g.user_id=m.user_id AND g.user_id=? AND (?::uuid IS NULL OR s.org_id=?)
            """, user, org, org);
    }

    private static String credentialColumn(String kind) {
        if ("face".equals(kind)) return "face_id";
        if ("card".equals(kind)) return "card_id";
        throw badRequest("无效的门禁凭证类型");
    }

    private Map<String, Object> approved(UUID id, UUID org, UUID user, String kind) {
        if (id == null) return null;
        var row = first("""
            SELECT card_no, (photo IS NOT NULL AND photo_until>now()) AS has_photo FROM door_access_requests
            WHERE id=? AND user_id=? AND kind=? AND state='approved' AND (org_id IS NULL OR org_id=?)
            """, id, user, kind, org);
        if (row == null) throw badRequest("所选凭证未获审核或不属于此账号");
        return row;
    }

    private UUID findUser(String phone) {
        if (phone == null || !phone.matches("1[3-9][0-9]{9}")) throw badRequest("请输入完整手机号");
        var row = first("""
            SELECT i.user_id FROM user_identities i JOIN users u ON u.id=i.user_id
            WHERE i.type='phone' AND i.identifier=? AND i.verified_at IS NOT NULL AND u.status='active'
            """, phone);
        if (row == null) throw notFound("未找到绑定此已验证手机号的账号");
        return (UUID) row.get("user_id");
    }

    String phone(UUID user) {
        var row = first("""
            SELECT identifier FROM user_identities WHERE user_id=? AND type='phone'
              AND verified_at IS NOT NULL AND identifier ~ '^1[3-9][0-9]{9}$'
            """, user);
        return row == null ? null : (String) row.get("identifier");
    }

    private void lockUser(UUID user) {
        if (first("SELECT id FROM users WHERE id=? AND status='active' FOR UPDATE", user) == null) {
            throw notFound("有效训练账号不存在");
        }
    }

    Map<String, Object> first(String query, Object... args) {
        return db.queryForList(query, args).stream().findFirst().orElse(null);
    }

    private Map<String, Object> gym(JwtCodec.AdminPayload admin, UUID id) {
        requireOperator(admin);
        var row = first("SELECT id,name,org_id,timezone,status FROM gyms WHERE id=?", id);
        if (row == null || id == null || (!"super".equals(admin.role())
            && !("org_admin".equals(admin.role()) && row.get("org_id").toString().equals(admin.orgId()))
            && !id.equals(adminGym(admin)))) throw notFound("门店不存在或不在管理范围");
        return row;
    }

    private static UUID adminGym(JwtCodec.AdminPayload admin) {
        return admin.gymId() == null ? null : UUID.fromString(admin.gymId());
    }

    private static void requireOperator(JwtCodec.AdminPayload admin) {
        if (!List.of("super", "org_admin", "gym_admin").contains(admin.role())) throw forbidden("无权管理门禁");
    }

    private static void requireOrgOperator(JwtCodec.AdminPayload admin, UUID org) {
        if (!"super".equals(admin.role()) && !("org_admin".equals(admin.role()) && org.toString().equals(admin.orgId()))) {
            throw forbidden("组织管理员负责共用凭证的变更");
        }
    }

    private static void platform(JwtCodec.AdminPayload admin) {
        if (!"super".equals(admin.role())) throw forbidden("无权查看全局门禁申请");
    }

    private void record(JwtCodec.AdminPayload admin, UUID org, UUID gym, String action, UUID target, Map<String, ?> fields) {
        AdminUser actor = admins.findById(UUID.fromString(admin.aid())).orElseThrow();
        audit.record(actor, org, gym, action, "door_access", target.toString(), fields);
    }
}
