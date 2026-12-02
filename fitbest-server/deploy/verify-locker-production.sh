#!/usr/bin/env bash
set -euo pipefail

path=$1 project=$2 gym_code=$3
[[ $path =~ ^/[a-zA-Z0-9_./-]+$ && $path != *..* && $path != / ]]
[[ $project =~ ^[a-z0-9][a-z0-9_-]*$ && $gym_code =~ ^[A-Za-z0-9_-]{1,24}$ ]]
broker=fitbest-locker-emqx
mapfile -t postgres < <(docker ps -q --filter "label=com.docker.compose.project=$project" \
  --filter "label=com.docker.compose.service=postgres")
mapfile -t api < <(docker ps -q --filter "label=com.docker.compose.project=$project" \
  --filter "label=com.docker.compose.service=fitbest-server")
[[ ${#postgres[@]} == 1 && ${#api[@]} == 1 ]]
docker exec "${api[0]}" sh -c 'test "$FITBEST_LOCKER_MQTT_URI" = ssl://fitbest-locker-emqx:8883 &&
  test -n "$FITBEST_LOCKER_MQTT_CA_BASE64" && test -n "$FITBEST_LOCKER_MQTT_PASSWORD"'

docker exec -i "${postgres[0]}" sh -c 'exec psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"' sh \
  -v "pilot_gym=$gym_code" <<'SQL'
BEGIN;
SELECT set_config('fitbest.locker_pilot_gym', :'pilot_gym', true);
DO $$
DECLARE
  pilot_gym text := current_setting('fitbest.locker_pilot_gym');
  pilot_device text := 'fitbest-pilot-' || lower(pilot_gym) || '-test';
  location uuid;
  fixture uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM flyway_schema_history WHERE version='28' AND success) THEN
    RAISE EXCEPTION 'Locker V28 was not applied';
  END IF;
  SELECT id INTO STRICT location FROM gyms WHERE code=pilot_gym;
  SELECT id INTO fixture FROM locker_cabinets
    WHERE device_key=pilot_device AND gym_id=location AND NOT enabled AND NOT verified;
  IF fixture IS NULL THEN
    INSERT INTO locker_cabinets(id,gym_id,name,device_key,free_state,contact)
    VALUES (gen_random_uuid(),location,'联调测试柜（待绑定真机）',pilot_device,'PILOT_ONLY','联系门店值班人员')
    RETURNING id INTO fixture;
    INSERT INTO locker_compartments(id,cabinet_id,lock_no) VALUES (gen_random_uuid(),fixture,1);
  END IF;
  RAISE NOTICE 'Locker V28 and disabled test cabinet verified for location %', pilot_gym;
END
$$;
COMMIT;
SQL

port_binding=$(docker port "${api[0]}" 8080/tcp | head -n1)
port=${port_binding##*:}
[[ $port =~ ^[0-9]+$ ]]
for route in api/v1/me/lockers api/v1/admin/lockers/gyms/00000000-0000-0000-0000-000000000000; do
  [[ $(curl --silent --output /dev/null --write-out '%{http_code}' --max-time 10 "http://127.0.0.1:$port/$route") == 401 ]]
done
for _ in $(seq 1 14); do
  # EMQX 5.8.9 can return 1 after printing a valid client listing.
  clients=$(docker exec "$broker" emqx ctl clients list 2>/dev/null || true)
  if grep -Ei 'Client[(]fitbest-locker-[0-9a-f]{8}-[0-9a-f-]{27}, username=fitbest-locker-app, .*subscriptions=[1-9][0-9]*, .*connected=true' \
      <<< "$clients" > /dev/null; then
    echo 'Production Fitbest connected to EMQX using its application account.'
    exit 0
  fi
  sleep 3
done
echo 'Production Fitbest MQTT connection did not become observable.' >&2
exit 1
