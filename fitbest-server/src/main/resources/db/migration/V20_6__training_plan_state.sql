CREATE TABLE training_plan_state (
    user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    revision bigint NOT NULL CHECK (revision > 0),
    state jsonb NOT NULL
);

CREATE TABLE training_plan_media (
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    hash text NOT NULL CHECK (hash ~ '^[0-9a-f]{64}$'),
    mime text NOT NULL,
    size integer NOT NULL CHECK (size > 0),
    complete boolean NOT NULL DEFAULT false,
    PRIMARY KEY (user_id, hash)
);

CREATE TABLE training_plan_media_part (
    user_id uuid NOT NULL,
    hash text NOT NULL,
    part integer NOT NULL CHECK (part >= 0),
    bytes bytea NOT NULL,
    PRIMARY KEY (user_id, hash, part),
    FOREIGN KEY (user_id, hash) REFERENCES training_plan_media(user_id, hash) ON DELETE CASCADE
);
