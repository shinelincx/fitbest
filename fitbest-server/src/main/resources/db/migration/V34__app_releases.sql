CREATE TABLE app_release_channels (
    platform varchar(7) PRIMARY KEY CHECK (platform IN ('ios', 'android')),
    download_url varchar(2000),
    revision integer NOT NULL DEFAULT 1 CHECK (revision > 0)
);

INSERT INTO app_release_channels (platform) VALUES ('ios'), ('android');

CREATE TABLE app_releases (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    platform varchar(7) NOT NULL REFERENCES app_release_channels (platform),
    version_name varchar(64) NOT NULL CHECK (length(trim(version_name)) > 0),
    build_number integer NOT NULL CHECK (build_number BETWEEN 1 AND 2100000000),
    notes jsonb NOT NULL CHECK (jsonb_typeof(notes) = 'object' AND notes ? 'zh-CN'),
    status varchar(8) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'enabled', 'disabled')),
    revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (platform, build_number)
);

CREATE INDEX app_releases_enabled_idx ON app_releases (platform, build_number DESC)
    WHERE status = 'enabled';
