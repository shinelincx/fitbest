package com.ifitbest.server.module.challenge;

import java.security.SecureRandom;
import java.sql.Types;
import java.time.Duration;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ifitbest.server.common.error.BizException;
import com.ifitbest.server.common.util.Times;
import com.ifitbest.server.infra.persistence.MachineType;
import com.ifitbest.server.module.session.A1Acceptance;
import com.ifitbest.server.module.challenge.ChallengesController.Draft;

@Service
public class Challenges {
    public enum Kind { goal, race }
    public enum Metric { duration, distance, calories, count }
    public enum Tab { featured, discover, mine, created }
    public enum Status { coming, ongoing, finished }

    private static final int PAGE_SIZE = 20;
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final DefaultRedisScript<Long> CODE_ATTEMPTS = new DefaultRedisScript<>("""
        local count = redis.call('INCR', KEYS[1])
        if count == 1 then redis.call('EXPIRE', KEYS[1], 60) end
        return count
        """, Long.class);
    private static final String ACTIVE_MEMBER = """
        exists (select 1 from challenge_members m
            where m.challenge_id = c.id and m.user_id = :user and m.left_at is null)
        """;
    private static final String ELIGIBLE = """
        s.user_id = m.user_id and s.a1_acceptance = c.acceptance
        and s.duration_sec > 0 and (c.acceptance or s.source <> 'sim')
        and (c.machine_type is null or cast(s.machine_type as text) = c.machine_type)
        and s.started_at >= greatest(c.starts_at, m.joined_at)
        and s.ended_at >= s.started_at and s.ended_at < c.ends_at
        """;

    private record Challenge(UUID id, UUID leader, String title, String description, String kind, String metric,
                             Integer target, String machine, LocalDateTime startsAt, LocalDateTime endsAt,
                             String code, boolean acceptance) {}
    public record Summary(UUID id, UUID leaderId, String title, String description, String kind, String metric,
                          Integer target, String machineType, String startsAt, String endsAt, boolean privateGroup,
                          boolean acceptance, Status status, boolean joined, String code) {}
    public record Standing(UUID userId, String nickname, long score, long rank) {}
    public record Workout(UUID id, String startedAt, String endedAt, int durationSec, int distanceM, int calories) {}

    private static final RowMapper<Challenge> CHALLENGE = (rs, row) -> new Challenge(
        rs.getObject("id", UUID.class), rs.getObject("leader_id", UUID.class), rs.getString("title"),
        rs.getString("description"), rs.getString("kind"), rs.getString("metric"),
        rs.getObject("target", Integer.class), rs.getString("machine_type"),
        rs.getObject("starts_at", LocalDateTime.class), rs.getObject("ends_at", LocalDateTime.class),
        rs.getString("passcode"), rs.getBoolean("acceptance"));

    private final JdbcClient db;
    private final StringRedisTemplate redis;
    private final A1Acceptance acceptance;

    public Challenges(JdbcTemplate jdbc, StringRedisTemplate redis, A1Acceptance acceptance) {
        db = JdbcClient.create(jdbc);
        this.redis = redis;
        this.acceptance = acceptance;
    }

    public Map<String, Object> list(UUID user, Tab tab, Status status, MachineType machine, boolean test, int page) {
        if (test) acceptance.require(user);
        LocalDateTime now = Times.nowUtc();
        String condition = switch (tab) {
            case featured -> "and " + ACTIVE_MEMBER + " and c.ends_at > :recent";
            case discover -> "and c.passcode is null and c.ends_at > :now and not " + ACTIVE_MEMBER;
            case mine -> "and " + ACTIVE_MEMBER;
            case created -> "and c.leader_id = :user";
        };
        String filtered = status == null ? "" : switch (status) {
            case coming -> "and c.starts_at > :now";
            case ongoing -> "and c.starts_at <= :now and c.ends_at > :now";
            case finished -> "and c.ends_at <= :now";
        };
        int size = tab == Tab.featured ? 12 : PAGE_SIZE + 1;
        String sql = """
            select c.*, (%s) as joined from challenges c
            join users u on u.id = c.leader_id and u.status = 'active'
            where c.acceptance = :test and (c.machine_type is null or c.machine_type = :machine)
            %s %s
            order by case when c.ends_at <= :now then 0 when c.starts_at <= :now then 1 else 2 end,
                case when c.ends_at <= :now then c.ends_at end desc,
                c.starts_at, c.id
            limit :size offset :offset
            """.formatted(ACTIVE_MEMBER, condition, filtered);
        var args = db.sql(sql).param("user", user).param("test", test).param("machine", machine.name())
            .param("now", now).param("size", size).param("offset", tab == Tab.featured ? 0 : offset(page));
        if (tab == Tab.featured) args.param("recent", now.minusDays(1));
        List<Summary> items = args.query((rs, row) -> summary(CHALLENGE.mapRow(rs, row), rs.getBoolean("joined"), now)).list();
        boolean more = tab != Tab.featured && items.size() > PAGE_SIZE;
        return Map.of("items", more ? items.subList(0, PAGE_SIZE) : items, "hasMore", more);
    }

