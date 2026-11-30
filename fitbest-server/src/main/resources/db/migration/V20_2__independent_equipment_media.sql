WITH snapshots AS (
    SELECT c.id, e.ordinal, e.entry, stage.name, s.content,
           v.video -> stage.name AS source
    FROM equipment_catalog c
    CROSS JOIN LATERAL jsonb_array_elements(c.entries) WITH ORDINALITY AS e(entry, ordinal)
    CROSS JOIN (VALUES ('draft'), ('published')) AS stage(name)
    CROSS JOIN LATERAL (SELECT e.entry -> stage.name AS content) s
    LEFT JOIN LATERAL (
        SELECT candidate AS video
        FROM jsonb_array_elements(c.entries) AS candidate
        WHERE e.entry ->> 'kind' = 'COURSE' AND candidate ->> 'kind' = 'VOD'
          AND candidate ->> 'id' = s.content ->> 'videoId'
    ) v ON TRUE
), updated AS (
    SELECT id, ordinal, entry, jsonb_object_agg(name,
        CASE
            WHEN jsonb_typeof(content) IS DISTINCT FROM 'object' THEN 'null'::jsonb
            WHEN entry ->> 'kind' = 'COURSE' AND content ->> 'videoId' IS NOT NULL THEN
                (content - ARRAY['imageUrl', 'videoId', 'mediaId', 'imageId', 'durationSeconds']) || jsonb_build_object(
                    'mediaId', COALESCE(NULLIF(content -> 'mediaId', 'null'::jsonb), source -> 'mediaId'),
                    'imageId', COALESCE(NULLIF(content -> 'imageId', 'null'::jsonb), source -> 'imageId'),
                    'durationSeconds', COALESCE(NULLIF(content -> 'durationSeconds', 'null'::jsonb), source -> 'durationSeconds')
                )
            ELSE content - ARRAY['imageUrl', 'videoId']
        END) AS stages
    FROM snapshots
    GROUP BY id, ordinal, entry
), catalogs AS (
    SELECT id, jsonb_agg(CASE WHEN entry || stages = entry THEN entry
        ELSE entry || stages || jsonb_build_object('revision', (entry ->> 'revision')::bigint + 1)
        END ORDER BY ordinal) AS entries
    FROM updated GROUP BY id
)
UPDATE equipment_catalog c
SET entries = catalogs.entries
FROM catalogs
WHERE c.id = catalogs.id AND c.entries <> catalogs.entries;
