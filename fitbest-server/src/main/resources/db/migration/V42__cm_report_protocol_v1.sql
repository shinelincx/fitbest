ALTER TABLE cm_devices
    ADD COLUMN report_signing_revoked_at timestamptz,
    ADD CONSTRAINT cm_devices_report_signing_revocation_check
        CHECK (report_signing_revoked_at IS NULL OR report_signing_key IS NULL);

UPDATE cm_devices SET report_signing_revoked_at = disabled_at WHERE disabled_at IS NOT NULL;

ALTER TABLE cm_body_measurements ADD COLUMN measurement_local_date date;
