ALTER TABLE door_access_grants ADD COLUMN temporary_from timestamptz;
ALTER TABLE door_access_grants ADD COLUMN temporary_timezone varchar(64);
ALTER TABLE door_access_grants DROP CONSTRAINT door_access_grant_target;
ALTER TABLE door_access_grants ADD CONSTRAINT door_access_grant_target UNIQUE NULLS NOT DISTINCT
    (user_id, gym_id, device_id, reservation_id, temporary_from);
ALTER TABLE door_access_grants ADD CONSTRAINT door_access_temporary_window
    CHECK (temporary_from IS NULL OR (
        device_id IS NOT NULL AND reservation_id IS NULL AND temporary_timezone IS NOT NULL
        AND expires_at IS NOT NULL AND temporary_from < expires_at
    ));
