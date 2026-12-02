CREATE TABLE locker_cabinets (
    id uuid PRIMARY KEY,
    gym_id uuid NOT NULL REFERENCES gyms(id),
    name varchar(100) NOT NULL,
    device_key varchar(80) NOT NULL UNIQUE,
    free_state varchar(40) NOT NULL,
    contact varchar(160) NOT NULL,
    verified boolean NOT NULL DEFAULT false,
    enabled boolean NOT NULL DEFAULT false,
    last_seen_at timestamptz,
    CHECK (NOT enabled OR verified)
);

CREATE TABLE locker_compartments (
    id uuid PRIMARY KEY,
    cabinet_id uuid NOT NULL REFERENCES locker_cabinets(id),
    lock_no integer NOT NULL CHECK (lock_no > 0),
    vendor_state varchar(40),
    vendor_occupied boolean,
    unlocked boolean,
    door_closed boolean,
    observed_at timestamptz,
    UNIQUE (cabinet_id, lock_no)
);

CREATE TABLE locker_uses (
    id uuid PRIMARY KEY,
    gym_id uuid NOT NULL REFERENCES gyms(id),
    compartment_id uuid NOT NULL REFERENCES locker_compartments(id),
    user_id uuid NOT NULL REFERENCES users(id),
    reservation_id uuid NOT NULL REFERENCES store_reservations(id),
    started_at timestamptz NOT NULL DEFAULT now(),
    ended_at timestamptz,
    end_reason varchar(30)
);
CREATE UNIQUE INDEX locker_one_active_per_compartment ON locker_uses(compartment_id) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX locker_one_active_per_user_per_gym ON locker_uses(user_id, gym_id) WHERE ended_at IS NULL;

CREATE TABLE locker_operations (
    id uuid PRIMARY KEY,
    use_id uuid NOT NULL REFERENCES locker_uses(id),
    kind varchar(20) NOT NULL CHECK (kind IN ('deposit','add','pickup','assist','finish')),
    state varchar(20) NOT NULL CHECK (state IN ('pending','opened','not_opened','unknown','recorded')),
    started_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz,
    completed_at timestamptz,
    admin_id uuid REFERENCES admin_users(id),
    note varchar(300)
);
CREATE INDEX locker_operations_use_time ON locker_operations(use_id, started_at DESC, id DESC);
