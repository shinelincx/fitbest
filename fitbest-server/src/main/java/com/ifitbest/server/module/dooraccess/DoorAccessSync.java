package com.ifitbest.server.module.dooraccess;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

@Component
class DoorAccessSync {
    private final JdbcTemplate db;
    private final TransactionTemplate transactions;
    private final DoorAccessService access;
    private final DoorAccessCloud cloud;
    private final DoorAccessPhotos photos;

    DoorAccessSync(JdbcTemplate db, TransactionTemplate transactions, DoorAccessService access,
                   DoorAccessCloud cloud, DoorAccessPhotos photos) {
        this.db = db;
        this.transactions = transactions;
        this.access = access;
        this.cloud = cloud;
        this.photos = photos;
    }

    @Scheduled(fixedDelayString = "${FITBEST_DOOR_ACCESS_SYNC_MS:7000}", initialDelayString = "${FITBEST_DOOR_ACCESS_SYNC_MS:7000}")
    public void sync() {
        db.update("UPDATE door_access_grants g SET allowed=false,state='revoking'," + DoorAccessService.RESET
            + " WHERE allowed AND expires_at<=now()");
        if (!cloud.enabled()) return;
        // ponytail: one worker per database. Keep below the device issue API's per-minute limit.
        transactions.executeWithoutResult(tx -> {
            if (!Boolean.TRUE.equals(db.queryForObject("SELECT pg_try_advisory_xact_lock(1161943120)", Boolean.class))) return;
            var job = access.first("""
                SELECT g.id,g.gym_id,g.user_id,s.org_id FROM door_access_grants g JOIN gyms s ON s.id=g.gym_id
                WHERE g.state IN ('queued','syncing','partial','failed','revoking') AND g.next_attempt<=now()
                ORDER BY g.next_attempt,g.id LIMIT 1
                """);
            if (job == null) return;
            UUID grantId = (UUID) job.get("id");
            UUID gym = (UUID) job.get("gym_id");
            UUID org = (UUID) job.get("org_id");
            UUID user = (UUID) job.get("user_id");
            var member = access.first("SELECT * FROM door_access_members WHERE org_id=? AND user_id=? FOR UPDATE", org, user);
            var grant = access.first("SELECT * FROM door_access_grants WHERE id=? AND next_attempt<=now() FOR UPDATE", grantId);
            if (grant == null) return;
            try {
                process(grantId, user, gym, org, grant, member);
            } catch (DoorAccessCloud.Failure e) {
                retry(grantId, grant, e.code == 120524 ? "海康无待下发任务，尚无对应设备确认" : e.getMessage());
            } catch (IllegalStateException e) {
                retry(grantId, grant, e.getMessage());
            }
            var after = access.first("SELECT state,batch_no FROM door_access_grants WHERE id=?", grantId);
            if (after != null && (!Objects.equals(after.get("state"), grant.get("state"))
                    || !Objects.equals(after.get("batch_no"), grant.get("batch_no")))) {
                db.update("""
                    INSERT INTO door_access_activity(id,org_id,gym_id,device_id,user_id,category,action,outcome,reference,target)
                    VALUES (?,?,?,?,?,'delivery',?,?,?,?)
                    """, UUID.randomUUID(), org, gym, grant.get("device_id"), user,
                    Boolean.TRUE.equals(grant.get("allowed")) ? "grant" : "revoke", after.get("state"),
                    after.get("batch_no") != null ? after.get("batch_no") : grant.get("batch_no"), grantId.toString());
            }
        });
    }

