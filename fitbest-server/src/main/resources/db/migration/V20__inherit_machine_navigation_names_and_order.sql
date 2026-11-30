-- Reproduce the order rendered by the previous App, including hidden items.
UPDATE machine_navigation
SET config = jsonb_set(config, '{machineTypes}', (
    SELECT coalesce(jsonb_agg(jsonb_set(item, '{sortOrder}', to_jsonb(position * 10)) ORDER BY position), '[]'::jsonb)
    FROM (
        SELECT CASE WHEN item->'names'->>'zh-CN' = dictionary.label
                    THEN item #- '{names,zh-CN}' ELSE item END AS item,
               row_number() OVER (
                   ORDER BY array_position(ARRAY['treadmill', 'spin', 'rower', 'elliptical', 'stair', 'ski'], item->>'code'),
                            (item->>'sortOrder')::integer, item->>'code'
               ) AS position
        FROM jsonb_array_elements(config->'machineTypes') AS items(item)
        LEFT JOIN machine_type_dictionary dictionary ON dictionary.code::text = item->>'code'
    ) AS ordered
))
WHERE id = 1;