    @Transactional
    public Summary create(UUID user, Draft input) {
        if (input.acceptance()) acceptance.require(user);
        LocalDateTime now = Times.nowUtc();
        validate(input, now);
        UUID id = UUID.randomUUID();
        for (int attempt = 0; attempt < 8; attempt++) {
            String code = input.privateGroup() ? String.format(Locale.ROOT, "%06d", RANDOM.nextInt(1_000_000)) : null;
            int inserted = draft(db.sql("""
                insert into challenges (id, leader_id, title, description, kind, metric, target, machine_type,
                    starts_at, ends_at, passcode, acceptance)
                values (:id, :leader, :title, :description, :kind, :metric, :target, :machine,
                    :start, :end, :passcode, :test)
                on conflict (passcode) do nothing
                """), input).param("id", id).param("leader", user)
                .param("passcode", code, Types.VARCHAR).param("test", input.acceptance()).update();
            if (inserted == 0) continue;
            addMember(id, user, now);
            return summary(find(user, id, false), true, now);
        }
        throw BizException.conflict("暂时无法生成通关码，请重试");
    }

    @Transactional
    public Summary update(UUID user, UUID id, Draft input) {
        Challenge c = find(user, id, true);
        requireLeader(c, user);
        LocalDateTime now = Times.nowUtc();
        if (status(c, now) != Status.coming) throw BizException.conflict("挑战已开始，无法修改");
        if ((c.code() != null) != input.privateGroup() || c.acceptance() != input.acceptance()) {
            throw BizException.badRequest("挑战可见性和验收范围不能修改");
        }
        validate(input, now);
        draft(db.sql("""
            update challenges set title=:title, description=:description, kind=:kind, metric=:metric,
                target=:target, machine_type=:machine, starts_at=:start, ends_at=:end where id=:id
            """), input).param("id", id).update();
        return summary(find(user, id, false), true, now);
    }

    @Transactional
    public void delete(UUID user, UUID id) {
        Challenge c = find(user, id, true);
        requireLeader(c, user);
        if (status(c, Times.nowUtc()) != Status.coming && db.sql("""
            select exists(select 1 from challenge_members where challenge_id=:id and user_id<>:user and left_at is null)
            """).param("id", id).param("user", user).query(Boolean.class).single()) {
            throw BizException.conflict("挑战已开始且仍有其他成员");
        }
        db.sql("delete from challenges where id=:id").param("id", id).update();
    }

    @Transactional
    public Summary joinPublic(UUID user, UUID id) {
        Challenge c = find(user, id, true);
        if (c.code() != null) throw BizException.notFound("请输入私人团通关码");
        return join(c, user);
    }

    @Transactional
    public Summary joinByCode(UUID user, String code) {
        Long attempts = redis.execute(CODE_ATTEMPTS, List.of("fitbest:challenge-code:" + user));
        if (attempts != null && attempts > 12) throw new BizException(429, "尝试过于频繁，请稍后再试");
        Challenge c = db.sql("""
            select c.* from challenges c join users u on u.id=c.leader_id and u.status='active'
            where c.passcode=:code and (not c.acceptance or :allowed) for update of c
            """).param("code", code).param("allowed", acceptance.allows(user)).query(CHALLENGE).optional()
            .orElseThrow(() -> BizException.notFound("无效的私人团通关码"));
        return join(c, user);
    }

    @Transactional
    public void remove(UUID actor, UUID id, UUID member) {
        Challenge c = find(actor, id, true);
        if (!actor.equals(member)) requireLeader(c, actor);
        if (member.equals(c.leader())) {
            throw BizException.conflict("团长不能退出或移出自己");
        }
        if (status(c, Times.nowUtc()) == Status.finished) throw BizException.conflict("挑战已结束");
        db.sql("""
            update challenge_members set left_at=:now where challenge_id=:id and user_id=:member and left_at is null
            """).param("now", Times.nowUtc()).param("id", id).param("member", member).update();
    }

    @Transactional(readOnly = true)
    public Map<String, Object> detail(UUID user, UUID id) {
        Challenge c = find(user, id, false);
        boolean joined = isMember(id, user);
        if (!joined && c.code() != null) throw BizException.notFound("找不到挑战");
        List<Standing> leaders = joined ? db.sql("""
            with scores as (
                select m.user_id, u.nickname, coalesce(sum(case c.metric
                    when 'duration' then s.duration_sec when 'distance' then s.distance_m
                    when 'calories' then s.calories when 'count' then 1 end)
                    filter (where s.id is not null), 0) as score
                from challenges c join challenge_members m on m.challenge_id=c.id and m.left_at is null
                join users u on u.id=m.user_id and u.status='active'
                left join sessions s on %s
                where c.id=:id group by m.user_id, u.nickname
            )
            select *, rank() over (order by score desc) as rank from scores order by rank, user_id
            """.formatted(ELIGIBLE)).param("id", id).query((rs, row) -> new Standing(
            rs.getObject("user_id", UUID.class), rs.getString("nickname"), rs.getLong("score"), rs.getLong("rank"))).list()
            : List.of();
        return Map.of("challenge", summary(c, joined, Times.nowUtc()), "standings", leaders);
    }

