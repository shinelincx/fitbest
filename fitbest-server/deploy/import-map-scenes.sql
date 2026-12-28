-- Feed base64 JSON rows through COPY in one psql session. Never replace existing IDs.
BEGIN;
CREATE TEMP TABLE map_input(raw text) ON COMMIT DROP;
COPY map_input FROM STDIN;
-- MAP_DATA
\.
CREATE TEMP TABLE incoming ON COMMIT DROP AS
SELECT convert_from(decode(raw,'base64'),'UTF8')::jsonb AS doc FROM map_input;

INSERT INTO map_asset(id,revision,name,media_type,expires,copyright,archived,bytes,sha256)
SELECT (doc->>'id')::uuid,(doc->>'revision')::int,doc->>'name',doc->>'media_type',
       (doc->>'expires')::date,doc->>'copyright',(doc->>'archived')::boolean,decode(doc->>'body','base64'),doc->>'sha256'
FROM incoming WHERE doc ? 'body'
ON CONFLICT DO NOTHING;

INSERT INTO map_scene(id,revision,published_revision,status)
SELECT (doc->>'id')::uuid,(doc->>'revision')::bigint,(doc->>'published_revision')::bigint,doc->>'status'
FROM incoming WHERE doc->>'latest_revision'=doc->>'revision'
ON CONFLICT DO NOTHING;

INSERT INTO map_scene_revision(id,revision,payload,created_at)
SELECT (doc->>'id')::uuid,(doc->>'revision')::bigint,doc->'payload',(doc->>'created_at')::timestamptz
FROM incoming WHERE doc ? 'payload'
ON CONFLICT DO NOTHING;

INSERT INTO map_scene_image
SELECT DISTINCT (doc->>'id')::uuid,(doc->>'revision')::bigint,(image#>>'{}')::uuid
FROM incoming CROSS JOIN LATERAL jsonb_path_query(doc,'$.payload.**.media_asset_id') image
WHERE doc ? 'payload'
ON CONFLICT DO NOTHING;

DO $verify$
BEGIN
  IF (SELECT count(*) FROM incoming)<>361
     OR (SELECT count(*) FROM incoming JOIN map_asset a ON a.id=(doc->>'id')::uuid
          WHERE doc ? 'body' AND a.sha256=doc->>'sha256' AND a.revision=(doc->>'revision')::int
            AND octet_length(a.bytes)=(doc->>'size')::int AND a.expires=(doc->>'expires')::date)<>319
     OR (SELECT count(*) FROM incoming JOIN map_scene_revision r ON r.id=(doc->>'id')::uuid AND r.revision=(doc->>'revision')::bigint
          WHERE r.payload=doc->'payload')<>42
     OR (SELECT count(DISTINCT asset) FROM map_scene_image i JOIN incoming ON i.id=(doc->>'id')::uuid
          AND i.revision=(doc->>'revision')::bigint)<>319
     OR (SELECT count(*) FROM incoming JOIN available_map a ON a.id=(doc->>'id')::uuid AND a.revision=(doc->>'published_revision')::bigint
          WHERE doc->>'latest_revision'=doc->>'revision' AND a.payload=doc->'payload')<>13 THEN
    RAISE EXCEPTION 'Map snapshot conflict or incomplete import';
  END IF;
END
$verify$;
COMMIT;
SELECT 'Verified 13 published maps, 42 revisions, 319 checked images' AS result;
