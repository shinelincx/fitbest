CREATE TABLE equipment_catalog (
    id integer PRIMARY KEY CHECK (id = 1),
    entries jsonb NOT NULL DEFAULT '[]'
);

INSERT INTO equipment_catalog (id) VALUES (1);

CREATE TABLE equipment_media (
    id uuid PRIMARY KEY,
    content_type varchar(40) NOT NULL,
    byte_count bigint NOT NULL CHECK (byte_count > 0),
    ready boolean NOT NULL DEFAULT FALSE,
    created_at timestamptz NOT NULL DEFAULT now()
);
