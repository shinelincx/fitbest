package com.ifitbest.server.module.dooraccess;

import static com.ifitbest.server.common.error.BizException.conflict;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.dao.CannotAcquireLockException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ReservationCardChanges {
    private final JdbcTemplate db;
    private final StoreReservations reservations;

    public ReservationCardChanges(JdbcTemplate db, StoreReservations reservations) {
        this.db = db;
        this.reservations = reservations;
    }

    private static final String IMPACT = """
        SELECT s.*,g.name AS gym_name FROM membership_reservations h
        JOIN store_reservations s ON s.id=h.booking_id JOIN gyms g ON g.id=s.gym_id
        WHERE h.card_id=? AND h.state='held' AND s.state<>'cancelled' ORDER BY s.id
        """;

    public List<Map<String,Object>> impact(UUID cardId) {
        return db.queryForList(IMPACT,cardId);
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void notifyAffected(UUID cardId) {
        for (var booking : impact(cardId)) {
            ReservationBilling.notify(db, (UUID)booking.get("user_id"), (UUID)booking.get("id"),
                "预约用卡变更", booking.get("gym_name") + "的预约用卡正在办理变更，请在预约记录中换卡或取消。");
        }
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void prepareApproval(UUID cardId) {
        List<Map<String,Object>> rows;
        try {
            rows = db.queryForList(IMPACT + " FOR UPDATE OF s NOWAIT",cardId);
        } catch (CannotAcquireLockException ex) {
            throw conflict("预约正在办理入场或换卡，请刷新后再审批");
        }
        for (var booking : rows) {
            if (!StoreReservations.time(booking,"opens_at").isAfter(java.time.OffsetDateTime.now())) {
                throw conflict("此卡存在入场待核实的预约，请先核实、结算或释放预占");
            }
            reservations.finishCancellation(booking,"原预约用卡已变更，未在生效前更换用卡");
        }
    }
}
