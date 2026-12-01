CREATE TABLE platform_training_content (
    kind VARCHAR(8) NOT NULL CHECK (kind IN ('plan', 'exercise')),
    id VARCHAR(50) NOT NULL,
    revision BIGINT NOT NULL CHECK (revision > 0),
    draft JSONB NOT NULL,
    published JSONB,
    active BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (kind, id),
    CHECK (NOT active OR published IS NOT NULL)
);
