CREATE TABLE equipment_program_archive (
    id uuid PRIMARY KEY,
    entry jsonb NOT NULL,
    archived_at timestamptz NOT NULL DEFAULT now()
);

LOCK TABLE equipment_catalog IN ACCESS EXCLUSIVE MODE;

INSERT INTO equipment_program_archive (id, entry)
SELECT (item ->> 'id')::uuid, item
FROM equipment_catalog
CROSS JOIN LATERAL jsonb_array_elements(entries) AS item
WHERE item ->> 'kind' = 'PROGRAM';

UPDATE equipment_catalog
SET entries = COALESCE((
    SELECT jsonb_agg(item ORDER BY position)
    FROM jsonb_array_elements(equipment_catalog.entries) WITH ORDINALITY AS retained(item, position)
    WHERE item ->> 'kind' IS DISTINCT FROM 'PROGRAM'
), '[]'::jsonb)
WHERE id = 1;

ALTER TABLE equipment_catalog ADD CONSTRAINT equipment_catalog_excludes_retired_programs
    CHECK (NOT jsonb_path_exists(entries, '$[*] ? (@.kind == "PROGRAM")'));

CREATE TABLE mode_template (
    id uuid PRIMARY KEY,
    revision bigint NOT NULL,
    status text NOT NULL CHECK (status IN ('DRAFT','REVIEWING','PUBLISHED','OFFLINE')),
    payload jsonb NOT NULL,
    published_revision bigint,
    published jsonb,
    CHECK ((published_revision IS NULL) = (published IS NULL))
);
CREATE TABLE mode_template_revision (
    id uuid REFERENCES mode_template,
    revision bigint NOT NULL,
    payload jsonb NOT NULL,
    PRIMARY KEY(id, revision)
);
-- KPower development snapshot, 2026-12-28. No account or editor data.
INSERT INTO mode_template
SELECT id, revision, status, payload, published_revision,
       CASE WHEN published_revision = revision THEN payload END
