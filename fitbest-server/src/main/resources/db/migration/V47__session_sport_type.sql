ALTER TABLE sessions
    ADD COLUMN sport_type_code integer CHECK (sport_type_code BETWEEN 1 AND 7),
    ADD COLUMN target_type integer,
    ADD COLUMN target_value numeric,
    ADD CONSTRAINT session_target_fields CHECK (
        CASE WHEN sport_type_code = 2 THEN
            target_type IS NOT NULL AND target_type BETWEEN 1 AND 3
            AND target_value IS NOT NULL AND target_value > 0
        ELSE target_type IS NULL AND target_value IS NULL END
    );
