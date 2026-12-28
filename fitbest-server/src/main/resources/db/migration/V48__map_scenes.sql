CREATE TABLE map_asset (
    id uuid PRIMARY KEY,
    revision integer NOT NULL CHECK (revision > 0),
    name text NOT NULL,
    media_type text NOT NULL CHECK (media_type IN ('image/jpeg','image/png')),
    expires date NOT NULL,
    copyright text,
    archived boolean NOT NULL DEFAULT false,
    bytes bytea NOT NULL CHECK (octet_length(bytes) BETWEEN 1 AND 5242880),
    sha256 text NOT NULL CHECK (sha256=encode(sha256(bytes),'hex'))
);

CREATE TABLE map_scene (
    id uuid PRIMARY KEY,
    revision bigint NOT NULL,
    published_revision bigint,
    status text NOT NULL CHECK(status IN ('DRAFT','PUBLISHED','OFFLINE')),
    CHECK (published_revision IS NULL OR published_revision<=revision)
);

CREATE TABLE map_scene_revision (
    id uuid REFERENCES map_scene,
    revision bigint NOT NULL CHECK(revision>0),
    payload jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    name text GENERATED ALWAYS AS (payload->>'name') STORED,
    distance numeric GENERATED ALWAYS AS ((payload->>'distance_meters')::numeric) STORED,
    point_count integer GENERATED ALWAYS AS (jsonb_array_length(payload->'points')) STORED,
    PRIMARY KEY (id,revision)
);
ALTER TABLE map_scene ADD FOREIGN KEY(id,revision) REFERENCES map_scene_revision DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE map_scene ADD FOREIGN KEY(id,published_revision) REFERENCES map_scene_revision DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE map_scene_image (
    id uuid,
    revision bigint,
    asset uuid REFERENCES map_asset,
    PRIMARY KEY (id,revision,asset),
    FOREIGN KEY(id,revision) REFERENCES map_scene_revision
);
CREATE INDEX map_scene_asset_index ON map_scene_image(asset);

CREATE VIEW map_reference AS
SELECT id, 'PLAN_TEMPLATE' AS kind, revision, published->>'name' AS name
FROM platform_training_content WHERE kind='plan' AND active AND published IS NOT NULL
UNION ALL
SELECT item->>'id','COURSE',(item->>'revision')::bigint,item->'published'->>'title'
FROM equipment_catalog CROSS JOIN LATERAL jsonb_array_elements(entries) item
WHERE item->>'kind'='VOD' AND item->'published'->>'title' IS NOT NULL;

CREATE VIEW available_map AS
SELECT s.id,s.published_revision AS revision,r.payload,r.name,r.distance,r.point_count
FROM map_scene s JOIN map_scene_revision r ON r.id=s.id AND r.revision=s.published_revision
WHERE NOT EXISTS (
    SELECT FROM map_scene_image i JOIN map_asset a ON a.id=i.asset
    WHERE i.id=s.id AND i.revision=s.published_revision AND a.expires<current_date
) AND NOT EXISTS (
    SELECT FROM jsonb_array_elements(r.payload->'associations') ref WHERE NOT EXISTS (
        SELECT FROM map_reference m WHERE m.id=ref->>'id' AND m.kind=ref->>'kind'
            AND m.revision=(ref->>'revision')::bigint
    )
);

CREATE TABLE map_dictionary (
    kind text NOT NULL, code text NOT NULL, label text NOT NULL, position integer NOT NULL,
    PRIMARY KEY(kind,code)
);
INSERT INTO map_dictionary VALUES
('route_scene_tag','urban','城市街道',0),
('route_scene_tag','park','公园绿道',1),
('route_scene_tag','waterfront','滨水',2),
('route_scene_tag','forest','林道',3),
('route_scene_tag','mountain','山地',4),
('route_scene_tag','countryside','乡村',5),
('route_scene_tag','track','运动跑道',6),
('training_difficulty','beginner','入门',7),
('training_difficulty','intermediate','进阶',8),
('training_difficulty','advanced','高手',9),
('training_goal','fat_loss','减脂',10),
('training_goal','general_fitness','普通健身',11),
('training_goal','fat_loss_aerobic','减脂与有氧基础',12),
('training_goal','muscle_gain','增肌',13),
('training_goal','body_shaping','塑形',14),
('training_goal','muscle_strength','增肌与力量',15),
('training_goal','posture_control','体态与动作控制',16),
('training_goal','strength','力量提升',17),
('training_goal','cardio_fitness','心肺增强',18),
('training_goal','daily_mobility','久坐与活动能力',19),
('training_goal','endurance','耐力',20),
('training_goal','sport_performance','运动表现',21),
('training_goal','flexibility','柔韧',22),
('training_goal','balance','平衡与协调',23),
('training_goal','general_wellness','日常健康',24),
('training_goal','active_recovery','运动后恢复',25);
