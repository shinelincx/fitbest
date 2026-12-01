CREATE TABLE door_access_application (
    id smallint PRIMARY KEY CHECK (id = 1),
    credentials bytea NOT NULL,
    revision uuid NOT NULL,
    enabled boolean NOT NULL,
    changed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE door_access_teams (
    org_id uuid PRIMARY KEY REFERENCES orgs(id),
    auth_team_no varchar(64) NOT NULL UNIQUE,
    department_no varchar(64) NOT NULL,
    enabled boolean NOT NULL DEFAULT true
);

CREATE TABLE door_access_devices (
    id uuid PRIMARY KEY,
    gym_id uuid NOT NULL REFERENCES gyms(id),
    org_id uuid NOT NULL REFERENCES orgs(id),
    auth_team_no varchar(64) NOT NULL,
    serial varchar(64) NOT NULL,
    name varchar(100) NOT NULL,
    enabled boolean NOT NULL DEFAULT true,
    managed boolean NOT NULL DEFAULT false,
    UNIQUE (auth_team_no, serial)
);

CREATE TABLE door_access_points (
    id uuid PRIMARY KEY,
    device_id uuid NOT NULL REFERENCES door_access_devices(id),
    door_no integer NOT NULL CHECK (door_no > 0),
    channel_no integer NOT NULL CHECK (channel_no > 0),
    name varchar(100) NOT NULL,
    enabled boolean NOT NULL DEFAULT true,
    UNIQUE (device_id, door_no)
);

CREATE TABLE door_access_operators (
    admin_id uuid PRIMARY KEY REFERENCES admin_users(id),
    granted_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE door_access_grants ADD COLUMN device_id uuid REFERENCES door_access_devices(id);
ALTER TABLE door_access_grants DROP CONSTRAINT door_access_grants_user_id_gym_id_key;
ALTER TABLE door_access_grants ADD CONSTRAINT door_access_grant_target
    UNIQUE NULLS NOT DISTINCT (user_id, gym_id, device_id);

CREATE TABLE door_access_activity (
    id uuid PRIMARY KEY,
    org_id uuid NOT NULL REFERENCES orgs(id),
    gym_id uuid REFERENCES gyms(id),
    device_id uuid REFERENCES door_access_devices(id),
    admin_id uuid,
    user_id uuid,
    category varchar(12) NOT NULL CHECK (category IN ('control','delivery')),
    action varchar(40) NOT NULL,
    outcome varchar(16) NOT NULL,
    reference varchar(128),
    target varchar(150),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX door_access_activity_org_time_idx ON door_access_activity (org_id, created_at DESC);
