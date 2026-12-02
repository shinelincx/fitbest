ALTER TABLE users ADD COLUMN birth_date date;

CREATE TABLE cm_devices (
    serial_no varchar(100) PRIMARY KEY,
    name varchar(100) NOT NULL,
    key_hash char(64) NOT NULL,
    registered_at timestamptz,
    disabled_at timestamptz
);

ALTER TABLE device_login_requests
    ADD COLUMN cm_device_sn varchar(100) REFERENCES cm_devices(serial_no),
    ADD COLUMN cm_key_hash char(64);

ALTER TABLE user_sessions
    ADD COLUMN cm_device_sn varchar(100) REFERENCES cm_devices(serial_no),
    ADD COLUMN cm_scan_id varchar(32);
CREATE INDEX user_sessions_cm_device_active ON user_sessions (cm_device_sn) WHERE revoked_at IS NULL;

CREATE TABLE cm_members (
    device_sn varchar(100) NOT NULL REFERENCES cm_devices(serial_no),
    cm_uid uuid NOT NULL,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    active boolean NOT NULL DEFAULT true,
    mirror jsonb,
    PRIMARY KEY (device_sn, cm_uid),
    UNIQUE (device_sn, user_id)
);

CREATE TABLE cm_body_measurements (
    id uuid PRIMARY KEY,
    device_sn varchar(100) NOT NULL REFERENCES cm_devices(serial_no),
    info_id varchar(120) NOT NULL,
    cm_uid uuid,
    user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    measured_at timestamptz,
    received_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at timestamptz,
    result_type varchar(20) CHECK (result_type IN ('composition', 'weight_only', 'failed')),
    sex smallint,
    age smallint,
    height_cm numeric,
    weight_kg numeric,
    fat_percentage numeric,
    bmi numeric,
    heart_rate integer,
    device_data jsonb,
    UNIQUE (device_sn, info_id),
    CHECK ((cm_uid IS NOT NULL AND weight_kg IS NOT NULL AND result_type IS NOT NULL AND device_data IS NOT NULL)
        OR deleted_at IS NOT NULL)
);
CREATE INDEX cm_body_measurements_user_history ON cm_body_measurements
    (user_id, (COALESCE(measured_at, received_at)) DESC, id DESC) WHERE deleted_at IS NULL;
CREATE INDEX cm_body_measurements_info_lookup ON cm_body_measurements (info_id);
CREATE INDEX cm_body_measurements_admin_user ON cm_body_measurements (user_id);
CREATE INDEX cm_body_measurements_recent ON cm_body_measurements ((COALESCE(measured_at, received_at)) DESC, id DESC);
