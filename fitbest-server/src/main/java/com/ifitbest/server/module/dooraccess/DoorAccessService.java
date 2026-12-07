package com.ifitbest.server.module.dooraccess;

import static com.ifitbest.server.common.error.BizException.badRequest;
import static com.ifitbest.server.common.error.BizException.conflict;
import static com.ifitbest.server.common.error.BizException.forbidden;
import static com.ifitbest.server.common.error.BizException.notFound;

import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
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
        r.id, r.org_id, r.kind, r.state, r.created_at, r.reviewed_at,
        CASE WHEN r.card_no IS NOT NULL THEN '••••' || right(r.card_no, 4) END AS card_hint
        """;
    static final String GRANT = """
        SELECT g.id, g.gym_id, s.name AS gym_name, s.org_id, u.nickname, g.allowed, g.state,
               g.device_id, d.name AS device_name,
               g.expires_at, g.face_state, g.card_state, g.failure
        FROM door_access_grants g JOIN gyms s ON s.id = g.gym_id JOIN users u ON u.id=g.user_id
        LEFT JOIN door_access_devices d ON d.id=g.device_id
        """;
    static final String RESET = """
        revision = g.revision + 1, failure = NULL, attempts = 0, next_attempt = now()
        """;

    private static final String ACCOUNT_SCOPE = """
        (? OR EXISTS (
            SELECT 1 FROM gyms visible
            WHERE (visible.id=? OR (? AND visible.org_id=?))
              AND (EXISTS (SELECT 1 FROM door_member_profiles mp WHERE mp.gym_id=visible.id AND mp.user_id=u.id)
                OR EXISTS (SELECT 1 FROM door_access_grants g WHERE g.gym_id=visible.id AND g.user_id=u.id)
                OR EXISTS (SELECT 1 FROM sessions ss WHERE ss.gym_id=visible.id AND ss.user_id=u.id AND NOT ss.a1_acceptance))
        ))
        """;

    private final JdbcTemplate db;
    private final AdminUserRepo admins;
    private final SystemAudit audit;
    private final DoorAccessPhotos photos;
    private final DoorFaceQuality quality;
    private final DoorAccessCloud cloud;

    DoorAccessService(JdbcTemplate db, AdminUserRepo admins, SystemAudit audit,
                      DoorAccessPhotos photos, DoorFaceQuality quality, DoorAccessCloud cloud) {
        this.db = db;
        this.admins = admins;
        this.audit = audit;
        this.photos = photos;
        this.quality = quality;
        this.cloud = cloud;
    }

    UUID currentFace(UUID user) {
        var row = first("""
            SELECT id FROM door_access_requests
            WHERE user_id=? AND kind='face' AND state='approved' AND consent_at IS NOT NULL AND oss_key IS NOT NULL
            """, user);
        return row == null ? null : (UUID) row.get("id");
    }

    record Credentials(UUID face, UUID card) {
        boolean present() { return face != null || card != null; }
    }

    Credentials reservationCredentials(UUID org, UUID user) {
        UUID face = currentFace(user);
        var member = first("""
            SELECT m.face_blocked,f.id AS face,c.id AS card FROM door_access_members m
            LEFT JOIN door_access_requests f ON f.id=m.face_id AND f.state='approved' AND f.consent_at IS NOT NULL
              AND ((f.photo IS NOT NULL AND f.photo_until>now()) OR f.oss_key IS NOT NULL)
            LEFT JOIN door_access_requests c ON c.id=m.card_id AND c.state='approved' AND c.card_no IS NOT NULL
            WHERE m.org_id=? AND m.user_id=?
            """, org, user);
        if (member == null) return new Credentials(face, null);
        UUID chosenFace = Boolean.TRUE.equals(member.get("face_blocked")) ? null :
            face != null ? face : (UUID) member.get("face");
        return new Credentials(chosenFace, (UUID) member.get("card"));
    }

    void attachReservationCredentials(UUID org, UUID user, Credentials credentials) {
        db.update("""
            INSERT INTO door_access_members(org_id,user_id,face_id) VALUES (?,?,?)
            ON CONFLICT(org_id,user_id) DO UPDATE SET face_id=COALESCE(excluded.face_id,door_access_members.face_id)
            """, org, user, credentials.face());
    }

    Map<String, Object> mine(UUID user, UUID org) {
        var requests = org == null ? requests(user, null, true) : db.queryForList("SELECT " + REQUEST + """
            FROM door_access_requests r WHERE r.user_id=? AND r.org_id=?
            ORDER BY r.created_at DESC LIMIT 30
            """, user, org);
        var state = new LinkedHashMap<String, Object>();
        state.put("phoneReady", phone(user) != null);
        state.put("requests", requests);
        state.put("faceId", currentFace(user));
        state.put("cardHints", db.queryForList("""
            SELECT DISTINCT '••••'||right(r.card_no,4) FROM door_access_members m
            JOIN door_access_requests r ON r.id=m.card_id AND r.state='approved' AND r.card_no IS NOT NULL
            WHERE m.user_id=? AND (?::uuid IS NULL OR m.org_id=?) ORDER BY 1
            """, String.class, user, org, org));
        state.put("grants", db.queryForList(GRANT + " WHERE g.user_id=? AND g.reservation_id IS NULL"
                + " AND (?::uuid IS NULL OR s.org_id=?) ORDER BY s.name", user, org, org));
        return state;
    }

    @Transactional
    public UUID saveFace(UUID user, byte[] original, boolean consent) {
        lockUser(user);
        if (phone(user) == null) throw badRequest("请先绑定已验证的手机号");
        if (!consent || original == null) throw badRequest("请确认人脸处理授权并提交照片");
        if (!quality.assess(original).passed()) throw badRequest("照片质量未通过，请重新拍摄正面清晰照");
        UUID id = UUID.randomUUID();
        String stored = photos.storeOriginal(id, original);
        lockMemberRows(user);
        retireFaces(user);
        db.update("""
            INSERT INTO door_access_requests(id,user_id,kind,state,oss_key,consent_at,reviewed_at)
            VALUES (?,?,'face','approved',?,now(),now())
            """, id, user, stored);
        photos.retainOriginal(stored);
        db.update("""
            UPDATE door_access_members SET face_id=? WHERE user_id=? AND NOT face_blocked
            """, id, user);
        db.update("""
            UPDATE door_access_grants g SET face_state='queued',state='queued',
            """ + RESET + """
            FROM gyms s JOIN door_access_members m ON m.org_id=s.org_id
            WHERE g.gym_id=s.id AND g.user_id=m.user_id AND m.user_id=? AND m.face_id=?
              AND (g.expires_at IS NULL OR g.expires_at>now())
              AND g.allowed AND (g.reservation_id IS NULL OR EXISTS (
                  SELECT 1 FROM store_reservations b WHERE b.id=g.reservation_id
                    AND b.state='confirmed' AND b.entered_at IS NULL AND b.ends_at>now()))
            """, user, id);
        return id;
    }

    private void lockMemberRows(UUID user) {
        db.queryForList("SELECT org_id FROM door_access_members WHERE user_id=? ORDER BY org_id FOR UPDATE", user);
    }

    private void retireFaces(UUID user) {
        db.query("""
            UPDATE door_access_requests SET state='withdrawn',photo=NULL,photo_until=NULL
            WHERE user_id=? AND kind='face' AND state IN ('pending','approved')
            RETURNING oss_key
            """, (rs, row) -> rs.getString("oss_key"), user).stream()
            .filter(Objects::nonNull).forEach(photos::scheduleOriginalDeletion);
    }

    @Transactional
    public UUID enrollFace(JwtCodec.AdminPayload actor, UUID gymId, UUID user, byte[] photo, boolean consent) {
        UUID org = (UUID) gym(actor, gymId).get("org_id");
        requireOrgOperator(actor, org);
        lockUser(user);
        if (!"super".equals(actor.role()) && first("""
            SELECT 1 FROM door_member_profiles WHERE org_id=? AND user_id=?
            """, org, user) == null) throw notFound("请先关联本组织会员的 Fitbest 账号");
        if (!"super".equals(actor.role()) && first("""
            SELECT 1 FROM door_access_members WHERE user_id=? AND org_id<>?
            UNION ALL SELECT 1 FROM door_member_profiles WHERE user_id=? AND org_id<>?
            UNION ALL SELECT 1 FROM door_access_requests WHERE user_id=? AND org_id<>? AND kind='face'
              AND state IN ('pending','approved')
            LIMIT 1
            """, user, org, user, org, user, org) != null) throw forbidden("共用人脸请由用户本人或平台管理员更新");
        UUID id = saveFace(user, photo, consent);
        db.update("""
            INSERT INTO door_access_members(org_id,user_id,face_id) VALUES (?,?,?)
            ON CONFLICT(org_id,user_id) DO UPDATE SET face_id=excluded.face_id,face_blocked=false
            """, org, user, id);
        record(actor, org, gymId, "door.enrollFace", id, Map.of("userId", user));
        return id;
    }

    @Transactional
    public UUID enrollCard(JwtCodec.AdminPayload admin, UUID gymId, String phone, String cardNo) {
        UUID org = (UUID) gym(admin, gymId).get("org_id");
        UUID user = findUser(phone);
        lockUser(user);
        return enrollCard(admin, gymId, org, user, cardNo);
    }

    private UUID enrollCard(JwtCodec.AdminPayload admin, UUID gymId, UUID org, UUID user, String cardNo) {
        UUID id = UUID.randomUUID();
        db.update("""
            INSERT INTO door_access_requests(id,user_id,org_id,kind,state,card_no,reviewed_at)
            VALUES (?,?,?,'card','approved',?,now())
            """, id, user, org, cardNumber(cardNo));
        record(admin, org, gymId, "door.enroll", id, Map.of("kind", "card", "userId", user));
        return id;
    }

    private void bindApproved(UUID org, UUID user, UUID request, String kind) {
        String column = credentialColumn(kind);
        var credential = approved(request, org, user, kind);
        db.update("INSERT INTO door_access_members(org_id,user_id) VALUES (?,?) ON CONFLICT DO NOTHING", org, user);
        var member = first("SELECT " + column + " FROM door_access_members WHERE org_id=? AND user_id=? FOR UPDATE", org, user);
        if (member.get(column) != null && !request.equals(member.get(column))) {
            if (!"face".equals(kind) || first("""
                SELECT r.id FROM door_access_requests r JOIN door_access_members m ON m.face_id=r.id
                WHERE m.org_id=? AND m.user_id=? AND
                    ((r.photo IS NOT NULL AND r.photo_until>now()) OR
                     (m.remote_face_id=r.id AND m.remote_face_key IS NOT NULL))
                """, org, user) != null) {
                throw conflict("该账号已有同类门禁凭证，请先按组织凭证变更流程处理");
            }
        }
        if ("card".equals(kind)) claimCard(org, user, (String) credential.get("card_no"));
        db.update("UPDATE door_access_members SET " + column + "=? WHERE org_id=? AND user_id=?", request, org, user);
        db.update("UPDATE door_access_grants g SET " + kind + "_state='queued',state='queued'," + RESET
            + " FROM gyms s WHERE g.gym_id=s.id AND s.org_id=? AND g.user_id=? AND g.allowed", org, user);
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
        var request = first("SELECT user_id, kind, org_id FROM door_access_requests WHERE id = ?", id);
        if (request == null) throw notFound("申请不存在");
        lockUser((UUID) request.get("user_id"));
        int count = db.update("""
            UPDATE door_access_requests SET state=?, reviewed_at=now(),
                photo=CASE WHEN ? THEN photo ELSE NULL END,
                card_no=CASE WHEN ? THEN card_no ELSE NULL END
            WHERE id=? AND state='pending' AND (NOT ? OR kind='card' OR (photo IS NOT NULL AND photo_until>now()))
            """, approve ? "approved" : "rejected", approve, approve, id, approve);
        if (count == 0) throw conflict("申请已处理，请刷新");
        UUID org = (UUID) request.get("org_id");
        if (approve && org != null) bindApproved(org, (UUID) request.get("user_id"), id, (String) request.get("kind"));
        record(admin, org == null ? UUID.fromString(admin.orgId()) : org, null, approve ? "door.approve" : "door.reject",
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
        var credentials = first("""
            SELECT m.face_id IS NOT NULL AS face_bound,
                CASE WHEN r.card_no IS NOT NULL THEN '••••' || right(r.card_no,4) END AS card_hint
            FROM door_access_members m LEFT JOIN door_access_requests r ON r.id=m.card_id
            WHERE m.org_id=? AND m.user_id=?
            """, org, user);
        record(admin, org, gymId, "door.lookup", user, Map.of());
        return Map.of("userId", user, "nickname", row.get("nickname"), "phoneHint",
            phone.substring(0, 3) + "****" + phone.substring(7),
            "requests", requests(user, org, false), "grants", grants(admin, user),
            "credentials", credentials == null ? Map.of("face_bound", false) : credentials);
    }

    List<Map<String, Object>> accountOptions(JwtCodec.AdminPayload actor, UUID gymId, String name, String phone, int offset) {
        var gym = gym(actor, gymId);
        String nickname = name == null ? "" : name.strip();
        String number = phone == null ? "" : phone.strip();
        if (nickname.length() > 64 || (!number.isEmpty() && !number.matches("1[3-9][0-9]{9}"))) {
            throw badRequest("请输入 64 字以内的昵称或完整手机号");
        }
        if (nickname.isEmpty() && number.isEmpty()) return List.of();
        return db.queryForList("""
            SELECT u.id AS "userId",u.nickname,left(i.identifier,3)||'****'||right(i.identifier,4) AS "phoneHint",
                m.face_id IS NOT NULL AS "faceBound",
                CASE WHEN c.card_no IS NOT NULL THEN '••••' || CASE WHEN length(c.card_no)>4 THEN right(c.card_no,4) ELSE '' END
                END AS "cardHint"
            FROM users u JOIN user_identities i ON i.user_id=u.id AND i.type='phone' AND i.verified_at IS NOT NULL
               AND i.identifier ~ '^1[3-9][0-9]{9}$'
            LEFT JOIN door_access_members m ON m.org_id=? AND m.user_id=u.id
            LEFT JOIN door_access_requests c ON c.id=m.card_id AND c.state='approved'
            WHERE u.status='active' AND position(lower(?) in lower(u.nickname))>0
              AND ((?<>'' AND i.identifier=?) OR (?='' AND
            """ + ACCOUNT_SCOPE + """
              ))
            ORDER BY u.nickname,u.id LIMIT 21 OFFSET ?
            """, gym.get("org_id"), nickname, number, number, number, "super".equals(actor.role()), gymId,
            "org_admin".equals(actor.role()), gym.get("org_id"), Math.max(offset, 0));
    }

    void requireLinkedAccount(JwtCodec.AdminPayload actor, Map<String, Object> gym, UUID user, String phone) {
        if (user == null) throw badRequest("请选择训练账号");
        lockUser(user);
        String verified = phone(user);
        if (verified == null) throw conflict("所选账号尚未绑定已验证手机号");
        if (phone != null && !phone.isBlank()) {
            if (!phone.strip().equals(verified)) throw conflict("所选账号的手机号已变更，请重新查找用户");
        } else if (first("SELECT u.id FROM users u WHERE u.id=? AND " + ACCOUNT_SCOPE,
            user, "super".equals(actor.role()), gym.get("id"), "org_admin".equals(actor.role()), gym.get("org_id")) == null) {
            throw notFound("未找到可在此门店关联的账号");
        }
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
        UUID revision = cloud.internalApplication() ? cloud.reservationApplicationRevision() : null;
        return db.queryForList("""
            SELECT id, name, org_id, timezone FROM gyms WHERE status='active' AND
                (? = 'super' OR (? = 'org_admin' AND org_id = ?) OR id = ?)
            ORDER BY name
            """, admin.role(), admin.role(), UUID.fromString(admin.orgId()), adminGym(admin)).stream()
            .map(row -> {
                var result = new LinkedHashMap<>(row);
                result.put("configured", cloud.configured((UUID) row.get("id"), (UUID) row.get("org_id")));
                result.put("devices", db.queryForList("""
                    SELECT d.id,d.name,c.min_lead_minutes FROM door_access_devices d
                    JOIN door_access_teams t ON t.org_id=d.org_id AND t.auth_team_no=d.auth_team_no AND t.enabled
                    LEFT JOIN store_reservation_device_checks c ON c.device_id=d.id AND c.gym_id=d.gym_id
                        AND c.team=t.auth_team_no AND c.timezone=? AND c.app_revision=?
                    WHERE d.gym_id=? AND d.org_id=? AND d.enabled AND d.managed ORDER BY d.name
                    """, row.get("timezone"), revision, row.get("id"), row.get("org_id")));
                return (Map<String, Object>) result;
            }).toList();
    }

    List<Map<String, Object>> grants(JwtCodec.AdminPayload admin, UUID user) {
        requireOperator(admin);
        return db.queryForList(GRANT + """
            WHERE g.reservation_id IS NULL AND (?::uuid IS NULL OR g.user_id=?::uuid)
              AND (?='super' OR (?='org_admin' AND s.org_id=?) OR s.id=?)
            ORDER BY g.next_attempt DESC, g.id LIMIT 100
            """, user, user, admin.role(), admin.role(), UUID.fromString(admin.orgId()), adminGym(admin));
    }

    List<Map<String, Object>> deviceUsers(JwtCodec.AdminPayload admin, UUID gymId, UUID deviceId, int offset) {
        requireOperator(admin);
        return db.queryForList("""
            SELECT g.id, u.nickname, s.name AS gym_name, COALESCE(g.temporary_timezone,s.timezone) AS timezone, d.name AS device_name,
                g.allowed, g.state, g.face_state, g.card_state, g.temporary_from, g.expires_at,
                CASE WHEN g.reservation_id IS NOT NULL THEN 'reservation'
                    WHEN g.temporary_from IS NOT NULL THEN 'window' ELSE 'regular' END AS grant_type,
                CASE WHEN g.card_state IS NOT NULL AND c.card_no IS NOT NULL
                    THEN '••••' || CASE WHEN length(c.card_no)>4 THEN right(c.card_no,4) ELSE '' END END AS card_hint
            FROM door_access_grants g
            JOIN gyms s ON s.id=g.gym_id JOIN users u ON u.id=g.user_id
            LEFT JOIN door_access_devices d ON d.id=g.device_id
            LEFT JOIN door_access_members m ON m.org_id=s.org_id AND m.user_id=g.user_id
            LEFT JOIN door_access_requests c ON c.id=COALESCE(g.effective_card_id,m.card_id)
            WHERE (?='super' OR (?='org_admin' AND s.org_id=?) OR s.id=?)
              AND (?::uuid IS NULL OR g.gym_id=?) AND (?::uuid IS NULL OR g.device_id=?)
            ORDER BY g.allowed DESC, g.next_attempt DESC, g.id LIMIT 21 OFFSET ?
            """, admin.role(), admin.role(), UUID.fromString(admin.orgId()), adminGym(admin),
            gymId, gymId, deviceId, deviceId, Math.max(0, offset));
    }

    @Transactional
    public void addDeviceUser(JwtCodec.AdminPayload admin, UUID gymId, UUID user, String phone,
                              List<UUID> deviceIds, String cardNo, byte[] photo, boolean consent) {
        var target = gym(admin, gymId);
        UUID org = (UUID) target.get("org_id");
        if (deviceIds == null || deviceIds.isEmpty() || deviceIds.size() > 30
            || deviceIds.stream().anyMatch(Objects::isNull)) throw badRequest("请选择门禁设备");
        for (UUID device : deviceIds.stream().distinct().toList()) {
            if (first("SELECT id FROM door_access_devices WHERE id=? AND gym_id=? AND enabled AND managed", device, gymId) == null) {
                throw notFound("设备不存在或不属于所选门店");
            }
        }
        requireLinkedAccount(admin, target, user, phone);
        UUID face = photo == null ? null : enrollFace(admin, gymId, user, photo, consent);
        UUID card = cardNo == null || cardNo.isBlank() ? null : enrollCard(admin, gymId, org, user, cardNo);
        authorize(admin, user, List.of(gymId), deviceIds, face, card, null);
    }

    @Transactional
    public UUID authorizeWindow(JwtCodec.AdminPayload admin, UUID gymId, UUID user, String phone, UUID device,
                                LocalDateTime starts, LocalDateTime ends) {
        var gym = gym(admin, gymId);
        UUID org = (UUID) gym.get("org_id");
        if (user == null || device == null || starts == null || ends == null) throw badRequest("请选择用户、设备和授权时间段");
        if (!"active".equals(gym.get("status"))) throw conflict("所选门店尚未启用");
        requireLinkedAccount(admin, gym, user, phone);

        String timezone = gym.get("timezone").toString();
        var zone = ZoneId.of(timezone);
        var startOffsets = zone.getRules().getValidOffsets(starts);
        var endOffsets = zone.getRules().getValidOffsets(ends);
        if (startOffsets.size() != 1 || endOffsets.size() != 1 || !startOffsets.equals(endOffsets)
            || !ends.isAfter(starts) || Duration.between(starts, ends).compareTo(Duration.ofHours(24)) > 0
            || starts.getSecond() != 0 || ends.getSecond() != 0 || starts.getNano() != 0 || ends.getNano() != 0) {
            throw badRequest("请选择有效的门店本地时间，授权时长最多为 24 小时");
        }
        var start = starts.atOffset(startOffsets.get(0));
        var end = ends.atOffset(endOffsets.get(0));
        var now = OffsetDateTime.now();
        if (!start.isAfter(now)) throw badRequest("授权开始时间须晚于当前时间");

        UUID revision = cloud.reservationApplicationRevision();
        var verified = revision == null || !cloud.internalApplication() ? null : first("""
            SELECT c.min_lead_minutes,d.serial FROM door_access_devices d
            JOIN door_access_teams t ON t.org_id=d.org_id AND t.auth_team_no=d.auth_team_no AND t.enabled
            JOIN store_reservation_device_checks c ON c.device_id=d.id AND c.gym_id=d.gym_id
                AND c.team=t.auth_team_no AND c.timezone=? AND c.app_revision=?
            WHERE d.id=? AND d.gym_id=? AND d.org_id=? AND d.enabled AND d.managed
            FOR SHARE OF d,t
            """, timezone, revision, device, gymId, org);
        if (verified == null) throw conflict("该设备尚未通过时间段授权的实机验证");
        int lead = ((Number) verified.get("min_lead_minutes")).intValue();
        if (start.isBefore(now.plusMinutes(lead))) throw badRequest("请至少提前 " + lead + " 分钟下发授权");
        var credentials = reservationCredentials(org, user);
        if (!credentials.present()) throw conflict("请先为用户录入可用的人脸或关联门禁卡");
        attachReservationCredentials(org, user, credentials);
        UUID id = UUID.randomUUID();
        if (db.update("""
            INSERT INTO door_access_grants(id,user_id,gym_id,device_id,temporary_from,temporary_timezone,expires_at,remote_device,allowed,face_state,card_state)
            VALUES (?,?,?,?,?,?,?,?,true,?,?)
            ON CONFLICT ON CONSTRAINT door_access_grant_target DO NOTHING
            """, id, user, gymId, device, start, timezone, end, verified.get("serial"), credentials.face() == null ? null : "queued",
                credentials.card() == null ? null : "queued") == 0) throw conflict("该用户已有相同开始时间的设备授权");
        record(admin, org, gymId, "door.temporaryAuthorize", id, Map.of("deviceId", device, "userId", user));
        return id;
    }

    @Transactional
    public void authorize(JwtCodec.AdminPayload admin, UUID user, List<UUID> gymIds, List<UUID> deviceIds,
                          UUID faceId, UUID cardId, LocalDate endDate) {
        requireOperator(admin);
        lockUser(user);
        if (phone(user) == null) throw badRequest("该账号尚未绑定已验证手机号");
        boolean explicitDevices = deviceIds != null && !deviceIds.isEmpty();
        if (explicitDevices && (deviceIds.size() > 30 || deviceIds.stream().anyMatch(Objects::isNull))) {
            throw badRequest("请选择有效的门禁设备");
        }
        if (!explicitDevices && (gymIds == null || gymIds.isEmpty() || gymIds.size() > 30 || gymIds.stream().anyMatch(Objects::isNull))) {
            throw badRequest("请选择授权门店");
        }
        List<Map<String, Object>> selected;
        if (explicitDevices) {
            selected = deviceIds.stream().distinct().map(id -> {
                var device = first("SELECT id,gym_id,serial FROM door_access_devices WHERE id=? AND enabled AND managed", id);
                if (device == null) throw notFound("设备不存在或未启用");
                var target = gym(admin, (UUID) device.get("gym_id"));
                try {
                    cloud.site((UUID) target.get("id"), (UUID) target.get("org_id"), id, device.get("serial").toString());
                } catch (IllegalStateException e) {
                    throw conflict("设备尚未关联有权限的海康团队");
                }
                target.put("device_id", id);
                target.put("serial", device.get("serial"));
                return target;
            }).toList();
        } else {
            selected = gymIds.stream().distinct().map(id -> gym(admin, id)).toList();
            for (var gym : selected) {
                if (first("SELECT id FROM door_access_devices WHERE gym_id=? AND enabled AND managed LIMIT 1", gym.get("id")) != null) {
                    throw badRequest("请选择具体门禁设备");
                }
            }
        }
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
        if (face == null) {
            var scope = first("SELECT face_blocked FROM door_access_members WHERE org_id=? AND user_id=?", org, user);
            if (!Boolean.TRUE.equals(scope.get("face_blocked"))) face = currentFace(user);
        }
        UUID card = cardId == null ? oldCard : cardId;
        var faceRequest = approved(face, org, user, "face");
        var cardRequest = approved(card, org, user, "card");
        var profileCard = first("SELECT card_no FROM door_member_profiles WHERE org_id=? AND user_id=? AND card_no IS NOT NULL",
            org, user);
        if (profileCard != null && (cardRequest == null || !Objects.equals(profileCard.get("card_no"), cardRequest.get("card_no")))) {
            throw conflict("请使用会员信息中录入的门禁卡");
        }
        if (faceRequest == null && cardRequest == null) throw badRequest("请至少选择一项已审核凭证");
        if (!Objects.equals(oldFace, face) || !Objects.equals(oldCard, card)) {
            var existing = db.queryForList("""
                SELECT g.gym_id,g.device_id,g.remote_device FROM door_access_grants g JOIN gyms s ON s.id=g.gym_id
                WHERE g.user_id=? AND s.org_id=? AND g.allowed
                """, user, org);
            if (existing.stream().anyMatch(row -> selected.stream().noneMatch(target ->
                row.get("gym_id").equals(target.get("id")) &&
                (Objects.equals(row.get("device_id"), target.get("device_id"))
                 || (row.get("device_id") == null && Objects.equals(row.get("remote_device"), target.get("serial"))))))) {
                throw conflict("凭证变更需明确选择同组织内所有已授权设备");
            }
            if (existing.size() > 1) requireOrgOperator(admin, org);
            if (faceRequest != null && !Objects.equals(face, oldFace) && !Boolean.TRUE.equals(faceRequest.get("has_photo"))) {
                throw conflict("人脸原图已清理，请重新采集");
            }
        }
        if (cardRequest != null) claimCard(org, user, (String) cardRequest.get("card_no"));
        db.update("""
            UPDATE door_access_requests SET org_id=? WHERE user_id=? AND org_id IS NULL AND oss_key IS NULL AND (id=? OR id=?)
            """, org, user, face, card);
        db.update("""
            UPDATE door_access_members SET face_id=?,card_id=?,face_blocked=face_blocked AND ? WHERE org_id=? AND user_id=?
            """, face, card, face == null, org, user);
        for (var gym : selected) {
            UUID gymId = (UUID) gym.get("id");
            UUID deviceId = (UUID) gym.get("device_id");
            if (deviceId != null) db.update("""
                UPDATE door_access_grants old SET device_id=? WHERE old.user_id=? AND old.gym_id=?
                    AND old.device_id IS NULL AND old.remote_device=?
                    AND old.reservation_id IS NULL AND old.temporary_from IS NULL
                    AND NOT EXISTS (SELECT 1 FROM door_access_grants g WHERE g.user_id=old.user_id
                      AND g.gym_id=old.gym_id AND g.device_id=? AND g.reservation_id IS NULL AND g.temporary_from IS NULL)
                """, deviceId, user, gymId, gym.get("serial"), deviceId);
            var expiresAt = endDate == null ? null : endDate.plusDays(1)
                .atStartOfDay(ZoneId.of(gym.get("timezone").toString())).toOffsetDateTime();
            if (expiresAt != null && !expiresAt.isAfter(OffsetDateTime.now())) throw badRequest("结束日期不能早于今天");
            db.update("""
                INSERT INTO door_access_grants AS g(id,user_id,gym_id,device_id,allowed,expires_at,face_state,card_state)
                VALUES (?,?,?,?,true,?,?,?)
                ON CONFLICT ON CONSTRAINT door_access_grant_target DO UPDATE SET allowed=true, expires_at=excluded.expires_at,
                    state='queued', face_state=excluded.face_state, card_state=excluded.card_state,
                """ + RESET, UUID.randomUUID(), user, gymId, deviceId, expiresAt,
                face == null ? null : "queued", card == null ? null : "queued");
            record(admin, org, gymId, "door.authorize", user, deviceId == null ? Map.of() : Map.of("deviceId", deviceId));
        }
    }

    static String cardNumber(String input) {
        String card = input == null ? "" : input.strip().toUpperCase(java.util.Locale.ROOT);
        if (!card.matches("[A-Z0-9]{1,20}") || card.matches("0+")) {
            throw badRequest("卡号须为 1 至 20 位字母或数字，且不能全为零");
        }
        return card;
    }

    void assignMemberCard(UUID org, UUID user, String oldCard, String card) {
        var member = first("""
            SELECT m.card_id,r.card_no FROM door_access_members m LEFT JOIN door_access_requests r ON r.id=m.card_id
            WHERE m.org_id=? AND m.user_id=? FOR UPDATE OF m
            """, org, user);
        String bound = member == null ? null : (String) member.get("card_no");
        if (Objects.equals(card, bound)) return;
        if (card == null) {
            if (Objects.equals(oldCard, bound) && bound != null) {
                remove(user, org, "card");
                retireMemberCard(org, user, member);
            }
            return;
        }
        claimCard(org, user, card);
        UUID id = UUID.randomUUID();
        db.update("""
            INSERT INTO door_access_requests(id,user_id,org_id,kind,state,card_no,reviewed_at)
            VALUES (?,?,?,'card','approved',?,now())
            """, id, user, org, card);
        db.update("""
            INSERT INTO door_access_members(org_id,user_id,card_id) VALUES (?,?,?)
            ON CONFLICT(org_id,user_id) DO UPDATE SET card_id=excluded.card_id
            """, org, user, id);
        retireMemberCard(org, user, member);
        db.update("""
            UPDATE door_access_grants g SET card_state='queued',state='queued',
            """ + RESET + """
            FROM gyms s WHERE g.gym_id=s.id AND s.org_id=? AND g.user_id=? AND g.allowed
              AND (g.expires_at IS NULL OR g.expires_at>now())
            """, org, user);
    }

    private void retireMemberCard(UUID org, UUID user, Map<String, Object> previous) {
        if (previous == null || previous.get("card_id") == null) return;
        db.update("""
            UPDATE door_access_requests SET state='withdrawn' WHERE id=? AND user_id=? AND org_id=?
            """, previous.get("card_id"), user, org);
    }

    void lockCard(UUID org, String card) {
        if (card == null) return;
        db.queryForObject("SELECT pg_advisory_xact_lock(hashtextextended(?::text, 93717))",
            (rs, row) -> Boolean.TRUE, org + ":" + card);
    }

    private void claimCard(UUID org, UUID user, String cardNo) {
        lockCard(org, cardNo);
        if (first("""
            SELECT id FROM door_member_profiles WHERE org_id=? AND card_no=? AND user_id IS DISTINCT FROM ?
            """, org, cardNo, user) != null) throw conflict("该卡号已记录在本组织的其他会员档案");
        int claimed = db.update("""
            INSERT INTO door_access_card_claims AS c (org_id,card_no,user_id) VALUES (?,?,?)
            ON CONFLICT (org_id,card_no) DO UPDATE SET touched_at=now() WHERE c.user_id=excluded.user_id
            """, org, cardNo, user);
        if (claimed == 0) throw conflict("该卡号正在被同组织的其他账号使用或撤销");
    }

    @Transactional
    public void revoke(JwtCodec.AdminPayload admin, UUID grantId) {
        var grant = first("SELECT gym_id,user_id FROM door_access_grants WHERE id=? AND reservation_id IS NULL AND reservation_id IS NULL", grantId);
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
            var site = cloud.organizationSite(gymId, org);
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
        lockMemberRows(user);
        String column = credentialColumn(kind);
        db.update("""
            UPDATE door_access_requests SET state='withdrawn', photo=NULL, photo_until=NULL
            WHERE oss_key IS NULL AND id IN (SELECT %s FROM door_access_members WHERE org_id=? AND user_id=?)
            """.formatted(column), org, user);
        if ("face".equals(kind)) {
            db.update("""
                INSERT INTO door_access_members(org_id,user_id,face_blocked) VALUES (?,?,true)
                ON CONFLICT(org_id,user_id) DO UPDATE SET face_blocked=true
                """, org, user);
        }
        remove(user, org, kind);
        if ("card".equals(kind)) db.update("UPDATE door_member_profiles SET card_no=NULL WHERE org_id=? AND user_id=?", org, user);
        record(admin, org, gymId, "door.removeCredential", user, Map.of("kind", kind));
    }

    @Transactional
    public void removeFace(UUID user) {
        lockUser(user);
        lockMemberRows(user);
        retireFaces(user);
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
        lockMemberRows(user);
        retireFaces(user);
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
            SELECT card_no, (oss_key IS NOT NULL OR (photo IS NOT NULL AND photo_until>now())) AS has_photo FROM door_access_requests
            WHERE id=? AND user_id=? AND kind=? AND state='approved' AND (org_id IS NULL OR org_id=?)
            """, id, user, kind, org);
        if (row == null) throw badRequest("所选凭证未获审核或不属于此账号");
        return row;
    }

    UUID findUser(String phone) {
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

    void lockUser(UUID user) {
        if (first("SELECT id FROM users WHERE id=? AND status='active' FOR UPDATE", user) == null) {
            throw notFound("有效训练账号不存在");
        }
    }

    Map<String, Object> first(String query, Object... args) {
        return db.queryForList(query, args).stream().findFirst().orElse(null);
    }

    Map<String, Object> gym(JwtCodec.AdminPayload admin, UUID id) {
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

    static void requireOrgOperator(JwtCodec.AdminPayload admin, UUID org) {
        if (!"super".equals(admin.role()) && !("org_admin".equals(admin.role()) && org.toString().equals(admin.orgId()))) {
            throw forbidden("组织管理员负责共用凭证的变更");
        }
    }

    private static void platform(JwtCodec.AdminPayload admin) {
        if (!"super".equals(admin.role())) throw forbidden("无权查看全局门禁申请");
    }

    void record(JwtCodec.AdminPayload admin, UUID org, UUID gym, String action, UUID target, Map<String, ?> fields) {
        AdminUser actor = admins.findById(UUID.fromString(admin.aid())).orElseThrow();
        audit.record(actor, org, gym, action, "door_access", target.toString(), fields);
    }
}
