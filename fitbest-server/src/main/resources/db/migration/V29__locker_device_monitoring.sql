ALTER TABLE locker_cabinets
    ADD COLUMN last_poll_at timestamptz,
    ADD COLUMN inventory_at timestamptz,
    ADD COLUMN inventory_error varchar(100),
    ADD COLUMN device_state varchar(100),
    ADD COLUMN device_state_at timestamptz,
    ADD COLUMN device_state_error varchar(100),
    ADD COLUMN lock_state_at timestamptz,
    ADD COLUMN lock_state_error varchar(100),
    ADD COLUMN records_at timestamptz,
    ADD COLUMN records_error varchar(100);

ALTER TABLE locker_compartments
    ADD COLUMN dedicated boolean NOT NULL DEFAULT true,
    ADD COLUMN present boolean NOT NULL DEFAULT true,
    ADD COLUMN vendor_box_id varchar(120),
    ADD COLUMN vendor_box_name varchar(120),
    ADD COLUMN lock_observed_at timestamptz;

UPDATE locker_compartments
SET lock_observed_at = observed_at
WHERE unlocked IS NOT NULL OR door_closed IS NOT NULL;

CREATE TABLE locker_device_records (
    cabinet_id uuid NOT NULL REFERENCES locker_cabinets(id),
    record_id varchar(120) NOT NULL,
    vendor_box_id varchar(120),
    lock_no integer,
    box_name varchar(120),
    kind varchar(50),
    verification varchar(50),
    vendor_user_id varchar(120),
    vendor_user_name varchar(120),
    reported_time varchar(80),
    imported_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (cabinet_id, record_id)
);

CREATE INDEX locker_device_records_imported ON locker_device_records(cabinet_id, imported_at DESC, record_id);

CREATE TABLE locker_device_operations (
    id uuid PRIMARY KEY,
    cabinet_id uuid NOT NULL REFERENCES locker_cabinets(id),
    kind varchar(40) NOT NULL,
    state varchar(20) NOT NULL CHECK (state IN ('pending','acknowledged','rejected','unknown')),
    admin_id uuid NOT NULL REFERENCES admin_users(id),
    lock_numbers varchar(400),
    note varchar(300) NOT NULL,
    started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    expires_at timestamptz NOT NULL,
    completed_at timestamptz,
    vendor_code integer,
    reconciled_at timestamptz,
    reconciled_by uuid REFERENCES admin_users(id),
    reconciliation_note varchar(300)
);

CREATE INDEX locker_device_operations_time ON locker_device_operations(cabinet_id, started_at DESC, id DESC);
