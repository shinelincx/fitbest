ALTER TABLE sessions ADD COLUMN a1_acceptance boolean NOT NULL DEFAULT false;
ALTER TABLE sessions ADD CONSTRAINT sessions_a1_acceptance_source_check CHECK (NOT a1_acceptance OR source = 'sim');

CREATE TABLE challenges (
    id uuid PRIMARY KEY,
    leader_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title varchar(100) NOT NULL,
    description varchar(500) NOT NULL,
    kind varchar(10) NOT NULL CHECK (kind IN ('goal', 'race')),
    metric varchar(10) NOT NULL CHECK (metric IN ('duration', 'distance', 'calories', 'count')),
    target integer,
    machine_type varchar(20),
    starts_at timestamp NOT NULL,
    ends_at timestamp NOT NULL CHECK (ends_at > starts_at),
    passcode varchar(6) UNIQUE,
    acceptance boolean NOT NULL
);

CREATE INDEX challenges_scope_time ON challenges (acceptance, starts_at, ends_at);

CREATE TABLE challenge_members (
    challenge_id uuid NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    joined_at timestamp NOT NULL,
    left_at timestamp,
    PRIMARY KEY (challenge_id, user_id)
);

CREATE INDEX challenge_members_user ON challenge_members (user_id, challenge_id) WHERE left_at IS NULL;
