CREATE TABLE store_reservation_device_checks (
    device_id uuid PRIMARY KEY REFERENCES door_access_devices(id),
    evidence text NOT NULL,
    min_lead_minutes integer NOT NULL CHECK (min_lead_minutes BETWEEN 1 AND 1440),
    early_entry_verified boolean NOT NULL DEFAULT false,
    team varchar(64) NOT NULL,
    timezone text NOT NULL,
    gym_id uuid NOT NULL REFERENCES gyms(id),
    app_revision uuid NOT NULL,
    verified_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE store_reservation_rules (
    gym_id uuid PRIMARY KEY REFERENCES gyms(id),
    device_id uuid REFERENCES door_access_devices(id),
    enabled boolean NOT NULL DEFAULT false,
    days_ahead integer NOT NULL DEFAULT 7 CHECK (days_ahead BETWEEN 1 AND 31),
    cutoff_minutes integer CHECK (cutoff_minutes BETWEEN 0 AND 1440),
    early_minutes integer NOT NULL DEFAULT 0 CHECK (early_minutes BETWEEN 0 AND 120),
    weekly jsonb NOT NULL DEFAULT '[]',
    exceptions jsonb NOT NULL DEFAULT '[]',
    CHECK (NOT enabled OR (device_id IS NOT NULL AND cutoff_minutes IS NOT NULL))
);

CREATE TABLE store_reservations (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id),
    gym_id uuid NOT NULL REFERENCES gyms(id),
    device_id uuid NOT NULL REFERENCES door_access_devices(id),
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL,
    opens_at timestamptz NOT NULL,
    timezone text NOT NULL,
    cutoff_minutes integer NOT NULL,
    state text NOT NULL DEFAULT 'confirmed' CHECK (state IN ('confirmed','cancel_pending','cancelled')),
    entered_at timestamptz,
    entry_reference text,
    cancellation_requested_at timestamptz,
    cancelled_at timestamptz,
    cancel_reason text,
    notified_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (opens_at <= starts_at AND starts_at < ends_at)
);
CREATE INDEX store_reservation_gym_slot ON store_reservations (gym_id, starts_at, ends_at) WHERE state <> 'cancelled';
CREATE INDEX store_reservation_user_slot ON store_reservations (user_id, starts_at, ends_at) WHERE state <> 'cancelled';

ALTER TABLE door_access_grants ADD COLUMN reservation_id uuid UNIQUE REFERENCES store_reservations(id);
ALTER TABLE door_access_grants DROP CONSTRAINT door_access_grant_target;
ALTER TABLE door_access_grants ADD CONSTRAINT door_access_grant_target UNIQUE NULLS NOT DISTINCT
    (user_id, gym_id, device_id, reservation_id);
ALTER TABLE store_reservations ADD COLUMN cancel_check_after timestamptz NOT NULL DEFAULT now();

ALTER TABLE door_access_grants ADD COLUMN reservation_plan_id varchar(32);

CREATE TABLE store_reservation_vendor_plans (
    org_id uuid NOT NULL REFERENCES orgs(id),
    team varchar(64) NOT NULL,
    plan_id varchar(32) NOT NULL,
    holiday_id varchar(32) NOT NULL,
    ends_at timestamptz NOT NULL,
    cleanup_after timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (team, plan_id)
);
