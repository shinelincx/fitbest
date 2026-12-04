ALTER TABLE cm_devices
    ADD COLUMN report_signing_key_id varchar(32),
    ADD COLUMN report_signing_key bytea,
    ADD CONSTRAINT cm_devices_report_signing_key_unique UNIQUE (report_signing_key),
    ADD CONSTRAINT cm_devices_report_signing_key_pair
        CHECK ((report_signing_key_id IS NULL) = (report_signing_key IS NULL));

ALTER TABLE cm_body_measurements
    ADD COLUMN source varchar(20) NOT NULL DEFAULT 'DEVICE_UPLOAD',
    ADD COLUMN source_fingerprint char(64),
    DROP CONSTRAINT cm_body_measurements_check,
    ADD CONSTRAINT cm_body_measurements_source_check CHECK (
        (source = 'DEVICE_UPLOAD' AND source_fingerprint IS NULL)
        OR (source = 'MOBILE_QR_IMPORT' AND cm_uid IS NULL AND source_fingerprint IS NOT NULL)),
    ADD CONSTRAINT cm_body_measurements_live_fields_check CHECK (
        deleted_at IS NOT NULL OR (
            weight_kg IS NOT NULL AND result_type IS NOT NULL AND device_data IS NOT NULL
            AND (source = 'MOBILE_QR_IMPORT' OR cm_uid IS NOT NULL)));
