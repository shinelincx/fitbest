ALTER TABLE store_reservation_rules
    ADD COLUMN business_start time NOT NULL DEFAULT '00:00',
    ADD COLUMN business_end time NOT NULL DEFAULT '00:00',
    ADD COLUMN closed_on_holidays boolean NOT NULL DEFAULT false;
