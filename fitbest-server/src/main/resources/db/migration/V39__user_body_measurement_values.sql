-- Existing self-reported values and their known timestamps remain in place.
-- New measurements update these fields when archived, independently of report history.
ALTER TABLE users
    ADD COLUMN height_entered_at timestamptz,
    ADD COLUMN fat_percentage numeric,
    ADD COLUMN fat_entered_at timestamptz,
    ADD COLUMN muscle_kg numeric,
    ADD COLUMN muscle_entered_at timestamptz;

DROP VIEW member_body_summaries;
