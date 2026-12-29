#!/usr/bin/env bash
set -euo pipefail

: "${DEPLOY_HOST:?}" "${DEPLOY_USER:?}" "${DEPLOY_PATH:?}" "${DEPLOY_COMPOSE_PROJECT:?}" "${DEPLOY_SSH_PRIVATE_KEY:?}" "${DEPLOY_SSH_KNOWN_HOSTS:?}" "${FITBEST_PRODUCTION_ENV:?}"
: "${FITBEST_SERVER_DIGEST:?}" "${FITBEST_WEB_DIGEST:?}"
DEPLOY_PORT=${DEPLOY_PORT:-22}
[[ $DEPLOY_HOST =~ ^[a-zA-Z0-9.-]+$ && $DEPLOY_USER =~ ^[a-zA-Z0-9_-]+$ && $DEPLOY_PORT =~ ^[0-9]+$ ]]
[[ $DEPLOY_PATH =~ ^/[a-zA-Z0-9_./-]+$ && $DEPLOY_PATH != *..* && $DEPLOY_PATH != / ]]
[[ $DEPLOY_COMPOSE_PROJECT =~ ^[a-z0-9][a-z0-9_-]*$ ]]
[[ $FITBEST_RELEASE_TAG =~ ^sha-[a-f0-9]{40}$ && $GITHUB_RUN_ID =~ ^[0-9]+$ && $GITHUB_RUN_ATTEMPT =~ ^[0-9]+$ ]]
[[ $FITBEST_IMAGE_NAMESPACE =~ ^ghcr\.io/[a-z0-9._-]+/[a-z0-9._-]+$ ]]
[[ $FITBEST_SERVER_DIGEST =~ ^sha256:[a-f0-9]{64}$ && $FITBEST_WEB_DIGEST =~ ^sha256:[a-f0-9]{64}$ ]]

umask 077
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
printf '%s\n' "$DEPLOY_SSH_PRIVATE_KEY" > "$work/key"
printf '%s\n' "$DEPLOY_SSH_KNOWN_HOSTS" > "$work/known_hosts"
mode=${FITBEST_REUSE_CURRENT_ENV:-false}
if [[ ${FITBEST_SYNC_GOOGLE_CLIENT:-false} == true ]]; then
  [[ $mode == false ]] || { echo 'Select only one configuration mode.' >&2; exit 1; }
  mode=google
  python3 - > "$work/.env" <<'PY'
import os, re
lines = [line for line in os.environ["FITBEST_PRODUCTION_ENV"].splitlines()
         if re.match(r'^\s*(?:export\s+)?GOOGLE_WEB_CLIENT_ID\s*=', line)]
match = re.fullmatch(r'''\s*(?:export\s+)?GOOGLE_WEB_CLIENT_ID\s*=\s*(["']?)([A-Za-z0-9_-]+\.apps\.googleusercontent\.com)\1\s*(?:#.*)?''',
                     lines[0]) if len(lines) == 1 else None
if not match:
    raise SystemExit("Expected one valid GOOGLE_WEB_CLIENT_ID in FITBEST_PRODUCTION_ENV")
print("GOOGLE_WEB_CLIENT_ID=" + match.group(2))
PY
elif [[ $mode == true ]]; then
  : > "$work/.env"
else
  printf '%s' "$FITBEST_PRODUCTION_ENV" > "$work/.env"
fi
if [[ $(tail -c 1 "$work/.env" | wc -l) -eq 0 ]]; then printf '\n' >> "$work/.env"; fi
cp fitbest-server/docker-compose{.yml,.release.yml,.registry.yml} "$work/"
cp fitbest-server/deploy/pull-ghcr-images.py "$work/"
archive="$DEPLOY_PATH/.fitbest-upload-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT.tar"
ssh_options=(-i "$work/key" -p "$DEPLOY_PORT" -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=15 -o ServerAliveInterval=15 -o ServerAliveCountMax=4 -o "UserKnownHostsFile=$work/known_hosts")
target="$DEPLOY_USER@$DEPLOY_HOST"
if [[ ${FITBEST_LOCKER_BROKER_ENABLED:-} == true ]]; then
  ssh "${ssh_options[@]}" "$target" bash -s -- "$DEPLOY_PATH" < fitbest-server/deploy/install-locker-emqx.sh
fi
tar -C "$work" -cf - .env docker-compose.yml docker-compose.release.yml docker-compose.registry.yml pull-ghcr-images.py |
  ssh "${ssh_options[@]}" "$target" "umask 077; mkdir -p '$DEPLOY_PATH'; cat > '$archive'"
ssh "${ssh_options[@]}" "$target" bash -s -- "$DEPLOY_PATH" "$archive" "$DEPLOY_COMPOSE_PROJECT" "$FITBEST_IMAGE_NAMESPACE" "$FITBEST_RELEASE_TAG" "$GITHUB_RUN_ID" "$GITHUB_RUN_ATTEMPT" "$FITBEST_SERVER_DIGEST" "$FITBEST_WEB_DIGEST" "$mode" < fitbest-server/deploy/github-actions-remote.sh

if [[ -n ${FITBEST_LOCKER_PILOT_GYM_CODE:-} ]]; then
  [[ $FITBEST_LOCKER_PILOT_GYM_CODE =~ ^[A-Za-z0-9_-]{1,24}$ ]]
  ssh "${ssh_options[@]}" "$target" bash -s -- "$DEPLOY_PATH" "$DEPLOY_COMPOSE_PROJECT" "$FITBEST_LOCKER_PILOT_GYM_CODE" \
    < fitbest-server/deploy/verify-locker-production.sh
fi
