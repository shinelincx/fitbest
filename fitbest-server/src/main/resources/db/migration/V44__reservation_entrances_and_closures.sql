ALTER TABLE store_reservation_rules
    ADD COLUMN device_ids jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(device_ids) = 'array'),
    ADD COLUMN closures jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(closures) = 'array'),
    DROP CONSTRAINT store_reservation_rules_cutoff_minutes_check,
    ADD CONSTRAINT store_reservation_rules_cutoff_minutes_check CHECK (cutoff_minutes >= 0);

ALTER TABLE door_access_grants DROP CONSTRAINT door_access_grants_reservation_id_key;
CREATE UNIQUE INDEX door_access_reservation_device ON door_access_grants (reservation_id, device_id)
    WHERE reservation_id IS NOT NULL;
