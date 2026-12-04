package com.ifitbest.server.infra.persistence;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

public interface MachineRepo extends JpaRepository<Machine, UUID> {

    List<Machine> findByStatusOrderByCreatedAtAsc(MachineStatus status);

    List<Machine> findByStatusAndGymIdOrderByCreatedAtAsc(MachineStatus status, UUID gymId);

    Optional<Machine> findBySerialNo(String serialNo);

    @org.springframework.data.jpa.repository.Query(value = "SELECT EXISTS(SELECT 1 FROM asset_units WHERE machine_id=:machineId)", nativeQuery = true)
    boolean managedAsset(@org.springframework.data.repository.query.Param("machineId") UUID machineId);

    @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    @org.springframework.data.jpa.repository.Query("select m from Machine m where m.id = :machineId")
    Optional<Machine> findForUpdate(@org.springframework.data.repository.query.Param("machineId") UUID machineId);

    long countByGymId(UUID gymId);
}