    @Scheduled(fixedDelay = 60_000, initialDelay = 60_000)
    void purgeReservationPlans() {
        if (!cloud.enabled()) return;
        transactions.executeWithoutResult(tx -> {
            if (!Boolean.TRUE.equals(db.queryForObject("SELECT pg_try_advisory_xact_lock(1161943120)", Boolean.class))) return;
            var row = access.first("""
                SELECT p.* FROM store_reservation_vendor_plans p
                JOIN door_access_teams t ON t.org_id=p.org_id AND t.auth_team_no=p.team AND t.enabled
                WHERE p.ends_at<now() AND p.cleanup_after<=now() AND NOT EXISTS (
                    SELECT 1 FROM door_access_grants g JOIN gyms s ON s.id=g.gym_id
                    WHERE s.org_id=p.org_id AND g.reservation_plan_id=p.plan_id AND g.state<>'revoked')
                ORDER BY p.ends_at LIMIT 1
                """);
            if (row == null) return;
            try {
                cloud.deleteReservationPlan((UUID) row.get("org_id"), (String) row.get("team"),
                    (String) row.get("plan_id"), (String) row.get("holiday_id"));
                db.update("DELETE FROM store_reservation_vendor_plans WHERE team=? AND plan_id=?", row.get("team"), row.get("plan_id"));
            } catch (DoorAccessCloud.Failure | IllegalStateException e) {
                db.update("UPDATE store_reservation_vendor_plans SET cleanup_after=now()+interval '10 minutes' WHERE team=? AND plan_id=?",
                    row.get("team"), row.get("plan_id"));
            }
        });
    }

    @Scheduled(fixedDelay = 3_600_000)
    public void purgePhotos() {
        db.update("""
            UPDATE door_access_requests SET photo=NULL,photo_until=NULL,
                state=CASE WHEN state='pending' THEN 'withdrawn' ELSE state END
            WHERE photo IS NOT NULL AND photo_until<=now()
            """);
        db.update("""
            DELETE FROM door_access_card_claims c
            WHERE c.touched_at<now()-interval '1 hour' AND NOT EXISTS (
                SELECT 1 FROM door_access_members m JOIN door_access_requests r
                  ON r.id IN (m.card_id,m.remote_card_id)
                WHERE c.org_id=m.org_id AND c.user_id=m.user_id AND c.card_no=r.card_no
              ) AND NOT EXISTS (
                SELECT 1 FROM door_access_grants g JOIN gyms s ON s.id=g.gym_id
                WHERE c.org_id=s.org_id AND c.user_id=g.user_id AND g.state NOT IN ('active','revoked')
              )
            """);
        db.update("""
            UPDATE door_access_requests r SET card_no=NULL WHERE r.state='withdrawn' AND r.card_no IS NOT NULL
              AND NOT EXISTS (
                SELECT 1 FROM door_access_card_claims c WHERE c.org_id=r.org_id AND c.user_id=r.user_id AND c.card_no=r.card_no
              ) AND NOT EXISTS (SELECT 1 FROM door_access_members m WHERE m.remote_card_id=r.id OR m.card_id=r.id)
            """);
    }

