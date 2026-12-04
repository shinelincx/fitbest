ALTER TABLE door_member_profiles ADD COLUMN contact_phone varchar(32);
ALTER TABLE admin_users ADD COLUMN body_summary_viewer boolean NOT NULL DEFAULT false;
ALTER TABLE users
    ADD COLUMN fitness_setup varchar(10) NOT NULL DEFAULT 'legacy'
        CHECK (fitness_setup IN ('legacy','pending','saved','skipped')),
    ADD COLUMN sport_preferences text[] NOT NULL DEFAULT '{}',
    ADD COLUMN habit_sessions integer CHECK (habit_sessions BETWEEN 0 AND 100),
    ADD COLUMN habit_minutes integer CHECK (habit_minutes BETWEEN 0 AND 1440),
    ADD COLUMN weight_entered_at timestamptz;
ALTER TABLE users ALTER COLUMN fitness_setup SET DEFAULT 'pending';

-- 历史自填体重没有独立填写时间，作为尚无已知测量时间时的初始值。
ALTER TABLE cm_body_measurements ADD COLUMN muscle_kg numeric GENERATED ALWAYS AS (
    CASE WHEN jsonb_typeof(device_data->'muscleKg') = 'number'
        THEN CASE WHEN (device_data->>'muscleKg')::numeric > 0 THEN (device_data->>'muscleKg')::numeric END END
) STORED;

CREATE INDEX cm_latest_weight ON cm_body_measurements(user_id, measured_at DESC, received_at DESC, id DESC)
    WHERE deleted_at IS NULL AND measured_at IS NOT NULL AND weight_kg > 0 AND result_type IN ('composition','weight_only');
CREATE INDEX cm_latest_fat ON cm_body_measurements(user_id, measured_at DESC, received_at DESC, id DESC)
    WHERE deleted_at IS NULL AND measured_at IS NOT NULL AND fat_percentage > 0 AND result_type = 'composition';
CREATE INDEX cm_latest_muscle ON cm_body_measurements(user_id, measured_at DESC, received_at DESC, id DESC)
    WHERE deleted_at IS NULL AND measured_at IS NOT NULL AND muscle_kg > 0 AND result_type = 'composition';

-- 不复制体测报告。删除或迟到补传后，各指标的索引直接给出下一条有效值。
CREATE VIEW member_body_summaries AS
SELECT u.id AS user_id, u.height_cm,
    CASE WHEN w.measured_at IS NOT NULL AND
        (u.weight_kg IS NULL OR u.weight_entered_at IS NULL OR w.measured_at >= u.weight_entered_at)
        THEN w.weight_kg ELSE u.weight_kg END AS weight_kg,
    (SELECT r.fat_percentage FROM cm_body_measurements r WHERE r.user_id=u.id AND r.deleted_at IS NULL
        AND r.measured_at IS NOT NULL AND r.result_type='composition' AND r.fat_percentage > 0
        ORDER BY r.measured_at DESC, r.received_at DESC, r.id DESC LIMIT 1) AS fat_percentage,
    (SELECT r.muscle_kg FROM cm_body_measurements r WHERE r.user_id=u.id AND r.deleted_at IS NULL
        AND r.measured_at IS NOT NULL AND r.result_type='composition' AND r.muscle_kg > 0
        ORDER BY r.measured_at DESC, r.received_at DESC, r.id DESC LIMIT 1) AS muscle_kg
FROM users u LEFT JOIN LATERAL (
    SELECT r.measured_at,r.weight_kg FROM cm_body_measurements r WHERE r.user_id=u.id AND r.deleted_at IS NULL
        AND r.measured_at IS NOT NULL AND r.result_type IN ('composition','weight_only') AND r.weight_kg > 0
        ORDER BY r.measured_at DESC, r.received_at DESC, r.id DESC LIMIT 1
) w ON true WHERE u.status='active';
