package com.ifitbest.server.infra.persistence;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

public interface SessionRepo extends JpaRepository<Session, UUID>, JpaSpecificationExecutor<Session> {

    Optional<Session> findByIdempotencyKey(String idempotencyKey);

    @Query("""
        select s from Session s where s.userId = :userId
        and (s.idempotencyKey = :reference or s.id = :id)
        order by case when s.idempotencyKey = :reference then 0 else 1 end
        """)
    List<Session> findOwnedReference(UUID userId, String reference, UUID id, Pageable limit);

    @Query(value = "select exists (select 1 from deleted_session_keys where user_id = :userId and client_key = :key)",
        nativeQuery = true)
    boolean isDeletedKey(UUID userId, String key);

    @Modifying
    @Query(value = """
        delete from deleted_session_keys where user_id = :userId and client_key = :key and not a1_acceptance
        """, nativeQuery = true)
    int allowRestoringKey(UUID userId, String key);

    @Modifying
    @Query(value = """
        insert into deleted_session_keys (user_id, client_key, a1_acceptance)
        values (:userId, :key, :acceptance)
        on conflict (user_id, client_key) do update set a1_acceptance = true where excluded.a1_acceptance
        """, nativeQuery = true)
    void rememberDeletedKey(UUID userId, String key, boolean acceptance);

    @Modifying
    @Query(value = """
        insert into deleted_session_keys (user_id, client_key, a1_acceptance)
        select s.user_id, ref.client_key, bool_or(s.a1_acceptance)
        from sessions s
        cross join lateral (values (s.idempotency_key), (case when s.a1_acceptance then cast(s.id as text) end)) ref(client_key)
        where s.user_id = :userId and ref.client_key is not null and cast(s.machine_type as text) in (:types)
        group by s.user_id, ref.client_key
        on conflict (user_id, client_key) do update set a1_acceptance = true where excluded.a1_acceptance
        """, nativeQuery = true)
    void rememberDeletedCloudKeys(UUID userId, List<String> types);

    @Modifying
    @Query("delete from Session s where s.userId = :userId and s.machineType in :types")
    int deleteAllForUser(UUID userId, List<MachineType> types);

    List<Session> findByUserIdAndA1AcceptanceFalseAndStartedAtGreaterThanEqualOrderByStartedAtDesc(UUID userId, LocalDateTime since);

    List<Session> findByUserIdAndA1AcceptanceFalseOrderByStartedAtDesc(UUID userId, Pageable pageable);

    List<Session> findByUserIdAndGymIdInAndA1AcceptanceFalseOrderByStartedAtDesc(UUID userId, List<UUID> gymIds, Pageable pageable);

    /** 门店范围内本周会话（管理端 byType 汇总用） */
    List<Session> findByGymIdInAndA1AcceptanceFalseAndStartedAtGreaterThanEqual(List<UUID> gymIds, LocalDateTime since);

    List<Session> findByA1AcceptanceFalseAndStartedAtGreaterThanEqual(LocalDateTime since);

    interface DailyCount {
        String getDay();
        long getSessions();
    }

    String DAILY_COUNTS = """
        select to_char(started_at + interval '8 hours', 'YYYY-MM-DD') as day, count(*) as sessions
        from sessions where a1_acceptance = false and started_at >= :since and started_at <= :until
        """;

    @Query(value = DAILY_COUNTS + " group by 1", nativeQuery = true)
    List<DailyCount> countDaily(LocalDateTime since, LocalDateTime until);

    @Query(value = DAILY_COUNTS + " and gym_id in (:gymIds) group by 1", nativeQuery = true)
    List<DailyCount> countDailyInGyms(List<UUID> gymIds, LocalDateTime since, LocalDateTime until);

    List<Session> findByUserId(UUID userId);
}
