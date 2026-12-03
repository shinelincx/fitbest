#!/usr/bin/env bash
set -euo pipefail

path=$1 project=$2 phase=$3
approved_controls=${4:-}
expected_revision=${5:-}
member_test_since=${6:-}
[[ $path =~ ^/[a-zA-Z0-9_./-]+$ && $path != *..* && $path != / ]]
[[ $project =~ ^[a-z0-9][a-z0-9_-]*$ && ( $phase == bind || $phase == verify || $phase == member-verify || $phase == member-expand ) ]]
[[ -z $approved_controls || ( $phase != bind && $approved_controls =~ ^000000:(OPEN|LOCK|UNLOCK)(,000000:(OPEN|LOCK|UNLOCK)){0,2}$ ) ]]
[[ -z $member_test_since || ( $phase == member-verify && $member_test_since =~ ^[0-9]{10}$ ) ]]
expected_writes=false
if [[ -n $approved_controls ]]; then expected_writes=true; fi
mapfile -t postgres < <(docker ps -q --filter "label=com.docker.compose.project=$project" \
  --filter label=com.docker.compose.service=postgres)
mapfile -t api < <(docker ps -q --filter "label=com.docker.compose.project=$project" \
  --filter label=com.docker.compose.service=fitbest-server)
[[ ${#postgres[@]} == 1 && ${#api[@]} == 1 ]]
[[ -L $path/.fitbest-current && -r $path/.fitbest-locker-broker/vendor.env ]]
image=$(docker inspect --format '{{.Config.Image}}' "${api[0]}")
printf 'Running API image: %s\n' "$image"
if [[ $phase == member-* ]]; then
  [[ $expected_revision =~ ^[0-9a-f]{40}$ && $image == *":sha-$expected_revision" ]]
  [[ ,$approved_controls, == *,000000:OPEN,* ]]
fi
docker exec "${api[0]}" sh -c '
  test "$FITBEST_LOCKER_MQTT_PROTOCOL" = vendor &&
  case "$FITBEST_LOCKER_MQTT_URI" in ssl://*:28883) ;; *) exit 1;; esac &&
  test "$FITBEST_LOCKER_MQTT_USERNAME" = fitbest-sh002-monitor &&
  test -n "$FITBEST_LOCKER_MQTT_CA_BASE64" &&
  test "$FITBEST_LOCKER_MQTT_NO_LOCK_STATE_DEVICES" = 000000 &&
  test "$FITBEST_LOCKER_MQTT_ALLOW_LOCAL_PLAINTEXT" = false &&
  test "$FITBEST_LOCKER_MQTT_ALLOW_VENDOR_WRITES" = "$1" &&
  test "$FITBEST_LOCKER_VERIFIED_DEVICE_ACTIONS" = "$2"
' sh "$expected_writes" "$approved_controls"
printf 'Active application TLS with SH002 lock telemetry disabled. Approved controls: %s\n' "${approved_controls:-none}"
pg() {
  docker exec -i "${postgres[0]}" sh -c 'exec psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"' sh "$@"
}

if [[ $phase == member-* ]]; then
  migrated=$(pg -At <<'SQL'
SELECT EXISTS (SELECT 1 FROM flyway_schema_history WHERE version='33' AND success
               AND script='V33__locker_open_acknowledgement.sql');
SQL
)
  [[ $migrated == t ]]
  printf 'Verified V33 locker acknowledgement migration.\n'
fi

if [[ $phase == bind ]]; then
  pg <<'SQL'
BEGIN;
DO $$
DECLARE
  store uuid;
  cabinet uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM flyway_schema_history WHERE version='29' AND success) THEN
    RAISE EXCEPTION 'Locker V29 not deployed';
  END IF;
  SELECT id INTO STRICT store FROM gyms WHERE code='SH002';
  IF EXISTS (SELECT 1 FROM locker_cabinets WHERE device_key='000000' AND gym_id<>store) THEN
    RAISE EXCEPTION 'Device code already assigned to another store';
  END IF;
  SELECT id INTO cabinet FROM locker_cabinets WHERE gym_id=store AND device_key='000000' FOR UPDATE;
  IF cabinet IS NULL THEN
    SELECT id INTO STRICT cabinet FROM locker_cabinets
      WHERE gym_id=store AND device_key='fitbest-pilot-sh002-test' AND NOT enabled AND NOT verified
      FOR UPDATE;
    IF EXISTS (SELECT 1 FROM locker_uses u JOIN locker_compartments b ON b.id=u.compartment_id
        WHERE b.cabinet_id=cabinet) OR
      EXISTS (SELECT 1 FROM locker_device_records WHERE cabinet_id=cabinet) OR
      EXISTS (SELECT 1 FROM locker_device_operations WHERE cabinet_id=cabinet) THEN
      RAISE EXCEPTION 'Pilot placeholder has real usage or history';
    END IF;
    UPDATE locker_compartments SET dedicated=false WHERE cabinet_id=cabinet;
    UPDATE locker_cabinets SET device_key='000000',name='SH002 真机储物柜'
      WHERE id=cabinet;
  END IF;
  IF EXISTS (SELECT 1 FROM locker_cabinets WHERE id=cabinet AND (enabled OR verified)) THEN
    RAISE EXCEPTION 'Pilot cabinet has device writes enabled';
  END IF;
END
$$;
COMMIT;
SQL
  printf 'Bound the existing disabled SH002 pilot entry to device 000000.\n'
fi

if [[ $phase == member-expand ]]; then
  pg <<'SQL'
BEGIN;
DO $$
DECLARE
  store uuid;
  cabinet uuid;
  inventory timestamptz;
  lock_numbers integer[];
BEGIN
  SELECT id INTO STRICT store FROM gyms WHERE code='SH002' AND status='active';
  PERFORM pg_advisory_xact_lock(hashtextextended(store::text,2801));
  SELECT c.id,c.inventory_at INTO STRICT cabinet,inventory FROM locker_cabinets c
  WHERE c.gym_id=store AND c.device_key='000000' AND c.enabled AND c.verified AND c.free_state='0'
    AND c.device_state='开启' AND c.device_state_error IS NULL AND c.inventory_error IS NULL
    AND c.last_seen_at>=clock_timestamp()-interval '45 seconds'
    AND c.inventory_at>=clock_timestamp()-interval '45 seconds' FOR UPDATE;

  SELECT array_agg(lock_no ORDER BY lock_no) INTO lock_numbers FROM locker_compartments
  WHERE cabinet_id=cabinet AND present AND observed_at=inventory AND vendor_box_id IS NOT NULL;
  IF lock_numbers IS DISTINCT FROM ARRAY[1,2,3,4,5,6] OR
     NOT EXISTS (SELECT 1 FROM locker_compartments WHERE cabinet_id=cabinet AND lock_no=1 AND dedicated) OR
     EXISTS (SELECT 1 FROM locker_compartments WHERE cabinet_id=cabinet AND dedicated AND lock_no NOT BETWEEN 1 AND 6) THEN
    RAISE EXCEPTION 'SH002 live locker inventory does not match the approved six-box scope';
  END IF;
  IF EXISTS (SELECT 1 FROM locker_device_operations WHERE cabinet_id=cabinet
      AND state IN ('pending','unknown') AND reconciled_at IS NULL) OR
     EXISTS (
       SELECT 1 FROM locker_compartments b WHERE b.cabinet_id=cabinet AND b.lock_no BETWEEN 2 AND 6 AND NOT b.dedicated
       AND (b.vendor_state IS DISTINCT FROM '0' OR b.vendor_occupied IS DISTINCT FROM false
          OR EXISTS (SELECT 1 FROM locker_uses u WHERE u.compartment_id=b.id AND u.ended_at IS NULL))
     ) THEN
    RAISE EXCEPTION 'SH002 has an unresolved command or an additional box is not confirmed free';
  END IF;
  UPDATE locker_compartments SET dedicated=true
  WHERE cabinet_id=cabinet AND lock_no BETWEEN 2 AND 6 AND NOT dedicated;
END
$$;
COMMIT;
SQL
  printf 'Expanded SH002 member storage to the six confirmed dedicated boxes.\n'
fi

for _ in $(seq 1 26); do
  ready=$(pg -At -v phase="$phase" <<'SQL'
SELECT EXISTS (
  SELECT 1 FROM locker_cabinets c JOIN gyms g ON g.id=c.gym_id WHERE g.code='SH002'
    AND c.device_key='000000' AND c.free_state='0'
    AND ((:'phase' LIKE 'member-%' AND c.enabled AND c.verified
      AND EXISTS (SELECT 1 FROM locker_compartments b WHERE b.cabinet_id=c.id AND b.dedicated AND b.present AND b.lock_no=1))
      OR (:'phase' NOT LIKE 'member-%' AND NOT c.enabled AND NOT c.verified))
    AND c.last_seen_at > clock_timestamp()-interval '45 seconds'
    AND c.device_state IS NOT NULL AND c.device_state_error IS NULL
    AND c.device_state_at > clock_timestamp()-interval '45 seconds'
    AND c.inventory_at > clock_timestamp()-interval '45 seconds' AND c.inventory_error IS NULL
    AND c.lock_state_at IS NULL AND c.lock_state_error IS NULL
    AND (SELECT count(*) FROM locker_compartments WHERE cabinet_id=c.id AND present
        AND observed_at=c.inventory_at AND vendor_box_id IS NOT NULL AND lock_observed_at IS NULL
        AND unlocked IS NULL AND door_closed IS NULL)=6
    AND c.records_at > clock_timestamp()-interval '3 minutes' AND c.records_error IS NULL
    AND EXISTS (SELECT 1 FROM locker_device_records WHERE cabinet_id=c.id)
);
SQL
)
  if [[ $ready == t ]]; then break; fi
  sleep 4
done

pg -P pager=off <<'SQL'
SELECT
  c.device_key, c.device_state, c.last_seen_at AT TIME ZONE 'UTC' last_seen_utc,
  c.inventory_at AT TIME ZONE 'UTC' inventory_utc, c.records_at AT TIME ZONE 'UTC' record_sync_utc,
  c.inventory_error, c.device_state_error, c.records_error, c.lock_state_error,
  c.enabled, c.verified,
  (SELECT count(*) FROM locker_compartments b WHERE b.cabinet_id=c.id AND b.present AND b.observed_at=c.inventory_at) boxes,
  (SELECT count(*) FROM locker_device_records r WHERE r.cabinet_id=c.id) device_records,
  (SELECT count(*) FROM locker_device_operations o WHERE o.cabinet_id=c.id) device_writes
FROM locker_cabinets c JOIN gyms g ON g.id=c.gym_id
WHERE g.code='SH002' AND c.device_key='000000';
SQL

[[ $ready == t ]]
clients=$(emqx ctl clients list </dev/null 2>/dev/null || true)
grep -Eq 'Client[(]fitbest-locker-[0-9a-f-]+, username=fitbest-sh002-monitor, .*connected=true' <<< "$clients"
grep -Eq 'username=fitbest-sh002-cabinet, .*connected=true' <<< "$clients"
for route in actuator/health/readiness fit-best/store-lockers; do
  binding=$(docker port "${api[0]}" 8080/tcp | head -n1)
  port=${binding##*:}
  [[ $port =~ ^[0-9]+$ ]]
  curl -fsS --max-time 10 "http://127.0.0.1:$port/$route" >/dev/null
done
printf 'Accepted SH002 cabinet state, six current boxes and synchronized opening records through production.\n'

if [[ $phase == member-* ]]; then
  pg -P pager=off <<'SQL'
SELECT b.lock_no,b.dedicated,b.present,b.vendor_state,b.vendor_occupied,
  EXISTS (SELECT 1 FROM locker_uses u WHERE u.compartment_id=b.id AND u.ended_at IS NULL) AS member_use_active
FROM locker_compartments b JOIN locker_cabinets c ON c.id=b.cabinet_id JOIN gyms g ON g.id=c.gym_id
WHERE g.code='SH002' AND c.device_key='000000' AND b.present ORDER BY b.lock_no;
SQL
  scope=$(pg -At <<'SQL'
SELECT string_agg(b.lock_no::text,',' ORDER BY b.lock_no)
FROM locker_compartments b JOIN locker_cabinets c ON c.id=b.cabinet_id JOIN gyms g ON g.id=c.gym_id
WHERE g.code='SH002' AND c.device_key='000000' AND c.enabled AND c.verified AND b.present AND b.dedicated;
SQL
)
  printf 'SH002 member boxes: %s\n' "$scope"
  if [[ $phase == member-expand ]]; then [[ $scope == 1,2,3,4,5,6 ]]; fi
fi

if [[ -n $member_test_since ]]; then
  evidence=$(pg -At -v since="$member_test_since" <<'SQL'
SELECT count(*) FROM locker_uses u JOIN locker_compartments b ON b.id=u.compartment_id
JOIN locker_cabinets c ON c.id=b.cabinet_id JOIN gyms g ON g.id=c.gym_id
WHERE g.code='SH002' AND c.device_key='000000' AND b.lock_no=1 AND b.dedicated
  AND u.started_at >= to_timestamp(:'since'::bigint) AND u.end_reason='picked_up'
  AND EXISTS (SELECT 1 FROM locker_operations o WHERE o.use_id=u.id AND o.kind='deposit' AND o.state IN ('opened','acknowledged'))
  AND EXISTS (SELECT 1 FROM locker_operations o WHERE o.use_id=u.id AND o.kind='pickup' AND o.state IN ('opened','acknowledged'))
  AND EXISTS (SELECT 1 FROM locker_operations o WHERE o.use_id=u.id AND o.kind='finish' AND o.state='recorded');
SQL
)
  printf 'Completed SH002 box 1 member deposit, pickup and release cycles: %s\n' "$evidence"
  pg -P pager=off -v since="$member_test_since" <<'SQL'
SELECT b.present,b.vendor_state,b.vendor_occupied,b.observed_at AT TIME ZONE 'UTC' observed_utc
FROM locker_compartments b JOIN locker_cabinets c ON c.id=b.cabinet_id JOIN gyms g ON g.id=c.gym_id
WHERE g.code='SH002' AND c.device_key='000000' AND b.lock_no=1;
SELECT o.kind,o.state,count(*) FROM locker_operations o JOIN locker_uses u ON u.id=o.use_id
JOIN locker_compartments b ON b.id=u.compartment_id JOIN locker_cabinets c ON c.id=b.cabinet_id
JOIN gyms g ON g.id=c.gym_id
WHERE g.code='SH002' AND c.device_key='000000' AND b.lock_no=1
  AND o.started_at >= to_timestamp(:'since'::bigint)
GROUP BY o.kind,o.state ORDER BY o.kind,o.state;
SQL
  sample_uses=$(pg -At -v since="$member_test_since" <<'SQL'
SELECT u.id FROM locker_uses u JOIN locker_compartments b ON b.id=u.compartment_id
JOIN locker_cabinets c ON c.id=b.cabinet_id JOIN gyms g ON g.id=c.gym_id
WHERE g.code='SH002' AND c.device_key='000000' AND b.lock_no=1
  AND u.started_at>=to_timestamp(:'since'::bigint);
SQL
)
  python3 - "$member_test_since" "$sample_uses" <<'PY'
from collections import Counter
from datetime import datetime
from pathlib import Path
import re
import sys

since = int(sys.argv[1])
uses = set(sys.argv[2].splitlines())
counts = Counter()
pattern = re.compile(r'\[([^\]]+)\] "POST [^" ]*/me/lockers/uses/([0-9a-f-]{36})/(pickup|finish) HTTP/[^"]+" (\d{3}) ')
for path in Path("/var/log/nginx").glob("*access*.log"):
    if not path.is_file():
        continue
    with path.open("rb") as stream:
        stream.seek(max(0,path.stat().st_size-1000000))
        for line in stream:
            match = pattern.search(line.decode("utf-8","replace"))
            if not match or match[2] not in uses:
                continue
            try:
                timestamp = datetime.strptime(match[1],"%d/%b/%Y:%H:%M:%S %z").timestamp()
            except ValueError:
                continue
            if timestamp >= since:
                counts[match[3],match[4]] += 1
for (action,status), count in sorted(counts.items()):
    print("SH002 test API access:",action,status,count)
if not counts:
    print("No scoped member requests in the available Nginx access logs.")
PY
  [[ $evidence =~ ^[1-9][0-9]*$ ]]
fi