    private void process(UUID id, UUID user, UUID gym, UUID org, Map<String, Object> grant, Map<String, Object> member) {
        if (member == null) throw new IllegalStateException("门禁账号映射不存在");
        var site = cloud.site(gym, org, (UUID) grant.get("device_id"), (String) grant.get("remote_device"));
        if (member.get("remote_team") != null && !site.authTeamNo().equals(member.get("remote_team"))) {
            throw new IllegalStateException("海康团队映射已变更，需先处理历史授权");
        }
        if (grant.get("remote_device") != null && !site.deviceSerial().equals(grant.get("remote_device"))) {
            throw new IllegalStateException("门店设备映射已变更，需先处理历史授权");
        }
        boolean allowed = Boolean.TRUE.equals(grant.get("allowed"));
        UUID reservationId = (UUID) grant.get("reservation_id");
        boolean scheduled = scheduled(grant);
        UUID face = allowed && (!scheduled || grant.get("face_state") != null) ? (UUID) member.get("face_id") : null;
        UUID card = allowed && (!scheduled || grant.get("card_state") != null) ? (UUID) member.get("card_id") : null;
        String person = (String) member.get("remote_person");
        String batch = (String) grant.get("batch_no");
        String group = (String) grant.get("remote_group");
        if (batch != null) {
            var rows = cloud.batch(site, batch, person);
            boolean withinWindow = withinIssueWindow(grant);
            if (allowed && rows.isEmpty() && !withinWindow
                && Objects.equals(grant.get("issued_revision"), grant.get("revision"))
                && confirmedReservationInstallation(site, person, grant, member, face, card)) {
                finish(id, true, face, card);
                return;
            }
            if (!allowed && group == null
                && Objects.equals(grant.get("issued_revision"), grant.get("revision"))
                && !proof(rows, 5, 2) && rows.stream().noneMatch(row -> row.status() == 3)
                && confirmedReservationRemoval(site, person, grant, member)) {
                finish(id, false, null, null);
                return;
            }
            poll(id, grant, member, face, card, rows, withinWindow);
            return;
        }
        if (person == null && !allowed) {
            finish(id, false, null, null);
            return;
        }
        if (person == null) {
            String phone = access.phone(user);
            if (phone == null) throw new IllegalStateException("用户尚未绑定已验证手机号");
            var profile = access.first("SELECT nickname FROM users WHERE id=?", user);
            person = cloud.person(site, user, (String) profile.get("nickname"), phone);
            db.update("UPDATE door_access_members SET remote_team=?,remote_person=? WHERE org_id=? AND user_id=?",
                site.authTeamNo(), person, org, user);
        }
        db.update("UPDATE door_access_grants SET remote_device=? WHERE id=?", site.deviceSerial(), id);
        UUID pendingFaceGrant = face != null && !face.equals(grant.get("effective_face_id")) ? id : null;
        boolean changed;
        if (!allowed && scheduled) {
            // Revocation must proceed if a requested credential cannot be uploaded.
            changed = (member.get("face_id") == null && prepareReservationCredential(site, person, org, user, member, "face", 3, null))
                | (member.get("card_id") == null && prepareReservationCredential(site, person, org, user, member, "card", 1, null));
        } else if (!scheduled) {
            changed = syncCredential(site, person, org, user, member, "face", 3, pendingFaceGrant)
                | syncCredential(site, person, org, user, member, "card", 1, null);
        } else {
            changed = (face != null || member.get("face_id") == null)
                && prepareReservationCredential(site, person, org, user, member, "face", 3, pendingFaceGrant);
            changed |= (card != null || member.get("card_id") == null)
                && prepareReservationCredential(site, person, org, user, member, "card", 1, null);
            var remote = access.first("SELECT remote_face_id,remote_card_id,remote_face_key,remote_card_key "
                + "FROM door_access_members WHERE org_id=? AND user_id=?", org, user);
            boolean faceReady = face != null && face.equals(remote.get("remote_face_id")) && remote.get("remote_face_key") != null;
            boolean cardReady = card != null && card.equals(remote.get("remote_card_id")) && remote.get("remote_card_key") != null;
            if (!faceReady && !cardReady) throw new IllegalStateException("海康尚未准备好可用的通行凭证");
        }
        if (allowed) {
            if (group == null) {
                if (!scheduled) group = cloud.group(site, id, person);
                else {
                    var booking = reservationId == null
                        ? access.first("""
                            SELECT temporary_from AS opens_at,expires_at AS ends_at,temporary_timezone AS timezone
                            FROM door_access_grants WHERE id=?
                            """, id)
                        : access.first("SELECT opens_at,ends_at,timezone FROM store_reservations WHERE id=?", reservationId);
                    if (booking == null) throw new IllegalStateException("门禁授权缺少时间段");
                    var zone = java.time.ZoneId.of((String) booking.get("timezone"));
                    var opens = StoreReservations.time(booking, "opens_at").atZoneSameInstant(zone).toLocalDateTime();
                    var ends = StoreReservations.time(booking, "ends_at").atZoneSameInstant(zone).toLocalDateTime();
                    var plan = cloud.reservationPlan(site, opens, ends);
                    db.update("""
                        INSERT INTO store_reservation_vendor_plans(org_id,team,plan_id,holiday_id,ends_at)
                        VALUES(?,?,?,?,?) ON CONFLICT(team,plan_id) DO UPDATE
                        SET ends_at=GREATEST(store_reservation_vendor_plans.ends_at,excluded.ends_at)
                        """, org, site.authTeamNo(), plan.id(), plan.holidayId(), booking.get("ends_at"));
                    db.update("UPDATE door_access_grants SET reservation_plan_id=? WHERE id=?", plan.id(), id);
                    group = cloud.group(site, id, person, plan.id());
                }
                db.update("UPDATE door_access_grants SET remote_group=? WHERE id=?", group, id);
                changed = true;
            }
            if (!changed && confirmed(grant, true, face, card)) {
                finish(id, true, face, card);
                return;
            }
        } else {
            if (group == null && (grant.get("attempted_at") != null || scheduled)) group = cloud.findGroup(site, id);
            if (group != null) {
                cloud.deleteGroup(site, group);
                db.update("UPDATE door_access_grants SET remote_group=NULL WHERE id=?", id);
            }
            if (group == null && confirmed(grant, false, null, null) && grant.get("attempted_at") == null
                && !credentialRemovalPending(memberCredentials(org, user))) {
                finish(id, false, null, null);
                return;
            }
        }
        db.update("UPDATE door_access_grants SET attempted_at=now() WHERE id=?", id);
        try {
            batch = cloud.issue(site);
        } catch (DoorAccessCloud.Failure e) {
            if (e.code == 120524 && !allowed && scheduled
                && confirmedReservationRemoval(site, person, grant, memberCredentials(org, user))) {
                finish(id, false, null, null);
                return;
            }
            if (e.code == 120524 && allowed && (!scheduled
                ? face != null && (card == null || card.equals(grant.get("effective_card_id")))
                    && recordedFaceInstalled(site, person, member, face)
                : confirmedReservationInstallation(site, person, grant, member, face, card))) {
                finish(id, true, face, card);
                return;
            }
            throw e;
        }
        db.update("""
            UPDATE door_access_grants SET state=?,batch_no=?,issued_revision=revision,
                next_attempt=now()+interval '7 seconds',failure=NULL WHERE id=?
            """, allowed ? "syncing" : "revoking", batch, id);
    }