    @Transactional(readOnly = true)
    public Map<String, Object> workouts(UUID user, UUID id, UUID member, int page) {
        Challenge c = find(user, id, false);
        if (!isMember(c.id(), user)) throw BizException.notFound("找不到挑战成员");
        List<Workout> items = db.sql("""
            select s.id, s.started_at, s.ended_at, s.duration_sec, s.distance_m, s.calories
            from challenges c join challenge_members m on m.challenge_id=c.id and m.left_at is null
            join users u on u.id=m.user_id and u.status='active'
            join sessions s on %s
            where c.id=:id and m.user_id=:member
            order by s.started_at desc, s.id limit :size offset :offset
            """.formatted(ELIGIBLE)).param("id", id).param("member", member)
            .param("size", PAGE_SIZE + 1).param("offset", offset(page)).query((rs, row) -> new Workout(
            rs.getObject("id", UUID.class), utc(rs.getObject("started_at", LocalDateTime.class)),
            utc(rs.getObject("ended_at", LocalDateTime.class)), rs.getInt("duration_sec"), rs.getInt("distance_m"),
            rs.getInt("calories"))).list();
        boolean more = items.size() > PAGE_SIZE;
        return Map.of("items", more ? items.subList(0, PAGE_SIZE) : items, "hasMore", more);
    }

    private Challenge find(UUID user, UUID id, boolean locking) {
        return db.sql("""
            select c.* from challenges c join users u on u.id=c.leader_id and u.status='active'
            where c.id=:id and (not c.acceptance or :allowed)
            and (c.passcode is null or (%s))
            """.formatted(ACTIVE_MEMBER) + (locking ? " for update of c" : "")).param("id", id)
            .param("user", user).param("allowed", acceptance.allows(user))
            .query(CHALLENGE).optional().orElseThrow(() -> BizException.notFound("找不到挑战"));
    }

    private Summary join(Challenge c, UUID user) {
        LocalDateTime now = Times.nowUtc();
        if (!isMember(c.id(), user)) {
            if (status(c, now) == Status.finished) throw BizException.conflict("挑战已结束");
            addMember(c.id(), user, now);
        }
        return summary(c, true, now);
    }

    private void addMember(UUID id, UUID user, LocalDateTime now) {
        db.sql("""
            insert into challenge_members (challenge_id,user_id,joined_at) values (:id,:user,:now)
            on conflict (challenge_id,user_id) do update set joined_at=excluded.joined_at, left_at=null
            where challenge_members.left_at is not null
            """).param("id", id).param("user", user).param("now", now).update();
    }

    private boolean isMember(UUID id, UUID user) {
        return db.sql("""
            select exists(select 1 from challenge_members where challenge_id=:id and user_id=:user and left_at is null)
            """).param("id", id).param("user", user).query(Boolean.class).single();
    }

    private static void requireLeader(Challenge c, UUID user) {
        if (!c.leader().equals(user)) throw BizException.forbidden("只有团长可以管理挑战");
    }

    private static int offset(int page) {
        return (Math.min(10000, Math.max(1, page)) - 1) * PAGE_SIZE;
    }

    private static JdbcClient.StatementSpec draft(JdbcClient.StatementSpec sql, Draft d) {
        return sql.param("title", d.title().strip()).param("description", d.description() == null ? "" : d.description().strip())
            .param("kind", d.kind().name()).param("metric", d.metric().name()).param("target", d.target(), Types.INTEGER)
            .param("machine", d.machineType() == null ? null : d.machineType().name(), Types.VARCHAR)
            .param("start", d.startsAt()).param("end", d.endsAt());
    }

    private static void validate(Draft d, LocalDateTime now) {
        Duration duration = Duration.between(d.startsAt(), d.endsAt());
        if (d.startsAt().isBefore(now) || duration.isZero() || duration.isNegative() || duration.compareTo(Duration.ofDays(366)) > 0) {
            throw BizException.badRequest("请选择有效的未来开始时间和结束时间");
        }
        if ((d.kind() == Kind.goal) != (d.target() != null)) {
            throw BizException.badRequest("目标挑战需要填写有效目标");
        }
    }

    private static Status status(Challenge c, LocalDateTime now) {
        if (!now.isBefore(c.endsAt())) return Status.finished;
        return now.isBefore(c.startsAt()) ? Status.coming : Status.ongoing;
    }

    private static Summary summary(Challenge c, boolean joined, LocalDateTime now) {
        return new Summary(c.id(), c.leader(), c.title(), c.description(), c.kind(), c.metric(), c.target(), c.machine(),
            utc(c.startsAt()), utc(c.endsAt()), c.code() != null, c.acceptance(), status(c, now), joined,
            joined && status(c, now) != Status.finished ? c.code() : null);
    }

    private static String utc(LocalDateTime time) {
        return time.toInstant(ZoneOffset.UTC).toString();
    }
}