FROM jsonb_to_recordset($snapshot$
[
  {
    "id": "01703912-00de-53f6-ace2-e5047454f6b2",
    "status": "DRAFT",
    "payload": {
      "goal": "耐力",
      "name": "K9 · 进阶 · 走跑耐力节奏",
      "sport": "running",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300,
          "intensity": {
            "max": 4.5,
            "min": 3.5,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 180,
          "intensity": {
            "max": 7,
            "min": 5.8,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 4.5,
            "min": 3.5,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 180,
          "intensity": {
            "max": 7,
            "min": 5.8,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 4.5,
            "min": 3.5,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 180,
          "intensity": {
            "max": 7,
            "min": 5.8,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 4.5,
            "min": 3.5,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 180,
          "intensity": {
            "max": 7,
            "min": 5.8,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 4.5,
            "min": 3.5,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300,
          "intensity": {
            "max": 4.5,
            "min": 3.5,
            "metric": "speed_kmh"
          }
        }
      ],
      "repeats": 1,
      "goal_code": "endurance",
      "media_url": "",
      "mode_type": "interval",
      "catalog_id": "58b739ba-1720-30db-b14d-e2f198925ca5",
      "difficulty": "进阶",
      "catalog_code": "K9",
      "catalog_name": "跑步机",
      "public_visible": true,
      "difficulty_code": "intermediate",
      "distance_meters": 0,
      "difficulty_label": "进阶",
      "duration_seconds": 1800,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "01f3325d-b091-52e8-bb73-d135b214caaa",
    "status": "DRAFT",
    "payload": {
      "goal": "心肺增强",
      "name": "K3 · 高手 · 前向负荷间歇",
      "sport": "elliptical",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300
        },
        {
          "by": "time",
          "phase": "work",
          "target": 180
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120
        },
        {
          "by": "time",
          "phase": "work",
          "target": 180
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120
        },
        {
          "by": "time",
          "phase": "work",
          "target": 180
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120
        },
        {
          "by": "time",
          "phase": "work",
          "target": 180
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120
        },
        {
          "by": "time",
          "phase": "work",
          "target": 180
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300
        }
      ],
      "repeats": 1,
      "goal_code": "cardio_fitness",
      "media_url": "",
      "mode_type": "interval",
      "catalog_id": "e2b51000-65d9-3afe-bb1d-80e96e13cd51",
      "difficulty": "高手",
      "catalog_code": "K3",
      "catalog_name": "轨道椭圆车",
      "public_visible": true,
      "difficulty_code": "advanced",
      "distance_meters": 0,
      "difficulty_label": "高手",
      "duration_seconds": 2100,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "033c8c1c-4b04-564f-9726-aa93a661f332",
    "status": "DRAFT",
    "payload": {
      "goal": "增肌",
      "name": "K801 · 进阶 · 坐姿胸推训练量",
      "sets": [
        {
          "by": "reps",
          "load": {
            "kind": "kg",
            "basis": "total"
          },
          "max_reps": 12,
          "min_reps": 8,
          "rest_seconds": 120
        },
        {
          "by": "reps",
          "load": {
            "kind": "kg",
            "basis": "total"
          },
          "max_reps": 12,
          "min_reps": 8,
          "rest_seconds": 120
        },
        {
          "by": "reps",
          "load": {
            "kind": "kg",
            "basis": "total"
          },
          "max_reps": 12,
          "min_reps": 8,
          "rest_seconds": 0
        }
      ],
      "sport": "strength",
      "goal_code": "muscle_gain",
      "media_url": "",
      "catalog_id": "02084d85-d4d7-35c8-95a4-40e146c76f84",
      "difficulty": "进阶",
      "exercise_id": "ef0b520b-2403-3b55-9c40-5ffb85b96deb",
      "catalog_code": "K801",
      "catalog_name": "胸推 / 肩推训练器",
      "exercise_name": "器械坐姿胸推",
      "public_visible": true,
      "difficulty_code": "intermediate",
      "difficulty_label": "进阶",
      "exercise_revision": 1,
      "training_category": "strength"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "067cc3d3-be1e-5b92-822b-115072002060",
    "status": "DRAFT",
    "payload": {
      "goal": "日常健康",
      "name": "K8215W · 入门 · 手脚协同轻骑",
      "sport": "cycling",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300
        },
        {
          "by": "time",
          "phase": "work",
          "target": 600
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300
        }
      ],
      "repeats": 1,
      "goal_code": "general_wellness",
      "media_url": "",
      "mode_type": "continuous",
      "catalog_id": "838d22a6-3f85-3699-a41b-c74a3e2b9adb",
      "difficulty": "入门",
      "catalog_code": "K8215W",
      "catalog_name": "风阻健身车",
      "public_visible": true,
      "difficulty_code": "beginner",
      "distance_meters": 0,
      "difficulty_label": "入门",
      "duration_seconds": 1200,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "0c475b14-518d-5c25-abe1-1476fd825b24",
    "status": "DRAFT",
    "payload": {
      "goal": "日常健康",
      "name": "K1 · 入门 · 坐姿稳踏",
      "sport": "cycling",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300,
          "intensity": {
            "max": 55,
            "min": 45,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 720,
          "intensity": {
            "max": 65,
            "min": 55,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300,
          "intensity": {
            "max": 55,
            "min": 45,
            "metric": "cadence_rpm"
          }
        }
      ],
      "repeats": 1,
      "goal_code": "general_wellness",
      "media_url": "",
      "mode_type": "continuous",
      "catalog_id": "c1b4b762-1bd3-3a3d-84c3-69ac7ef0add4",
      "difficulty": "入门",
      "catalog_code": "K1",
      "catalog_name": "立式健身车",
      "public_visible": true,
      "difficulty_code": "beginner",
      "distance_meters": 0,
      "difficulty_label": "入门",
      "duration_seconds": 1320,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "0e0d9d5b-b220-5150-945a-94a9082b2e44",
    "status": "DRAFT",
    "payload": {
      "goal": "日常健康",
      "name": "K7190W · 入门 · 风阻低桨频",
      "sport": "rowing",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300,
          "intensity": {
            "max": 19,
            "min": 16,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 720,
          "intensity": {
            "max": 21,
            "min": 18,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300,
          "intensity": {
            "max": 19,
            "min": 16,
            "metric": "stroke_rate"
          }
        }
      ],
      "repeats": 1,
      "goal_code": "general_wellness",
      "media_url": "",
      "mode_type": "continuous",
      "catalog_id": "27629e62-4e4e-382a-a676-f806f82fb348",
      "difficulty": "入门",
      "catalog_code": "K7190W",
      "catalog_name": "风阻划船机",
      "public_visible": true,
      "difficulty_code": "beginner",
      "distance_meters": 0,
      "difficulty_label": "入门",
      "duration_seconds": 1320,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "0fd94217-6b5d-5d0a-93a7-ab9194c3d335",
    "status": "DRAFT",
    "payload": {
      "goal": "耐力",
      "name": "K6 · 进阶 · 坐姿爬坡间歇",
      "sport": "cycling",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300,
          "intensity": {
            "max": 60,
            "min": 50,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 180,
          "intensity": {
            "max": 78,
            "min": 65,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 60,
            "min": 50,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 180,
          "intensity": {
            "max": 78,
            "min": 65,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 60,
            "min": 50,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 180,
          "intensity": {
            "max": 78,
            "min": 65,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 60,
            "min": 50,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 180,
          "intensity": {
            "max": 78,
            "min": 65,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 60,
            "min": 50,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300,
          "intensity": {
            "max": 60,
            "min": 50,
            "metric": "cadence_rpm"
          }
        }
      ],
      "repeats": 1,
      "goal_code": "endurance",
      "media_url": "",
      "mode_type": "interval",
      "catalog_id": "3a6eae84-5139-38a1-9c13-c08271f2a969",
      "difficulty": "进阶",
      "catalog_code": "K6",
      "catalog_name": "动感单车",
      "public_visible": true,
      "difficulty_code": "intermediate",
      "distance_meters": 0,
      "difficulty_label": "进阶",
      "duration_seconds": 1800,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "13ca1a4c-d9f6-516b-8ce5-3b9a5e84a257",
    "status": "DRAFT",
    "payload": {
      "goal": "心肺增强",
      "name": "K8215W · 高手 · 短强段与主动恢复",
      "sport": "cycling",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300
        },
        {
          "by": "time",
          "phase": "work",
          "target": 60
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 90
        },
        {
          "by": "time",
          "phase": "work",
          "target": 60
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 90
        },
        {
          "by": "time",
          "phase": "work",
          "target": 60
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 90
        },
        {
          "by": "time",
          "phase": "work",
          "target": 60
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 90
        },
        {
          "by": "time",
          "phase": "work",
          "target": 60
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 90
        },
        {
          "by": "time",
          "phase": "work",
          "target": 60
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 90
        },
        {
          "by": "time",
          "phase": "work",
          "target": 60
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 90
        },
        {
          "by": "time",
          "phase": "work",
          "target": 60
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 90
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300
        }
      ],
      "repeats": 1,
      "goal_code": "cardio_fitness",
      "media_url": "",
      "mode_type": "interval",
      "catalog_id": "838d22a6-3f85-3699-a41b-c74a3e2b9adb",
      "difficulty": "高手",
      "catalog_code": "K8215W",
      "catalog_name": "风阻健身车",
      "public_visible": true,
      "difficulty_code": "advanced",
      "distance_meters": 0,
      "difficulty_label": "高手",
      "duration_seconds": 1800,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "15957283-dd5c-5758-939b-4598349f0a62",
    "status": "DRAFT",
    "payload": {
      "goal": "日常健康",
      "name": "K805 · 入门 · 正握辅助引体练习",
      "sets": [
        {
          "by": "reps",
          "load": {
            "kind": "assistance_kg"
          },
          "max_reps": 8,
          "min_reps": 6,
          "rest_seconds": 120
        },
        {
          "by": "reps",
          "load": {
            "kind": "assistance_kg"
          },
          "max_reps": 8,
          "min_reps": 6,
          "rest_seconds": 0
        }
      ],
      "sport": "strength",
      "goal_code": "general_wellness",
      "media_url": "",
      "catalog_id": "2176dc1b-073d-3128-8de2-5b97511ee1cf",
      "difficulty": "入门",
      "exercise_id": "a67fa8a2-cb1b-3eb9-977e-d7074c95c2bd",
      "catalog_code": "K805",
      "catalog_name": "辅助引体向上训练器",
      "exercise_name": "器械辅助正握引体向上",
      "public_visible": true,
      "difficulty_code": "beginner",
      "difficulty_label": "入门",
      "exercise_revision": 1,
      "training_category": "strength"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "16cbbb78-03e7-5d9e-929f-e9b91df0b5ff",
    "status": "DRAFT",
    "payload": {
      "goal": "耐力",
      "name": "K8215W · 进阶 · 风阻均匀发力",
      "sport": "cycling",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300
        },
        {
          "by": "time",
          "phase": "work",
          "target": 180
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120
        },
        {
          "by": "time",
          "phase": "work",
          "target": 180
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120
        },
        {
          "by": "time",
          "phase": "work",
          "target": 180
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120
        },
        {
          "by": "time",
          "phase": "work",
          "target": 180
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300
        }
      ],
      "repeats": 1,
      "goal_code": "endurance",
      "media_url": "",
      "mode_type": "interval",
      "catalog_id": "838d22a6-3f85-3699-a41b-c74a3e2b9adb",
      "difficulty": "进阶",
      "catalog_code": "K8215W",
      "catalog_name": "风阻健身车",
      "public_visible": true,
      "difficulty_code": "intermediate",
      "distance_meters": 0,
      "difficulty_label": "进阶",
      "duration_seconds": 1800,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "17669a78-e489-5973-97ff-cd9f1408e5b8",
    "status": "DRAFT",
    "payload": {
      "goal": "心肺增强",
      "name": "K4 · 高手 · 联动强弱间歇",
      "sport": "elliptical",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300
        },
        {
          "by": "time",
          "phase": "work",
          "target": 120
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 90
        },
        {
          "by": "time",
          "phase": "work",
          "target": 120
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 90
        },
        {
          "by": "time",
          "phase": "work",
          "target": 120
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 90
        },
        {
          "by": "time",
          "phase": "work",
          "target": 120
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 90
        },
        {
          "by": "time",
          "phase": "work",
          "target": 120
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 90
        },
        {
          "by": "time",
          "phase": "work",
          "target": 120
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 90
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300
        }
      ],
      "repeats": 1,
      "goal_code": "cardio_fitness",
      "media_url": "",
      "mode_type": "interval",
      "catalog_id": "16e8938e-adba-3f39-b4f9-97ec8203c495",
      "difficulty": "高手",
      "catalog_code": "K4",
      "catalog_name": "悬臂式椭圆车",
      "public_visible": true,
      "difficulty_code": "advanced",
      "distance_meters": 0,
      "difficulty_label": "高手",
      "duration_seconds": 1860,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "23a9c4d8-80a4-5dd8-900d-eadbdcfea765",
    "status": "DRAFT",
    "payload": {
      "goal": "心肺增强",
      "name": "K7 · 高手 · 可控变速跑",
      "sport": "running",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300,
          "intensity": {
            "max": 5.2,
            "min": 3.5,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 120,
          "intensity": {
            "max": 9,
            "min": 7,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 5.2,
            "min": 3.5,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 120,
          "intensity": {
            "max": 9,
            "min": 7,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 5.2,
            "min": 3.5,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 120,
          "intensity": {
            "max": 9,
            "min": 7,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 5.2,
            "min": 3.5,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 120,
          "intensity": {
            "max": 9,
            "min": 7,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 5.2,
            "min": 3.5,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 120,
          "intensity": {
            "max": 9,
            "min": 7,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 5.2,
            "min": 3.5,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 120,
          "intensity": {
            "max": 9,
            "min": 7,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 5.2,
            "min": 3.5,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300,
          "intensity": {
            "max": 5.2,
            "min": 3.5,
            "metric": "speed_kmh"
          }
        }
      ],
      "repeats": 1,
      "goal_code": "cardio_fitness",
      "media_url": "",
      "mode_type": "interval",
      "catalog_id": "25d5f983-afeb-31bd-97be-2853e42fcf5c",
      "difficulty": "高手",
      "catalog_code": "K7",
      "catalog_name": "跑步机",
      "public_visible": true,
      "difficulty_code": "advanced",
      "distance_meters": 0,
      "difficulty_label": "高手",
      "duration_seconds": 2040,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "2c8422fb-fca2-55cc-93a6-4cb99a354ea3",
    "status": "DRAFT",
    "payload": {
      "goal": "耐力",
      "name": "K4 · 进阶 · 联动持续耐力",
      "sport": "elliptical",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300
        },
        {
          "by": "time",
          "phase": "work",
          "target": 1080
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300
        }
      ],
      "repeats": 1,
      "goal_code": "endurance",
      "media_url": "",
      "mode_type": "continuous",
      "catalog_id": "16e8938e-adba-3f39-b4f9-97ec8203c495",
      "difficulty": "进阶",
      "catalog_code": "K4",
      "catalog_name": "悬臂式椭圆车",
      "public_visible": true,
      "difficulty_code": "intermediate",
      "distance_meters": 0,
      "difficulty_label": "进阶",
      "duration_seconds": 1680,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "30742443-0d9b-55bb-a9f7-179842761b3e",
    "status": "DRAFT",
    "payload": {
      "goal": "耐力",
      "name": "K1 · 进阶 · 稳踏节奏间歇",
      "sport": "cycling",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300,
          "intensity": {
            "max": 60,
            "min": 50,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 240,
          "intensity": {
            "max": 78,
            "min": 68,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 60,
            "min": 50,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 240,
          "intensity": {
            "max": 78,
            "min": 68,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 60,
            "min": 50,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 240,
          "intensity": {
            "max": 78,
            "min": 68,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 60,
            "min": 50,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300,
          "intensity": {
            "max": 60,
            "min": 50,
            "metric": "cadence_rpm"
          }
        }
      ],
      "repeats": 1,
      "goal_code": "endurance",
      "media_url": "",
      "mode_type": "interval",
      "catalog_id": "c1b4b762-1bd3-3a3d-84c3-69ac7ef0add4",
      "difficulty": "进阶",
      "catalog_code": "K1",
      "catalog_name": "立式健身车",
      "public_visible": true,
      "difficulty_code": "intermediate",
      "distance_meters": 0,
      "difficulty_label": "进阶",
      "duration_seconds": 1680,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "31a5db66-5370-5c0d-bae9-98a07d806071",
    "status": "DRAFT",
    "payload": {
      "goal": "日常健康",
      "name": "K7 · 入门 · 平坡稳走",
      "sport": "running",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300,
          "intensity": {
            "max": 3.2,
            "min": 2.5,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 720,
          "intensity": {
            "max": 4.5,
            "min": 3,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300,
          "intensity": {
            "max": 3.2,
            "min": 2.5,
            "metric": "speed_kmh"
          }
        }
      ],
      "repeats": 1,
      "goal_code": "general_wellness",
      "media_url": "",
      "mode_type": "continuous",
      "catalog_id": "25d5f983-afeb-31bd-97be-2853e42fcf5c",
      "difficulty": "入门",
      "catalog_code": "K7",
      "catalog_name": "跑步机",
      "public_visible": true,
      "difficulty_code": "beginner",
      "distance_meters": 0,
      "difficulty_label": "入门",
      "duration_seconds": 1320,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "368eabf9-5a9c-5af6-bfe4-9a51c2bf18f0",
    "status": "DRAFT",
    "payload": {
      "goal": "日常健康",
      "name": "K8 · 入门 · 低速逐阶练习",
      "stages": [
        {
          "meters": 0,
          "seconds": 300,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 45,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 75,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 45,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 75,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 45,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 75,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 45,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 75,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 300,
          "targets": {}
        }
      ],
      "goal_code": "general_wellness",
      "media_url": "",
      "mode_type": "interval",
      "catalog_id": "00dbd0bc-d481-3487-b31a-a1e7657c9a49",
      "difficulty": "入门",
      "catalog_code": "K8",
      "catalog_name": "楼梯机",
      "difficulty_code": "beginner",
      "distance_meters": 0,
      "difficulty_label": "入门",
      "duration_seconds": 1080
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "39087da4-a930-52ea-b38f-6bf29a4ecf40",
    "status": "DRAFT",
    "payload": {
      "goal": "耐力",
      "name": "K7 · 进阶 · 轻跑与恢复走",
      "sport": "running",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300,
          "intensity": {
            "max": 4.2,
            "min": 3,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 90,
          "intensity": {
            "max": 6.8,
            "min": 5.5,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 4.2,
            "min": 3,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 90,
          "intensity": {
            "max": 6.8,
            "min": 5.5,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 4.2,
            "min": 3,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 90,
          "intensity": {
            "max": 6.8,
            "min": 5.5,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 4.2,
            "min": 3,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 90,
          "intensity": {
            "max": 6.8,
            "min": 5.5,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 4.2,
            "min": 3,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 90,
          "intensity": {
            "max": 6.8,
            "min": 5.5,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 4.2,
            "min": 3,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300,
          "intensity": {
            "max": 4.2,
            "min": 3,
            "metric": "speed_kmh"
          }
        }
      ],
      "repeats": 1,
      "goal_code": "endurance",
      "media_url": "",
      "mode_type": "interval",
      "catalog_id": "25d5f983-afeb-31bd-97be-2853e42fcf5c",
      "difficulty": "进阶",
      "catalog_code": "K7",
      "catalog_name": "跑步机",
      "public_visible": true,
      "difficulty_code": "intermediate",
      "distance_meters": 0,
      "difficulty_label": "进阶",
      "duration_seconds": 1650,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "3daa6309-b455-5dbf-a7e5-6e864dde606c",
    "status": "DRAFT",
    "payload": {
      "goal": "心肺增强",
      "name": "K6 · 高手 · 坐姿快频控制",
      "sport": "cycling",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300,
          "intensity": {
            "max": 68,
            "min": 55,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 120,
          "intensity": {
            "max": 95,
            "min": 80,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 90,
          "intensity": {
            "max": 68,
            "min": 55,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 120,
          "intensity": {
            "max": 95,
            "min": 80,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 90,
          "intensity": {
            "max": 68,
            "min": 55,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 120,
          "intensity": {
            "max": 95,
            "min": 80,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 90,
          "intensity": {
            "max": 68,
            "min": 55,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 120,
          "intensity": {
            "max": 95,
            "min": 80,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 90,
          "intensity": {
            "max": 68,
            "min": 55,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 120,
          "intensity": {
            "max": 95,
            "min": 80,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 90,
          "intensity": {
            "max": 68,
            "min": 55,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 120,
          "intensity": {
            "max": 95,
            "min": 80,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 90,
          "intensity": {
            "max": 68,
            "min": 55,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300,
          "intensity": {
            "max": 68,
            "min": 55,
            "metric": "cadence_rpm"
          }
        }
      ],
      "repeats": 1,
      "goal_code": "cardio_fitness",
      "media_url": "",
      "mode_type": "interval",
      "catalog_id": "3a6eae84-5139-38a1-9c13-c08271f2a969",
      "difficulty": "高手",
      "catalog_code": "K6",
      "catalog_name": "动感单车",
      "public_visible": true,
      "difficulty_code": "advanced",
      "distance_meters": 0,
      "difficulty_label": "高手",
      "duration_seconds": 1860,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "525adecb-2b98-5435-b79a-4ea9d375a6c5",
    "status": "DRAFT",
    "payload": {
      "goal": "日常健康",
      "name": "K710M1 · 入门 · 史密斯深蹲技术组",
      "sets": [
        {
          "by": "reps",
          "load": {
            "kind": "choose"
          },
          "max_reps": 10,
          "min_reps": 8,
          "rest_seconds": 120
        },
        {
          "by": "reps",
          "load": {
            "kind": "choose"
          },
          "max_reps": 10,
          "min_reps": 8,
          "rest_seconds": 0
        }
      ],
      "sport": "strength",
      "goal_code": "general_wellness",
      "media_url": "",
      "catalog_id": "2078054c-c94f-3994-aa76-baa9059a0443",
      "difficulty": "入门",
      "exercise_id": "5c0b2f96-8fe1-3770-a938-2600acd63d6f",
      "catalog_code": "K710M1",
      "catalog_name": "史密斯训练器",
      "exercise_name": "史密斯深蹲",
      "public_visible": true,
      "difficulty_code": "beginner",
      "difficulty_label": "入门",
      "exercise_revision": 1,
      "training_category": "strength"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "55e8fa70-4981-5abc-b622-5bb8118ae313",
    "status": "DRAFT",
    "payload": {
      "goal": "心肺增强",
      "name": "K9 · 高手 · 稳速跑段",
      "sport": "running",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300,
          "intensity": {
            "max": 5.5,
            "min": 4,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 180,
          "intensity": {
            "max": 9.5,
            "min": 7.5,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 5.5,
            "min": 4,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 180,
          "intensity": {
            "max": 9.5,
            "min": 7.5,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 5.5,
            "min": 4,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 180,
          "intensity": {
            "max": 9.5,
            "min": 7.5,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 5.5,
            "min": 4,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 180,
          "intensity": {
            "max": 9.5,
            "min": 7.5,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 5.5,
            "min": 4,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 180,
          "intensity": {
            "max": 9.5,
            "min": 7.5,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 5.5,
            "min": 4,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300,
          "intensity": {
            "max": 5.5,
            "min": 4,
            "metric": "speed_kmh"
          }
        }
      ],
      "repeats": 1,
      "goal_code": "cardio_fitness",
      "media_url": "",
      "mode_type": "interval",
      "catalog_id": "58b739ba-1720-30db-b14d-e2f198925ca5",
      "difficulty": "高手",
      "catalog_code": "K9",
      "catalog_name": "跑步机",
      "public_visible": true,
      "difficulty_code": "advanced",
      "distance_meters": 0,
      "difficulty_label": "高手",
      "duration_seconds": 2100,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "6a3817ee-db11-580f-8696-3c02f05b28b9",
    "status": "DRAFT",
    "payload": {
      "goal": "日常健康",
      "name": "K7533W · 入门 · 双杖动作练习",
      "stages": [
        {
          "meters": 0,
          "seconds": 300,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 45,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 75,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 45,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 75,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 45,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 75,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 45,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 75,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 300,
          "targets": {}
        }
      ],
      "goal_code": "general_wellness",
      "media_url": "",
      "mode_type": "interval",
      "catalog_id": "5ff7ce17-b480-348a-8766-2d9cc670536d",
      "difficulty": "入门",
      "catalog_code": "K7533W",
      "catalog_name": "滑雪训练器 （风阻）",
      "difficulty_code": "beginner",
      "distance_meters": 0,
      "difficulty_label": "入门",
      "duration_seconds": 1080
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "6ad02ec1-b560-5780-bf8d-afac3fc0fc1c",
    "status": "DRAFT",
    "payload": {
      "goal": "耐力",
      "name": "K7190W · 进阶 · 相同输出分段",
      "sport": "rowing",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300,
          "intensity": {
            "max": 20,
            "min": 17,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 300,
          "intensity": {
            "max": 24,
            "min": 20,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 20,
            "min": 17,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 300,
          "intensity": {
            "max": 24,
            "min": 20,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 20,
            "min": 17,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 300,
          "intensity": {
            "max": 24,
            "min": 20,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 20,
            "min": 17,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300,
          "intensity": {
            "max": 20,
            "min": 17,
            "metric": "stroke_rate"
          }
        }
      ],
      "repeats": 1,
      "goal_code": "endurance",
      "media_url": "",
      "mode_type": "interval",
      "catalog_id": "27629e62-4e4e-382a-a676-f806f82fb348",
      "difficulty": "进阶",
      "catalog_code": "K7190W",
      "catalog_name": "风阻划船机",
      "public_visible": true,
      "difficulty_code": "intermediate",
      "distance_meters": 0,
      "difficulty_label": "进阶",
      "duration_seconds": 1860,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "6b62aa33-0cb1-54e2-899d-d5edc20ed8ae",
    "status": "PUBLISHED",
    "payload": {
      "goal": "力量提升",
      "name": "K801 · 高手 · 坐姿胸推力量组",
      "sets": [
        {
          "by": "reps",
          "load": {
            "kind": "kg",
            "basis": "total"
          },
          "max_reps": 10,
          "min_reps": 6,
          "rest_seconds": 150
        },
        {
          "by": "reps",
          "load": {
            "kind": "kg",
            "basis": "total"
          },
          "max_reps": 10,
          "min_reps": 6,
          "rest_seconds": 150
        },
        {
          "by": "reps",
          "load": {
            "kind": "kg",
            "basis": "total"
          },
          "max_reps": 10,
          "min_reps": 6,
          "rest_seconds": 150
        },
        {
          "by": "reps",
          "load": {
            "kind": "kg",
            "basis": "total"
          },
          "max_reps": 10,
          "min_reps": 6,
          "rest_seconds": 0
        }
      ],
      "sport": "strength",
      "goal_code": "strength",
      "media_url": "",
      "catalog_id": "02084d85-d4d7-35c8-95a4-40e146c76f84",
      "difficulty": "高手",
      "exercise_id": "ef0b520b-2403-3b55-9c40-5ffb85b96deb",
      "catalog_code": "K801",
      "catalog_name": "胸推 / 肩推训练器",
      "exercise_name": "器械坐姿胸推",
      "public_visible": true,
      "difficulty_code": "advanced",
      "difficulty_label": "高手",
      "exercise_revision": 1,
      "training_category": "strength"
    },
    "revision": 1,
    "published_revision": 1
  },
  {
    "id": "71f4c169-e77c-4278-b9ee-bf5e5c259a2c",
    "status": "REVIEWING",
    "payload": {
      "goal": "心肺增强",
      "name": "跑步机有氧",
      "sport": "running",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 60,
          "intensity": {
            "max": 3,
            "min": 3,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 300,
          "intensity": {
            "max": 8,
            "min": 8,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 300,
          "intensity": {
            "max": 10,
            "min": 10,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 60,
          "intensity": {
            "max": 5,
            "min": 5,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 60,
          "intensity": {
            "max": 3,
            "min": 3,
            "metric": "speed_kmh"
          }
        }
      ],
      "repeats": 1,
      "goal_code": "cardio_fitness",
      "media_url": "",
      "mode_type": "continuous",
      "catalog_id": "25d5f983-afeb-31bd-97be-2853e42fcf5c",
      "difficulty": "入门",
      "catalog_code": "K7",
      "catalog_name": "跑步机",
      "public_visible": true,
      "difficulty_code": "beginner",
      "distance_meters": 0,
      "difficulty_label": "入门",
      "duration_seconds": 780,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "801c8a0a-972d-51b7-aeac-8723e90e4db6",
    "status": "DRAFT",
    "payload": {
      "goal": "日常健康",
      "name": "K3 · 入门 · 前向低阻稳踩",
      "sport": "elliptical",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300
        },
        {
          "by": "time",
          "phase": "work",
          "target": 600
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300
        }
      ],
      "repeats": 1,
      "goal_code": "general_wellness",
      "media_url": "",
      "mode_type": "continuous",
      "catalog_id": "e2b51000-65d9-3afe-bb1d-80e96e13cd51",
      "difficulty": "入门",
      "catalog_code": "K3",
      "catalog_name": "轨道椭圆车",
      "public_visible": true,
      "difficulty_code": "beginner",
      "distance_meters": 0,
      "difficulty_label": "入门",
      "duration_seconds": 1200,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "84382e13-84a9-5c34-944a-0f9ec6abf04b",
    "status": "DRAFT",
    "payload": {
      "goal": "心肺增强",
      "name": "K2 · 高手 · 靠背快慢交替",
      "sport": "cycling",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300,
          "intensity": {
            "max": 60,
            "min": 50,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 240,
          "intensity": {
            "max": 80,
            "min": 70,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 60,
            "min": 50,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 240,
          "intensity": {
            "max": 80,
            "min": 70,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 60,
            "min": 50,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 240,
          "intensity": {
            "max": 80,
            "min": 70,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 60,
            "min": 50,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 240,
          "intensity": {
            "max": 80,
            "min": 70,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 60,
            "min": 50,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300,
          "intensity": {
            "max": 60,
            "min": 50,
            "metric": "cadence_rpm"
          }
        }
      ],
      "repeats": 1,
      "goal_code": "cardio_fitness",
      "media_url": "",
      "mode_type": "interval",
      "catalog_id": "4f5a3b19-f054-36bc-a2ac-eae3a3bf2d5a",
      "difficulty": "高手",
      "catalog_code": "K2",
      "catalog_name": "卧式健身车",
      "public_visible": true,
      "difficulty_code": "advanced",
      "distance_meters": 0,
      "difficulty_label": "高手",
      "duration_seconds": 2040,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "910e3d31-4235-5ad8-8f84-0c1721921c9e",
    "status": "DRAFT",
    "payload": {
      "goal": "心肺增强",
      "name": "K8 · 高手 · 正向节奏递进",
      "stages": [
        {
          "meters": 0,
          "seconds": 300,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 120,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 90,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 120,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 90,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 120,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 90,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 120,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 90,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 120,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 90,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 120,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 90,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 300,
          "targets": {}
        }
      ],
      "goal_code": "cardio_fitness",
      "media_url": "",
      "mode_type": "interval",
      "catalog_id": "00dbd0bc-d481-3487-b31a-a1e7657c9a49",
      "difficulty": "高手",
      "catalog_code": "K8",
      "catalog_name": "楼梯机",
      "difficulty_code": "advanced",
      "distance_meters": 0,
      "difficulty_label": "高手",
      "duration_seconds": 1860
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "92641de8-fe7d-530d-b8e4-6a7ede74d686",
    "status": "DRAFT",
    "payload": {
      "goal": "耐力",
      "name": "K2 · 进阶 · 靠背耐力骑",
      "sport": "cycling",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300,
          "intensity": {
            "max": 60,
            "min": 50,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 1020,
          "intensity": {
            "max": 70,
            "min": 60,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300,
          "intensity": {
            "max": 60,
            "min": 50,
            "metric": "cadence_rpm"
          }
        }
      ],
      "repeats": 1,
      "goal_code": "endurance",
      "media_url": "",
      "mode_type": "continuous",
      "catalog_id": "4f5a3b19-f054-36bc-a2ac-eae3a3bf2d5a",
      "difficulty": "进阶",
      "catalog_code": "K2",
      "catalog_name": "卧式健身车",
      "public_visible": true,
      "difficulty_code": "intermediate",
      "distance_meters": 0,
      "difficulty_label": "进阶",
      "duration_seconds": 1620,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "9352562f-f818-5c43-8b87-fea49c10aec8",
    "status": "DRAFT",
    "payload": {
      "goal": "日常健康",
      "name": "K9 · 入门 · 持续快走",
      "sport": "running",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300,
          "intensity": {
            "max": 3.2,
            "min": 2.4,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 600,
          "intensity": {
            "max": 4.8,
            "min": 3.2,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300,
          "intensity": {
            "max": 3.2,
            "min": 2.4,
            "metric": "speed_kmh"
          }
        }
      ],
      "repeats": 1,
      "goal_code": "general_wellness",
      "media_url": "",
      "mode_type": "continuous",
      "catalog_id": "58b739ba-1720-30db-b14d-e2f198925ca5",
      "difficulty": "入门",
      "catalog_code": "K9",
      "catalog_name": "跑步机",
      "public_visible": true,
      "difficulty_code": "beginner",
      "distance_meters": 0,
      "difficulty_label": "入门",
      "duration_seconds": 1200,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "937ba4cd-c0da-516f-9ecf-655c93a82659",
    "status": "DRAFT",
    "payload": {
      "goal": "日常健康",
      "name": "K6 · 入门 · 坐姿平路骑",
      "sport": "cycling",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300,
          "intensity": {
            "max": 60,
            "min": 50,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 840,
          "intensity": {
            "max": 75,
            "min": 65,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300,
          "intensity": {
            "max": 60,
            "min": 50,
            "metric": "cadence_rpm"
          }
        }
      ],
      "repeats": 1,
      "goal_code": "general_wellness",
      "media_url": "",
      "mode_type": "continuous",
      "catalog_id": "3a6eae84-5139-38a1-9c13-c08271f2a969",
      "difficulty": "入门",
      "catalog_code": "K6",
      "catalog_name": "动感单车",
      "public_visible": true,
      "difficulty_code": "beginner",
      "distance_meters": 0,
      "difficulty_label": "入门",
      "duration_seconds": 1440,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "94d8bc88-d616-59a9-91f8-5484244c0c6c",
    "status": "DRAFT",
    "payload": {
      "goal": "心肺增强",
      "name": "K7190W · 高手 · 短划功率间歇",
      "sport": "rowing",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300,
          "intensity": {
            "max": 21,
            "min": 18,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 90,
          "intensity": {
            "max": 28,
            "min": 24,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 90,
          "intensity": {
            "max": 21,
            "min": 18,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 90,
          "intensity": {
            "max": 28,
            "min": 24,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 90,
          "intensity": {
            "max": 21,
            "min": 18,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 90,
          "intensity": {
            "max": 28,
            "min": 24,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 90,
          "intensity": {
            "max": 21,
            "min": 18,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 90,
          "intensity": {
            "max": 28,
            "min": 24,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 90,
          "intensity": {
            "max": 21,
            "min": 18,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 90,
          "intensity": {
            "max": 28,
            "min": 24,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 90,
          "intensity": {
            "max": 21,
            "min": 18,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 90,
          "intensity": {
            "max": 28,
            "min": 24,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 90,
          "intensity": {
            "max": 21,
            "min": 18,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 90,
          "intensity": {
            "max": 28,
            "min": 24,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 90,
          "intensity": {
            "max": 21,
            "min": 18,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300,
          "intensity": {
            "max": 21,
            "min": 18,
            "metric": "stroke_rate"
          }
        }
      ],
      "repeats": 1,
      "goal_code": "cardio_fitness",
      "media_url": "",
      "mode_type": "interval",
      "catalog_id": "27629e62-4e4e-382a-a676-f806f82fb348",
      "difficulty": "高手",
      "catalog_code": "K7190W",
      "catalog_name": "风阻划船机",
      "public_visible": true,
      "difficulty_code": "advanced",
      "distance_meters": 0,
      "difficulty_label": "高手",
      "duration_seconds": 1860,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "9b80a194-4c3d-5d5a-b5b1-cd807cdb46c5",
    "status": "DRAFT",
    "payload": {
      "goal": "心肺增强",
      "name": "K1 · 高手 · 坐姿快频间歇",
      "sport": "cycling",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300,
          "intensity": {
            "max": 65,
            "min": 55,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 120,
          "intensity": {
            "max": 90,
            "min": 80,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 65,
            "min": 55,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 120,
          "intensity": {
            "max": 90,
            "min": 80,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 65,
            "min": 55,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 120,
          "intensity": {
            "max": 90,
            "min": 80,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 65,
            "min": 55,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 120,
          "intensity": {
            "max": 90,
            "min": 80,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 65,
            "min": 55,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 120,
          "intensity": {
            "max": 90,
            "min": 80,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 65,
            "min": 55,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 120,
          "intensity": {
            "max": 90,
            "min": 80,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 65,
            "min": 55,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300,
          "intensity": {
            "max": 65,
            "min": 55,
            "metric": "cadence_rpm"
          }
        }
      ],
      "repeats": 1,
      "goal_code": "cardio_fitness",
      "media_url": "",
      "mode_type": "interval",
      "catalog_id": "c1b4b762-1bd3-3a3d-84c3-69ac7ef0add4",
      "difficulty": "高手",
      "catalog_code": "K1",
      "catalog_name": "立式健身车",
      "public_visible": true,
      "difficulty_code": "advanced",
      "distance_meters": 0,
      "difficulty_label": "高手",
      "duration_seconds": 2040,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "9d6de366-e3f1-5b88-8915-d8697bc39fb5",
    "status": "DRAFT",
    "payload": {
      "goal": "耐力",
      "name": "K8 · 进阶 · 正向稳节奏间歇",
      "stages": [
        {
          "meters": 0,
          "seconds": 300,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 90,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 90,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 90,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 90,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 90,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 90,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 90,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 90,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 90,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 90,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 300,
          "targets": {}
        }
      ],
      "goal_code": "endurance",
      "media_url": "",
      "mode_type": "interval",
      "catalog_id": "00dbd0bc-d481-3487-b31a-a1e7657c9a49",
      "difficulty": "进阶",
      "catalog_code": "K8",
      "catalog_name": "楼梯机",
      "difficulty_code": "intermediate",
      "distance_meters": 0,
      "difficulty_label": "进阶",
      "duration_seconds": 1500
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "9f1f44d2-454b-519f-8045-467ba1ca4c5e",
    "status": "DRAFT",
    "payload": {
      "goal": "日常健康",
      "name": "K801 · 入门 · 坐姿胸推技术组",
      "sets": [
        {
          "by": "reps",
          "load": {
            "kind": "kg",
            "basis": "total"
          },
          "max_reps": 12,
          "min_reps": 10,
          "rest_seconds": 90
        },
        {
          "by": "reps",
          "load": {
            "kind": "kg",
            "basis": "total"
          },
          "max_reps": 12,
          "min_reps": 10,
          "rest_seconds": 0
        }
      ],
      "sport": "strength",
      "goal_code": "general_wellness",
      "media_url": "",
      "catalog_id": "02084d85-d4d7-35c8-95a4-40e146c76f84",
      "difficulty": "入门",
      "exercise_id": "ef0b520b-2403-3b55-9c40-5ffb85b96deb",
      "catalog_code": "K801",
      "catalog_name": "胸推 / 肩推训练器",
      "exercise_name": "器械坐姿胸推",
      "public_visible": true,
      "difficulty_code": "beginner",
      "difficulty_label": "入门",
      "exercise_revision": 1,
      "training_category": "strength"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "b7e11cb1-33a6-5df8-8a9d-c19d038f5ae7",
    "status": "DRAFT",
    "payload": {
      "goal": "日常健康",
      "name": "K5 · 入门 · 低划频技法",
      "sport": "rowing",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300,
          "intensity": {
            "max": 20,
            "min": 16,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 600,
          "intensity": {
            "max": 22,
            "min": 18,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300,
          "intensity": {
            "max": 20,
            "min": 16,
            "metric": "stroke_rate"
          }
        }
      ],
      "repeats": 1,
      "goal_code": "general_wellness",
      "media_url": "",
      "mode_type": "continuous",
      "catalog_id": "1ab3c279-c3ce-33c1-8f70-283f2c3aa2f9",
      "difficulty": "入门",
      "catalog_code": "K5",
      "catalog_name": "划船机",
      "public_visible": true,
      "difficulty_code": "beginner",
      "distance_meters": 0,
      "difficulty_label": "入门",
      "duration_seconds": 1200,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "b995ef66-4775-5181-a84c-468fe5d91d11",
    "status": "DRAFT",
    "payload": {
      "goal": "心肺增强",
      "name": "K5 · 高手 · 可控高桨频间歇",
      "sport": "rowing",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300,
          "intensity": {
            "max": 22,
            "min": 18,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 120,
          "intensity": {
            "max": 28,
            "min": 24,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 22,
            "min": 18,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 120,
          "intensity": {
            "max": 28,
            "min": 24,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 22,
            "min": 18,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 120,
          "intensity": {
            "max": 28,
            "min": 24,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 22,
            "min": 18,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 120,
          "intensity": {
            "max": 28,
            "min": 24,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 22,
            "min": 18,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 120,
          "intensity": {
            "max": 28,
            "min": 24,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 22,
            "min": 18,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 120,
          "intensity": {
            "max": 28,
            "min": 24,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 22,
            "min": 18,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300,
          "intensity": {
            "max": 22,
            "min": 18,
            "metric": "stroke_rate"
          }
        }
      ],
      "repeats": 1,
      "goal_code": "cardio_fitness",
      "media_url": "",
      "mode_type": "interval",
      "catalog_id": "1ab3c279-c3ce-33c1-8f70-283f2c3aa2f9",
      "difficulty": "高手",
      "catalog_code": "K5",
      "catalog_name": "划船机",
      "public_visible": true,
      "difficulty_code": "advanced",
      "distance_meters": 0,
      "difficulty_label": "高手",
      "duration_seconds": 2040,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "bdca7873-48a0-56b9-a079-a5302724e1a3",
    "status": "PUBLISHED",
    "payload": {
      "goal": "力量提升",
      "name": "K805 · 进阶 · 正握辅助引体增量",
      "sets": [
        {
          "by": "reps",
          "load": {
            "kind": "assistance_kg"
          },
          "max_reps": 10,
          "min_reps": 6,
          "rest_seconds": 120
        },
        {
          "by": "reps",
          "load": {
            "kind": "assistance_kg"
          },
          "max_reps": 10,
          "min_reps": 6,
          "rest_seconds": 120
        },
        {
          "by": "reps",
          "load": {
            "kind": "assistance_kg"
          },
          "max_reps": 10,
          "min_reps": 6,
          "rest_seconds": 0
        }
      ],
      "sport": "strength",
      "goal_code": "strength",
      "media_url": "",
      "catalog_id": "2176dc1b-073d-3128-8de2-5b97511ee1cf",
      "difficulty": "进阶",
      "exercise_id": "a67fa8a2-cb1b-3eb9-977e-d7074c95c2bd",
      "catalog_code": "K805",
      "catalog_name": "辅助引体向上训练器",
      "exercise_name": "器械辅助正握引体向上",
      "public_visible": true,
      "difficulty_code": "intermediate",
      "difficulty_label": "进阶",
      "exercise_revision": 1,
      "training_category": "strength"
    },
    "revision": 1,
    "published_revision": 1
  },
  {
    "id": "c45b8923-86b6-50bf-a4a8-8e51910ce506",
    "status": "DRAFT",
    "payload": {
      "goal": "耐力",
      "name": "K5 · 进阶 · 划频节奏切换",
      "sport": "rowing",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300,
          "intensity": {
            "max": 20,
            "min": 17,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 180,
          "intensity": {
            "max": 24,
            "min": 21,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 20,
            "min": 17,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 180,
          "intensity": {
            "max": 24,
            "min": 21,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 20,
            "min": 17,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 180,
          "intensity": {
            "max": 24,
            "min": 21,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 20,
            "min": 17,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 180,
          "intensity": {
            "max": 24,
            "min": 21,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 20,
            "min": 17,
            "metric": "stroke_rate"
          }
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300,
          "intensity": {
            "max": 20,
            "min": 17,
            "metric": "stroke_rate"
          }
        }
      ],
      "repeats": 1,
      "goal_code": "endurance",
      "media_url": "",
      "mode_type": "interval",
      "catalog_id": "1ab3c279-c3ce-33c1-8f70-283f2c3aa2f9",
      "difficulty": "进阶",
      "catalog_code": "K5",
      "catalog_name": "划船机",
      "public_visible": true,
      "difficulty_code": "intermediate",
      "distance_meters": 0,
      "difficulty_label": "进阶",
      "duration_seconds": 1800,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "c902913b-cf80-55d1-af81-0496d156253f",
    "status": "PUBLISHED",
    "payload": {
      "goal": "力量提升",
      "name": "K805 · 高手 · 正握辅助引体力量组",
      "sets": [
        {
          "by": "reps",
          "load": {
            "kind": "assistance_kg"
          },
          "max_reps": 8,
          "min_reps": 5,
          "rest_seconds": 150
        },
        {
          "by": "reps",
          "load": {
            "kind": "assistance_kg"
          },
          "max_reps": 8,
          "min_reps": 5,
          "rest_seconds": 150
        },
        {
          "by": "reps",
          "load": {
            "kind": "assistance_kg"
          },
          "max_reps": 8,
          "min_reps": 5,
          "rest_seconds": 150
        },
        {
          "by": "reps",
          "load": {
            "kind": "assistance_kg"
          },
          "max_reps": 8,
          "min_reps": 5,
          "rest_seconds": 0
        }
      ],
      "sport": "strength",
      "goal_code": "strength",
      "media_url": "",
      "catalog_id": "2176dc1b-073d-3128-8de2-5b97511ee1cf",
      "difficulty": "高手",
      "exercise_id": "a67fa8a2-cb1b-3eb9-977e-d7074c95c2bd",
      "catalog_code": "K805",
      "catalog_name": "辅助引体向上训练器",
      "exercise_name": "器械辅助正握引体向上",
      "public_visible": true,
      "difficulty_code": "advanced",
      "difficulty_label": "高手",
      "exercise_revision": 1,
      "training_category": "strength"
    },
    "revision": 1,
    "published_revision": 1
  },
  {
    "id": "d01c4acd-a43c-5f0b-bf3f-fc801b9c824c",
    "status": "DRAFT",
    "payload": {
      "goal": "力量提升",
      "name": "K710M1 · 高手 · 史密斯深蹲力量组",
      "sets": [
        {
          "by": "reps",
          "load": {
            "kind": "choose"
          },
          "max_reps": 8,
          "min_reps": 6,
          "rest_seconds": 180
        },
        {
          "by": "reps",
          "load": {
            "kind": "choose"
          },
          "max_reps": 8,
          "min_reps": 6,
          "rest_seconds": 180
        },
        {
          "by": "reps",
          "load": {
            "kind": "choose"
          },
          "max_reps": 8,
          "min_reps": 6,
          "rest_seconds": 180
        },
        {
          "by": "reps",
          "load": {
            "kind": "choose"
          },
          "max_reps": 8,
          "min_reps": 6,
          "rest_seconds": 0
        }
      ],
      "sport": "strength",
      "goal_code": "strength",
      "media_url": "",
      "catalog_id": "2078054c-c94f-3994-aa76-baa9059a0443",
      "difficulty": "高手",
      "exercise_id": "5c0b2f96-8fe1-3770-a938-2600acd63d6f",
      "catalog_code": "K710M1",
      "catalog_name": "史密斯训练器",
      "exercise_name": "史密斯深蹲",
      "public_visible": true,
      "difficulty_code": "advanced",
      "difficulty_label": "高手",
      "exercise_revision": 1,
      "training_category": "strength"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "d0aeaf7a-a2e9-5b7f-b1bd-3f84ffa7f3cd",
    "status": "DRAFT",
    "payload": {
      "goal": "日常健康",
      "name": "K2 · 入门 · 靠背轻骑",
      "sport": "cycling",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300,
          "intensity": {
            "max": 55,
            "min": 45,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "work",
          "target": 600,
          "intensity": {
            "max": 60,
            "min": 50,
            "metric": "cadence_rpm"
          }
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300,
          "intensity": {
            "max": 55,
            "min": 45,
            "metric": "cadence_rpm"
          }
        }
      ],
      "repeats": 1,
      "goal_code": "general_wellness",
      "media_url": "",
      "mode_type": "continuous",
      "catalog_id": "4f5a3b19-f054-36bc-a2ac-eae3a3bf2d5a",
      "difficulty": "入门",
      "catalog_code": "K2",
      "catalog_name": "卧式健身车",
      "public_visible": true,
      "difficulty_code": "beginner",
      "distance_meters": 0,
      "difficulty_label": "入门",
      "duration_seconds": 1200,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "d828e398-bf66-55cd-a2ff-bfd33f3c8038",
    "status": "DRAFT",
    "payload": {
      "goal": "耐力",
      "name": "K3 · 进阶 · 前向节奏切换",
      "sport": "elliptical",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300
        },
        {
          "by": "time",
          "phase": "work",
          "target": 180
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120
        },
        {
          "by": "time",
          "phase": "work",
          "target": 180
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120
        },
        {
          "by": "time",
          "phase": "work",
          "target": 180
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120
        },
        {
          "by": "time",
          "phase": "work",
          "target": 180
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300
        }
      ],
      "repeats": 1,
      "goal_code": "endurance",
      "media_url": "",
      "mode_type": "interval",
      "catalog_id": "e2b51000-65d9-3afe-bb1d-80e96e13cd51",
      "difficulty": "进阶",
      "catalog_code": "K3",
      "catalog_name": "轨道椭圆车",
      "public_visible": true,
      "difficulty_code": "intermediate",
      "distance_meters": 0,
      "difficulty_label": "进阶",
      "duration_seconds": 1800,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "d91c44f5-035a-55d9-982e-6df32e331e8a",
    "status": "DRAFT",
    "payload": {
      "goal": "耐力",
      "name": "KS · 进阶 · 两段 500 米走跑",
      "sport": "running",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300,
          "intensity": {
            "max": 3.5,
            "min": 2.5,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "distance",
          "phase": "work",
          "target": 500,
          "intensity": {
            "max": 6,
            "min": 4.5,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 3.8,
            "min": 2.8,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "distance",
          "phase": "work",
          "target": 500,
          "intensity": {
            "max": 6,
            "min": 4.5,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300,
          "intensity": {
            "max": 3.5,
            "min": 2.5,
            "metric": "speed_kmh"
          }
        }
      ],
      "repeats": 1,
      "goal_code": "endurance",
      "media_url": "",
      "mode_type": "interval",
      "catalog_id": "f6986584-fb72-4c89-a014-5926d0a336c3",
      "difficulty": "进阶",
      "catalog_code": "KS",
      "catalog_name": "家用跑步机",
      "public_visible": true,
      "difficulty_code": "intermediate",
      "distance_meters": 1000,
      "difficulty_label": "进阶",
      "duration_seconds": 720,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "d9cd2cdd-0cae-5710-9023-7043662f3681",
    "status": "DRAFT",
    "payload": {
      "goal": "日常健康",
      "name": "K4 · 入门 · 扶握前向匀速",
      "sport": "elliptical",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300
        },
        {
          "by": "time",
          "phase": "work",
          "target": 720
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300
        }
      ],
      "repeats": 1,
      "goal_code": "general_wellness",
      "media_url": "",
      "mode_type": "continuous",
      "catalog_id": "16e8938e-adba-3f39-b4f9-97ec8203c495",
      "difficulty": "入门",
      "catalog_code": "K4",
      "catalog_name": "悬臂式椭圆车",
      "public_visible": true,
      "difficulty_code": "beginner",
      "distance_meters": 0,
      "difficulty_label": "入门",
      "duration_seconds": 1320,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "dabaab46-35eb-5d08-b3a6-e1414aa908ff",
    "status": "DRAFT",
    "payload": {
      "goal": "日常健康",
      "name": "KS · 入门 · 400 米稳走",
      "sport": "running",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300,
          "intensity": {
            "max": 3,
            "min": 2,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "distance",
          "phase": "work",
          "target": 400,
          "intensity": {
            "max": 4.2,
            "min": 3,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300,
          "intensity": {
            "max": 3,
            "min": 2,
            "metric": "speed_kmh"
          }
        }
      ],
      "repeats": 1,
      "goal_code": "general_wellness",
      "media_url": "",
      "mode_type": "continuous",
      "catalog_id": "f6986584-fb72-4c89-a014-5926d0a336c3",
      "difficulty": "入门",
      "catalog_code": "KS",
      "catalog_name": "家用跑步机",
      "public_visible": true,
      "difficulty_code": "beginner",
      "distance_meters": 400,
      "difficulty_label": "入门",
      "duration_seconds": 600,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "ea8da896-f6ed-50a1-9639-5b591a052b28",
    "status": "DRAFT",
    "payload": {
      "goal": "心肺增强",
      "name": "KS · 高手 · 三段 600 米节奏跑",
      "sport": "running",
      "stages": [
        {
          "by": "time",
          "phase": "warmup",
          "target": 300,
          "intensity": {
            "max": 4,
            "min": 3,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "distance",
          "phase": "work",
          "target": 600,
          "intensity": {
            "max": 7.5,
            "min": 6,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 4.5,
            "min": 3.2,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "distance",
          "phase": "work",
          "target": 600,
          "intensity": {
            "max": 7.5,
            "min": 6,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "recovery",
          "target": 120,
          "intensity": {
            "max": 4.5,
            "min": 3.2,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "distance",
          "phase": "work",
          "target": 600,
          "intensity": {
            "max": 7.5,
            "min": 6,
            "metric": "speed_kmh"
          }
        },
        {
          "by": "time",
          "phase": "cooldown",
          "target": 300,
          "intensity": {
            "max": 3.5,
            "min": 2.5,
            "metric": "speed_kmh"
          }
        }
      ],
      "repeats": 1,
      "goal_code": "cardio_fitness",
      "media_url": "",
      "mode_type": "interval",
      "catalog_id": "f6986584-fb72-4c89-a014-5926d0a336c3",
      "difficulty": "高手",
      "catalog_code": "KS",
      "catalog_name": "家用跑步机",
      "public_visible": true,
      "difficulty_code": "advanced",
      "distance_meters": 1800,
      "difficulty_label": "高手",
      "duration_seconds": 840,
      "training_category": "aerobic"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "efcc618d-ceeb-5590-b4cf-d264d02710bc",
    "status": "DRAFT",
    "payload": {
      "goal": "力量提升",
      "name": "K710M1 · 进阶 · 史密斯深蹲耐量组",
      "sets": [
        {
          "by": "reps",
          "load": {
            "kind": "choose"
          },
          "max_reps": 10,
          "min_reps": 8,
          "rest_seconds": 150
        },
        {
          "by": "reps",
          "load": {
            "kind": "choose"
          },
          "max_reps": 10,
          "min_reps": 8,
          "rest_seconds": 150
        },
        {
          "by": "reps",
          "load": {
            "kind": "choose"
          },
          "max_reps": 10,
          "min_reps": 8,
          "rest_seconds": 0
        }
      ],
      "sport": "strength",
      "goal_code": "strength",
      "media_url": "",
      "catalog_id": "2078054c-c94f-3994-aa76-baa9059a0443",
      "difficulty": "进阶",
      "exercise_id": "5c0b2f96-8fe1-3770-a938-2600acd63d6f",
      "catalog_code": "K710M1",
      "catalog_name": "史密斯训练器",
      "exercise_name": "史密斯深蹲",
      "public_visible": true,
      "difficulty_code": "intermediate",
      "difficulty_label": "进阶",
      "exercise_revision": 1,
      "training_category": "strength"
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "f00a153a-1f33-586e-b022-e1a3511a511a",
    "status": "DRAFT",
    "payload": {
      "goal": "心肺增强",
      "name": "K7533W · 高手 · 双杖输出间歇",
      "stages": [
        {
          "meters": 0,
          "seconds": 300,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 150,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 90,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 150,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 90,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 150,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 90,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 150,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 90,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 150,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 90,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 300,
          "targets": {}
        }
      ],
      "goal_code": "cardio_fitness",
      "media_url": "",
      "mode_type": "interval",
      "catalog_id": "5ff7ce17-b480-348a-8766-2d9cc670536d",
      "difficulty": "高手",
      "catalog_code": "K7533W",
      "catalog_name": "滑雪训练器 （风阻）",
      "difficulty_code": "advanced",
      "distance_meters": 0,
      "difficulty_label": "高手",
      "duration_seconds": 1800
    },
    "revision": 1,
    "published_revision": null
  },
  {
    "id": "f1e1842f-5fce-586c-a79a-3ec0ddff32e1",
    "status": "DRAFT",
    "payload": {
      "goal": "耐力",
      "name": "K7533W · 进阶 · 双杖稳定分段",
      "stages": [
        {
          "meters": 0,
          "seconds": 300,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 120,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 90,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 120,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 90,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 120,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 90,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 120,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 90,
          "targets": {}
        },
        {
          "meters": 0,
          "seconds": 300,
          "targets": {}
        }
      ],
      "goal_code": "endurance",
      "media_url": "",
      "mode_type": "interval",
      "catalog_id": "5ff7ce17-b480-348a-8766-2d9cc670536d",
      "difficulty": "进阶",
      "catalog_code": "K7533W",
      "catalog_name": "滑雪训练器 （风阻）",
      "difficulty_code": "intermediate",
      "distance_meters": 0,
      "difficulty_label": "进阶",
      "duration_seconds": 1440
    },
    "revision": 1,
    "published_revision": null
  }
]
$snapshot$::jsonb) AS x(id uuid, revision bigint, status text, payload jsonb, published_revision bigint);
INSERT INTO mode_template_revision SELECT id,revision,payload FROM mode_template;

DO $verify$
BEGIN
    IF (SELECT count(*) FROM mode_template) <> 49
       OR (SELECT count(*) FROM mode_template WHERE status='DRAFT') <> 45
       OR (SELECT count(*) FROM mode_template WHERE status='REVIEWING') <> 1
       OR (SELECT count(*) FROM mode_template WHERE status='PUBLISHED' AND published=payload) <> 3
       OR (SELECT count(DISTINCT payload->>'catalog_id') FROM mode_template) <> 16
       OR EXISTS (SELECT FROM mode_template WHERE (status='PUBLISHED') <> (published_revision IS NOT NULL)) THEN
        RAISE EXCEPTION 'KPower mode template snapshot failed validation';
    END IF;
END
$verify$;
