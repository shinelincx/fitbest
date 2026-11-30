#!/usr/bin/env bash
set -euo pipefail
umask 077
mode=$1 path=$2 project=$3 expected=$4 marker=$5 leader=$6 member=$7 ops=$8
[[ $path == /opt/fitbest/server && $project == server && $expected =~ ^[a-f0-9]{40}$ ]]
[[ $marker =~ ^qa-[0-9]+-[0-9]+$ ]]
for uuid in "$leader" "$member" "$ops"; do [[ $uuid =~ ^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$ ]]; done
server_container="$project-fitbest-server-1"
postgres_container="$project-postgres-1"
state="$path/.fitbest-issue12-$marker"
release_image="ghcr.io/shinelincx/fitbest-server:sha-$expected"

image() { docker inspect "$server_container" --format '{{.Config.Image}}'; }

case "$mode" in
  backup)
    mkdir -p "$path/backups"
    backup="$path/backups/issue12-$marker.dump"
    docker exec "$postgres_container" pg_dump -U fitbest -d fitbest -Fc > "$backup"
    docker exec -i "$postgres_container" pg_restore --list < "$backup" > /dev/null
    test -s "$backup"
    echo 'Production PostgreSQL backup is readable.'
    exit
    ;;
  wait)
    for attempt in $(seq 1 64); do
      if [[ $(image 2>/dev/null) == "$release_image" && $(docker inspect "$server_container" --format '{{.State.Health.Status}}') == healthy ]]; then
        migration=$(docker exec "$postgres_container" psql -X -At -U fitbest -d fitbest -c "select count(*) from flyway_schema_history where version='20.3' and success")
        if [[ $migration == 1 ]]; then
          echo "Release sha-$expected is active; V20.3 is installed."
          exit 0
        fi
      fi
      sleep 15
    done
    echo 'The target release or migration did not become ready.' >&2
    exit 1
    ;;
esac

config=$(readlink -f "$path/.fitbest-current")
[[ $config == "$path/.fitbest-releases/"* && -f $config/.env ]]
export FITBEST_IMAGE_NAMESPACE=ghcr.io/shinelincx/fitbest FITBEST_RELEASE_TAG="sha-$expected"
FITBEST_DEPLOY_PROXY_GATEWAY=$(docker network inspect fitbest-net --format '{{(index .IPAM.Config 0).Gateway}}' 2>/dev/null || true)
export FITBEST_DEPLOY_PROXY_GATEWAY
compose=(docker compose --project-directory "$path" --project-name "$project" --env-file "$config/.env"
  -f "$config/docker-compose.yml" -f "$config/docker-compose.release.yml" -f "$config/docker-compose.registry.yml")
recreate() {
  "${compose[@]}" up --no-deps --force-recreate --no-build --pull never --wait --wait-timeout 180 fitbest-server > /dev/null
}
case "$mode" in
  enable)
    [[ $(image) == "$release_image" ]]
    live_flag=$(docker exec "$server_container" sh -c 'printf "%s" "${FITBEST_A1_ACCEPTANCE_ENABLED:-false}"')
    [[ $live_flag != true ]]
    mkdir "$state"
    printf '%s\n' "$config" > "$state/release"
    sed -E '/^[[:space:]]*(export[[:space:]]+)?FITBEST_A1_ACCEPTANCE_(ENABLED|USERS)[[:space:]]*=/d' "$config/.env" > "$state/.env"
    printf '\nFITBEST_A1_ACCEPTANCE_ENABLED=true\nFITBEST_A1_ACCEPTANCE_USERS=%s,%s\n' "$leader" "$member" >> "$state/.env"
    export FITBEST_RUNTIME_ENV_FILE="$state/.env"
    recreate
    docker exec "$server_container" sh -c 'test "$FITBEST_A1_ACCEPTANCE_ENABLED" = true && test "$FITBEST_A1_ACCEPTANCE_USERS" = "$1"' sh "$leader,$member"
    echo 'A1 acceptance writes enabled for exactly two accounts.'
    ;;
  restore)
    [[ -f $state/release ]] || exit 0
    if [[ $(cat "$state/release") == "$config" && $(image) == "$release_image" ]]; then
      export FITBEST_RUNTIME_ENV_FILE="$config/.env"
      recreate
    fi
    docker exec "$server_container" sh -c 'test "${FITBEST_A1_ACCEPTANCE_ENABLED:-false}" != true'
    rm -f -- "$state/.env" "$state/release"
    rmdir -- "$state"
    echo 'A1 acceptance writes disabled; official production environment restored.'
    ;;
  *) exit 2 ;;
esac
