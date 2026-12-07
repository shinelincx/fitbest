ALTER TABLE door_access_points ADD COLUMN archived_at timestamptz;
ALTER TABLE door_access_points ADD CONSTRAINT door_access_archived_point_disabled
    CHECK (archived_at IS NULL OR NOT enabled);
