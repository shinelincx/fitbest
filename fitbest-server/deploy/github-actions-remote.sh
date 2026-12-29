#!/usr/bin/env bash
set -euo pipefail
path=$1 archive=$2 project=$3 namespace=$4 tag=$5 run=$6 attempt=$7
umask 077
release="$path/.fitbest-releases/$run-$attempt"
mkdir -p "$release"
trap 'rm -f -- "$archive"' EXIT
tar -xf "$archive" -C "$release"
chmod 600 "$release/.env"

# The first deployment must retain the existing production configuration and keys.
if [[ ! -L $path/.fitbest-current && -f $path/.env ]] && ! cmp -s "$path/.env" "$release/.env"; then
  echo 'First deployment requires FITBEST_PRODUCTION_ENV to match the existing server .env.' >&2
  exit 1
fi

locker_env="$path/.fitbest-locker-broker/app.env"
vendor_env="$path/.fitbest-locker-broker/vendor.env"
# The host-only overlay is created after the app network proves the vendor TLS route.
locker_protocol=$(sed -nE 's/^[[:space:]]*(export[[:space:]]+)?FITBEST_LOCKER_MQTT_PROTOCOL[[:space:]]*=[[:space:]]*([^[:space:]#]+).*/\2/p' "$release/.env" | tail -n 1)
if [[ ${10:-false} == google ]]; then
  current="$path/.fitbest-current/.env"
  [[ -L $path/.fitbest-current && -s $current ]] || exit 1
  google_setting=$(cat "$release/.env")
  [[ $google_setting =~ ^GOOGLE_WEB_CLIENT_ID=[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$ ]] || exit 1
  sed -E '/^[[:space:]]*(export[[:space:]]+)?GOOGLE_WEB_CLIENT_ID[[:space:]]*=/d' "$current" > "$release/.env"
  if [[ -n $(tail -c 1 "$release/.env") ]]; then printf '\n' >> "$release/.env"; fi
  printf '%s\n' "$google_setting" >> "$release/.env"
elif [[ ${10:-false} == true ]]; then
  # Use the complete active file including its existing host-only overlays.
  [[ -L $path/.fitbest-current && -s $path/.fitbest-current/.env ]] || exit 1
  install -m 600 "$path/.fitbest-current/.env" "$release/.env"
  cmp -s "$path/.fitbest-current/.env" "$release/.env"
elif [[ -r $vendor_env ]]; then
  cat "$vendor_env" >> "$release/.env"
elif [[ -r $locker_env && $locker_protocol != vendor && $locker_protocol != '"vendor"' && $locker_protocol != "'vendor'" ]]; then
  cat "$locker_env" >> "$release/.env"
fi
export FITBEST_IMAGE_NAMESPACE="$namespace" FITBEST_RELEASE_TAG="$tag"
# --env-file supplies interpolation values, while the service env_file needs the release path.
export FITBEST_RUNTIME_ENV_FILE="$release/.env"
# Nginx runs on the Docker host and reaches Spring through this bridge gateway.
FITBEST_DEPLOY_PROXY_GATEWAY=$(docker network inspect fitbest-net --format '{{(index .IPAM.Config 0).Gateway}}' 2>/dev/null || true)
export FITBEST_DEPLOY_PROXY_GATEWAY
compose=(docker compose --project-directory "$path" --project-name "$project" --env-file "$release/.env" -f "$release/docker-compose.yml" -f "$release/docker-compose.release.yml" -f "$release/docker-compose.registry.yml")
"${compose[@]}" config --quiet
if ! docker volume inspect "${project}_pg_data" "${project}_redis_data" > /dev/null; then
  echo 'Existing PostgreSQL or Redis volume not found; verify DEPLOY_COMPOSE_PROJECT.' >&2
  exit 1
fi
if [[ -L $path/.fitbest-current ]]; then
  old_password=$(sed -nE 's/^[[:space:]]*(export[[:space:]]+)?POSTGRES_PASSWORD[[:space:]]*=[[:space:]]*//p' "$path/.fitbest-current/.env" | tail -n 1)
  new_password=$(sed -nE 's/^[[:space:]]*(export[[:space:]]+)?POSTGRES_PASSWORD[[:space:]]*=[[:space:]]*//p' "$release/.env" | tail -n 1)
  if [[ $old_password != "$new_password" ]]; then
    echo 'Changing POSTGRES_PASSWORD requires a separate database password migration.' >&2
    exit 1
  fi
fi
if (( $# == 9 || $# == 10 )); then
  python3 "$release/pull-ghcr-images.py" "$namespace" "$tag" "$8" "$9"
elif (( $# != 7 )); then
  echo 'Both published image digests are required.' >&2
  exit 1
fi
docker image inspect "${namespace}-server:${tag}" "${namespace}-web:${tag}" > /dev/null
"${compose[@]}" up --no-build --pull never --wait --wait-timeout 180
host_address=$("${compose[@]}" port fitbest-server 8080 | head -n 1)
host_port=${host_address##*:}
[[ $host_port =~ ^[0-9]+$ ]]
for route in actuator/health fitbest/ fitbest-hd/ fit-best/ hyrox/ hyrox/HD/ btwe/ btwe/HD/ fitbestwebsite/ console/ console/device-login.html console/treadmill-a1.js console/treadmill-content.js console/treadmill-features.js api/v1/equipment-content; do
  curl --fail --silent --show-error "http://127.0.0.1:$host_port/$route" > /dev/null
done
ln -sfn "$release" "$path/.fitbest-current.next"
mv -Tf "$path/.fitbest-current.next" "$path/.fitbest-current"
echo "Production deployment verified: $tag"