    private boolean recordedFaceInstalled(DoorAccessCloud.Site site, String person, Map<String, Object> member, UUID face) {
        String photo = recordedFaceUrl(site, person, member, face);
        return photo != null && cloud.faceInstalled(site, person, photo);
    }

    private String recordedFaceUrl(DoorAccessCloud.Site site, String person, Map<String, Object> member, UUID face) {
        String key = (String) member.get("remote_face_key");
        if (key == null || !face.equals(member.get("remote_face_id"))) return null;
        return cloud.credentials(site, person).stream()
            .filter(row -> row.path("type").asInt() == 3 && key.equals(row.path("id").asText()))
            .map(row -> row.path("content").asText())
            .filter(photo -> photos.isShare(face, photo))
            .findFirst().orElse(null);
    }

    private static boolean scheduled(Map<String, Object> grant) {
        return grant.get("reservation_id") != null || grant.get("temporary_from") != null;
    }

    private boolean confirmedReservationInstallation(DoorAccessCloud.Site site, String person, Map<String, Object> grant,
                                                      Map<String, Object> member, UUID face, UUID card) {
        String plan = (String) grant.get("reservation_plan_id");
        if (!scheduled(grant) || grant.get("remote_group") == null || plan == null
            || (face == null && card == null) || (face == null && grant.get("effective_face_id") != null)
            || (card == null && grant.get("effective_card_id") != null)) return false;
        try {
            var installed = cloud.installedReservationPermission(site, person, plan);
            if (installed == null) return false;
            if (card != null) {
                if (!card.equals(member.get("remote_card_id")) || member.get("remote_card_key") == null) return false;
                var request = access.first("""
                    SELECT card_no FROM door_access_requests WHERE id=? AND user_id=? AND org_id=? AND state='approved'
                    """, card, grant.get("user_id"), site.orgId());
                if (request == null || !installedCredential(installed.path("cardVO"), (String) request.get("card_no"))) return false;
            }
            return face == null || installedCredential(installed.path("faceVO"), recordedFaceUrl(site, person, member, face));
        } catch (DoorAccessCloud.Failure | IllegalStateException e) {
            return false;
        }
    }

