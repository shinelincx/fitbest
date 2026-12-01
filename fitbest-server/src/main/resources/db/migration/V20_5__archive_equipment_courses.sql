CREATE TABLE equipment_course_archive (
    id uuid PRIMARY KEY,
    entry jsonb NOT NULL,
    archived_at timestamptz NOT NULL DEFAULT now()
);

LOCK TABLE equipment_catalog IN ACCESS EXCLUSIVE MODE;

INSERT INTO equipment_course_archive (id, entry)
SELECT (item ->> 'id')::uuid, item
FROM equipment_catalog
CROSS JOIN LATERAL jsonb_array_elements(entries) AS item
WHERE item ->> 'kind' = 'COURSE';

UPDATE equipment_catalog
SET entries = COALESCE((
    SELECT jsonb_agg(item ORDER BY position)
    FROM jsonb_array_elements(equipment_catalog.entries) WITH ORDINALITY AS retained(item, position)
    WHERE item ->> 'kind' IS DISTINCT FROM 'COURSE'
), '[]'::jsonb)
WHERE id = 1;

ALTER TABLE equipment_catalog ADD CONSTRAINT equipment_catalog_excludes_retired_courses
    CHECK (NOT jsonb_path_exists(entries, '$[*] ? (@.kind == "COURSE")'));
