package com.ifitbest.server.infra.persistence;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.Setter;

/** 用户主档（软删除），表 users */
@Getter
@Setter
@Entity
@Table(name = "users")
public class User {

    @Id
    private UUID id;

    @Column(nullable = false)
    private String nickname;

    private String avatar;

    private String gender;

    @Column(name = "birth_year")
    private Integer birthYear;

    @Column(name = "birth_date")
    private LocalDate birthDate;

    @Column(name = "height_cm", precision = 5, scale = 1)
    private BigDecimal heightCm;

    @Column(name = "weight_kg", precision = 5, scale = 1)
    private BigDecimal weightKg;

    private OffsetDateTime heightEnteredAt;

    private OffsetDateTime weightEnteredAt;

    @Column(columnDefinition = "numeric")
    private BigDecimal fatPercentage;

    private OffsetDateTime fatEnteredAt;

    @Column(columnDefinition = "numeric")
    private BigDecimal muscleKg;

    private OffsetDateTime muscleEnteredAt;

    private String fitnessSetup = "pending";

    @Column(columnDefinition = "text[]", nullable = false)
    private String[] sportPreferences = {};

    private Integer habitSessions;
    private Integer habitMinutes;

    @Column(nullable = false)
    private String status = "active";

    @Column(name = "deleted_at")
    private LocalDateTime deletedAt;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt;
}
