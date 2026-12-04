package com.ifitbest.server.module.dooraccess;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.ifitbest.server.common.auth.JwtCodec.AdminPayload;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

@Service
class MembershipExpiry {
    private final JdbcTemplate db;
    private final DoorAccessService access;

    MembershipExpiry(JdbcTemplate db, DoorAccessService access) {
        this.db = db;
        this.access = access;
    }

    @Scheduled(fixedDelayString = "${FITBEST_MEMBERSHIP_REMINDER_MS:60000}",
               initialDelayString = "${FITBEST_MEMBERSHIP_REMINDER_MS:60000}")
    void remind() {
        runAt(OffsetDateTime.now());
    }

    void runAt(OffsetDateTime instant) {
        // One SQL statement claims a node and writes its notification atomically, including across service instances.
        db.update("""
            WITH due AS MATERIALIZED (
                SELECT c.id,c.name,c.ends_on,m.id AS member_id,m.user_id,g.name AS gym_name,
                       c.ends_on - (?::timestamptz AT TIME ZONE g.timezone)::date AS node_days
                FROM membership_cards c JOIN gyms g ON g.id=c.gym_id JOIN door_member_profiles m ON m.id=c.member_id
                WHERE c.state<>'refunded' AND c.ends_on-(?::timestamptz AT TIME ZONE g.timezone)::date IN (30,15,7)
                  AND NOT EXISTS (SELECT 1 FROM membership_expiry_reminders r WHERE r.card_id=c.id
                        AND r.ends_on=c.ends_on AND r.node_days=c.ends_on-(?::timestamptz AT TIME ZONE g.timezone)::date)
                ORDER BY c.id FOR UPDATE OF c,m SKIP LOCKED
            ), claimed AS (
                INSERT INTO membership_expiry_reminders(card_id,ends_on,node_days,member_id,user_id)
                SELECT id,ends_on,node_days,member_id,user_id FROM due ON CONFLICT DO NOTHING
                RETURNING card_id,ends_on,node_days
            )
            INSERT INTO notifications(id,user_id,type,title,body,link,created_at)
            SELECT gen_random_uuid(),d.user_id,'membership','会员卡即将到期',
                   format('%s的%s将于 %s 到期，还剩 %s 天。',d.gym_name,d.name,d.ends_on,d.node_days),
                   '/profile/membership',now() AT TIME ZONE 'UTC'
            FROM due d JOIN claimed k ON k.card_id=d.id AND k.ends_on=d.ends_on AND k.node_days=d.node_days
            WHERE d.user_id IS NOT NULL
            """,instant,instant,instant);
    }

    List<Map<String,Object>> contacts(AdminPayload actor, UUID gym, int offset) {
        access.gym(actor,gym);
        return db.queryForList("""
            SELECT c.id,c.name,c.member_id,m.name AS member_name,m.contact_phone,c.ends_on,
                   min(r.node_days) AS node_days
            FROM membership_cards c JOIN membership_expiry_reminders r ON r.card_id=c.id AND r.ends_on=c.ends_on
            JOIN door_member_profiles m ON m.id=c.member_id AND m.id=r.member_id JOIN gyms g ON g.id=c.gym_id
            WHERE c.gym_id=? AND c.state<>'refunded' AND m.user_id IS NULL AND r.user_id IS NULL
              AND c.ends_on >= (now() AT TIME ZONE g.timezone)::date
            GROUP BY c.id,m.name,m.contact_phone ORDER BY c.ends_on,c.id LIMIT 50 OFFSET ?
            """,gym,Math.max(0,offset));
    }
}
