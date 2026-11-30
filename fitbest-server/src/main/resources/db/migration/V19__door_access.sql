CREATE TABLE door_access_requests (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id),
    org_id uuid REFERENCES orgs(id),
    kind varchar(4) NOT NULL CHECK (kind IN ('face', 'card')),
    state varchar(12) NOT NULL CHECK (state IN ('pending', 'approved', 'rejected', 'withdrawn')),
    card_no varchar(20),
    photo bytea,
    photo_until timestamptz,
    consent_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    reviewed_at timestamptz
);
CREATE INDEX door_access_requests_user_idx ON door_access_requests (user_id, created_at DESC);
CREATE INDEX door_access_requests_pending_idx ON door_access_requests (created_at) WHERE state = 'pending';

CREATE TABLE door_access_members (
    org_id uuid NOT NULL REFERENCES orgs(id),
    user_id uuid NOT NULL REFERENCES users(id),
    face_id uuid REFERENCES door_access_requests(id),
    card_id uuid REFERENCES door_access_requests(id),
    remote_face_id uuid REFERENCES door_access_requests(id),
    remote_card_id uuid REFERENCES door_access_requests(id),
    remote_face_key varchar(32),
    remote_card_key varchar(32),
    remote_team varchar(64),
    remote_person varchar(64),
    PRIMARY KEY (org_id, user_id),
    UNIQUE (remote_team, remote_person)
);

CREATE TABLE door_access_card_claims (
    org_id uuid NOT NULL REFERENCES orgs(id),
    card_no varchar(20) NOT NULL,
    user_id uuid NOT NULL REFERENCES users(id),
    touched_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (org_id, card_no)
);
CREATE INDEX door_access_card_claims_user_idx ON door_access_card_claims (user_id, org_id);

CREATE TABLE door_access_grants (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id),
    gym_id uuid NOT NULL REFERENCES gyms(id),
    allowed boolean NOT NULL,
    expires_at timestamptz,
    state varchar(12) NOT NULL DEFAULT 'queued'
        CHECK (state IN ('queued', 'syncing', 'active', 'partial', 'failed', 'revoking', 'revoked')),
    face_state varchar(12),
    card_state varchar(12),
    effective_face_id uuid REFERENCES door_access_requests(id),
    effective_card_id uuid REFERENCES door_access_requests(id),
    effective_allowed boolean NOT NULL DEFAULT false,
    remote_group varchar(32),
    remote_device varchar(64),
    batch_no varchar(128),
    revision integer NOT NULL DEFAULT 0,
    issued_revision integer,
    attempted_at timestamptz,
    next_attempt timestamptz NOT NULL DEFAULT now(),
    attempts integer NOT NULL DEFAULT 0,
    failure varchar(250),
    UNIQUE (user_id, gym_id)
);
CREATE INDEX door_access_work_idx ON door_access_grants(next_attempt)
    WHERE state IN ('queued', 'syncing', 'partial', 'failed', 'revoking');
CREATE INDEX door_access_expiry_idx ON door_access_grants(expires_at) WHERE allowed AND expires_at IS NOT NULL;