    private static boolean installedCredential(JsonNode credential, String expected) {
        return expected != null && credential.path("infoStatus").asInt() == 2
            && credential.path("isSending").isBoolean() && !credential.path("isSending").asBoolean()
            && expected.equals(credential.path("dataTypeDetail").asText());
    }

    private boolean prepareReservationCredential(DoorAccessCloud.Site site, String person, UUID org, UUID user,
                                                 Map<String, Object> member, String kind, int type, UUID pendingFaceGrant) {
        try {
            return syncCredential(site, person, org, user, member, kind, type, pendingFaceGrant);
        } catch (DoorAccessCloud.Failure | IllegalStateException e) {
            // The other credential can still be prepared. The batch reports which method reached the device.
            return false;
        }
    }

    private boolean syncCredential(DoorAccessCloud.Site site, String person, UUID org, UUID user,
                                   Map<String, Object> member, String kind, int type, UUID pendingFaceGrant) {
        UUID desired = (UUID) member.get(kind + "_id");
        UUID previous = (UUID) member.get("remote_" + kind + "_id");
        String previousKey = (String) member.get("remote_" + kind + "_key");
        boolean recorded = Objects.equals(previous, desired) && previousKey != null;
        if ((desired == null && previous == null) || (recorded && pendingFaceGrant == null)) return false;
        List<JsonNode> list = cloud.credentials(site, person);
        if (recorded) {
            String ownedKey = previousKey;
            boolean expired = list.stream().anyMatch(row -> row.path("type").asInt() == type
                && row.path("id").asText().equals(ownedKey) && photos.expiredShare(desired, row.path("content").asText()));
            // An unsuccessful vendor receipt can arrive after the terminal has installed the face.
            if (!expired) return false;
            if (!photos.hasOriginal(desired) && (Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS (
                    SELECT 1 FROM door_access_grants g JOIN gyms s ON s.id=g.gym_id
                    WHERE s.org_id=? AND g.user_id=? AND (g.effective_face_id=?
                        OR ((g.allowed OR g.effective_allowed) AND (g.remote_group IS NOT NULL OR g.attempted_at IS NOT NULL)))
                )
                """, Boolean.class, org, user, desired)) || cloud.findGroup(site, pendingFaceGrant) != null)) return false;
        }
        if (previous != null && previousKey == null && !Objects.equals(previous, desired)) {
            var oldRequest = access.first("SELECT card_no FROM door_access_requests WHERE id=?", previous);
            previousKey = credentialKey(list, type, kind, previous,
                oldRequest == null ? "" : Objects.toString(oldRequest.get("card_no"), ""));
        }
        String actualKey = null;
        if (desired != null) {
            String content;
            if ("face".equals(kind)) {
                var row = access.first("""
                    SELECT id FROM door_access_requests WHERE id=? AND state='approved' AND consent_at IS NOT NULL
                      AND (oss_key IS NOT NULL OR (photo IS NOT NULL AND photo_until>now()))
                    """, desired);
                if (row == null) throw new IllegalStateException("待下发的人脸原图已清理，请重新采集");
                content = photos.share(desired);
            } else {
                var row = access.first("SELECT card_no FROM door_access_requests WHERE id=? AND state='approved'", desired);
                if (row == null || row.get("card_no") == null) throw new IllegalStateException("待下发的卡号已移除");
                content = row.get("card_no").toString();
            }
            // A recorded, expired face must be replaced even though the URL still identifies this request.
            if (!recorded) actualKey = credentialKey(list, type, kind, desired, content);
            if (actualKey == null) {
                String oldKey = previousKey;
                if ("face".equals(kind) && list.stream().anyMatch(row ->
                    row.path("type").asInt() == type && !row.path("id").asText().equals(oldKey))) {
                    throw new IllegalStateException("海康人员已绑定其他人脸，需先核对归属");
                }
                if ("face".equals(kind) && previousKey != null) {
                    cloud.deleteCredential(site, previousKey);
                    previousKey = null;
                }
                if (previousKey == null) remember(org, user, kind, desired, null);
                cloud.addCredential(site, person, type, content);
                actualKey = credentialKey(cloud.credentials(site, person), type, kind, desired, content);
                if (actualKey == null) throw new IllegalStateException("海康凭证尚未返回可核对的记录");
            }
        }
        if (previousKey != null && !previousKey.equals(actualKey)) cloud.deleteCredential(site, previousKey);
        remember(org, user, kind, desired, actualKey);
        return true;
    }

    private void remember(UUID org, UUID user, String kind, UUID desired, String actualKey) {
        db.update("UPDATE door_access_members SET remote_" + kind + "_id=?,remote_" + kind + "_key=? WHERE org_id=? AND user_id=?",
            desired, actualKey, org, user);
    }

    private static String credentialKey(List<JsonNode> list, int type, String kind, UUID request, String content) {
        return list.stream().filter(row -> row.path("type").asInt() == type)
            .filter(row -> {
                String value = row.path("content").asText();
                return "face".equals(kind) ? value.contains("/api/v1/door-access/photo/" + request + "?") : value.equals(content);
            }).map(row -> DoorAccessCloud.requireNumericId(row.path("id"))).findFirst().orElse(null);
    }

    private static boolean withinIssueWindow(Map<String, Object> grant) {
        Object time = grant.get("attempted_at");
        Instant attempted = time instanceof OffsetDateTime offset ? offset.toInstant() : ((Timestamp) time).toInstant();
        return attempted.isAfter(Instant.now().minusSeconds(180));
    }

    private boolean confirmedReservationRemoval(DoorAccessCloud.Site site, String person, Map<String, Object> grant,
                                                 Map<String, Object> member) {
        String plan = (String) grant.get("reservation_plan_id");
        if (!scheduled(grant) || plan == null || credentialRemovalPending(member)
            || (grant.get("effective_face_id") != null && member.get("face_id") == null)
            || (grant.get("effective_card_id") != null && member.get("card_id") == null)) return false;
        try {
            return cloud.reservationPlanRemoved(site, person, plan);
        } catch (DoorAccessCloud.Failure | IllegalStateException e) {
            return false;
        }
    }

    private Map<String, Object> memberCredentials(UUID org, UUID user) {
        return access.first("""
            SELECT face_id,card_id,remote_face_id,remote_card_id
            FROM door_access_members WHERE org_id=? AND user_id=?
            """, org, user);
    }

    private static boolean credentialRemovalPending(Map<String, Object> member) {
        return (member.get("face_id") == null && member.get("remote_face_id") != null)
            || (member.get("card_id") == null && member.get("remote_card_id") != null);
    }

    private void poll(UUID id, Map<String, Object> grant, Map<String, Object> member, UUID face, UUID card, List<DoorAccessCloud.Result> rows,
                      boolean withinWindow) {
        boolean outdated = !Objects.equals(grant.get("issued_revision"), grant.get("revision"));
        boolean allowed = Boolean.TRUE.equals(grant.get("allowed"));
        boolean scheduled = scheduled(grant);
        if ((!scheduled || !allowed) && (rows.isEmpty() || rows.stream().anyMatch(r -> r.status() == 3)) && withinWindow) {
            db.update("UPDATE door_access_grants SET next_attempt=now()+interval '7 seconds' WHERE id=?", id);
            return;
        }
        if (outdated) {
            db.update("UPDATE door_access_grants SET batch_no=NULL,state=?,next_attempt=now() WHERE id=?",
                allowed ? "queued" : "revoking", id);
            return;
        }
        if (!allowed) {
            if (!credentialRemovalPending(member) && (proof(rows, 5, 2) || (
                revokeProof(rows, 1, grant.get("effective_face_id")) && revokeProof(rows, 2, grant.get("effective_card_id"))
                && (proof(rows, 1, 2) || proof(rows, 2, 2))))) {
                finish(id, false, null, null);
            } else {
                db.update("UPDATE door_access_grants SET batch_no=NULL WHERE id=?", id);
                retry(id, grant, "设备尚未确认撤销");
            }
            return;
        }
        UUID effectiveFace = (UUID) grant.get("effective_face_id");
        UUID effectiveCard = (UUID) grant.get("effective_card_id");
        boolean faceOk = credentialProof(rows, 1, face, effectiveFace, grant);
        boolean cardOk = credentialProof(rows, 2, card, effectiveCard, grant);
        if (faceOk && cardOk && (face != null || card != null)) {
            finish(id, true, face, card);
            return;
        }
        if (withinWindow && (rows.stream().noneMatch(r -> r.status() == 2)
            || (scheduled && rows.stream().anyMatch(r -> r.status() == 3)))) {
            if (scheduled && ((face != null && faceOk) || (card != null && cardOk))) {
                db.update("""
                    UPDATE door_access_grants SET effective_face_id=?,effective_card_id=?,face_state=?,card_state=?,
                        state='partial',next_attempt=now()+interval '7 seconds' WHERE id=?
                    """, faceOk ? face : effectiveFace, cardOk ? card : effectiveCard,
                    face == null ? null : faceOk ? "active" : "syncing",
                    card == null ? null : cardOk ? "active" : "syncing", id);
            } else {
                db.update("UPDATE door_access_grants SET next_attempt=now()+interval '7 seconds' WHERE id=?", id);
            }
            return;
        }
        db.update("""
            UPDATE door_access_grants SET effective_face_id=?,effective_card_id=?,face_state=?,card_state=?,
                state=?,batch_no=NULL,failure='部分凭证未获设备确认',attempts=attempts+1,
                next_attempt=now()+interval '2 minutes' WHERE id=?
            """, faceOk ? face : effectiveFace, cardOk ? card : effectiveCard,
            shown(face, faceOk), shown(card, cardOk),
            (faceOk && face != null) || (cardOk && card != null) ? "partial" : "failed", id);
    }

    private static String shown(UUID desired, boolean ok) {
        return desired == null ? (ok ? null : "revoking") : (ok ? "active" : "failed");
    }

    private static boolean credentialProof(List<DoorAccessCloud.Result> rows, int type, UUID desired, UUID last,
                                           Map<String, Object> grant) {
        if (desired == null) return last == null || proof(rows, type, 2);
        if (proof(rows, type, 1)) return true;
        return desired.equals(last) && rows.stream().noneMatch(r -> r.type() == type && r.status() != 1)
            && (Boolean.TRUE.equals(grant.get("effective_allowed")) || !rows.isEmpty());
    }

    private static boolean revokeProof(List<DoorAccessCloud.Result> rows, int type, Object last) {
        return last == null || proof(rows, type, 2);
    }

    private static boolean proof(List<DoorAccessCloud.Result> rows, int type, int operation) {
        return rows.stream().anyMatch(r -> r.type() == type && r.operation() == operation && r.status() == 1)
            && rows.stream().noneMatch(r -> r.type() == type && r.operation() == operation && r.status() != 1);
    }

    private static boolean confirmed(Map<String, Object> grant, boolean allowed, UUID face, UUID card) {
        return Boolean.valueOf(allowed).equals(grant.get("effective_allowed"))
            && Objects.equals(face, grant.get("effective_face_id")) && Objects.equals(card, grant.get("effective_card_id"));
    }

    private void finish(UUID id, boolean allowed, UUID face, UUID card) {
        db.update("""
            UPDATE door_access_grants SET state=?,effective_allowed=?,effective_face_id=?,effective_card_id=?,
                face_state=?,card_state=?,batch_no=NULL,failure=NULL,attempts=0,attempted_at=NULL WHERE id=?
            """, allowed ? "active" : "revoked", allowed, face, card,
            face == null ? null : "active", card == null ? null : "active", id);
    }

    private void retry(UUID id, Map<String, Object> grant, String message) {
        int attempts = (Integer) grant.get("attempts");
        db.update("""
            UPDATE door_access_grants SET state=?,failure=?,attempts=attempts+1,
                next_attempt=now()+make_interval(secs => ?) WHERE id=?
            """, Boolean.TRUE.equals(grant.get("allowed")) ? "failed" : "revoking",
            message, Math.min(900, 15 * (1 << Math.min(attempts, 6))), id);
    }
}
