#!/usr/bin/env bash
set -euo pipefail
umask 077
qa=$(mktemp -d "$RUNNER_TEMP/fitbest-a1-XXXXXX")
mkdir -p "$RUNNER_TEMP/issue12-evidence"
tag="qa-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
[[ $tag =~ ^qa-[0-9]+-[0-9]+$ && $QA_RELEASE =~ ^[a-f0-9]{40}$ ]]
leader=$(cat /proc/sys/kernel/random/uuid)
member=$(cat /proc/sys/kernel/random/uuid)
ops=$(cat /proc/sys/kernel/random/uuid)
phone="199${GITHUB_RUN_ID: -8}"
[[ $phone =~ ^199[0-9]{8}$ ]]
password=$(openssl rand -hex 24)
echo "::add-mask::$password"
hash=$(QA_PASSWORD="$password" PYTHONWARNINGS=ignore python3 -c 'import crypt,os; print(crypt.crypt(os.environ["QA_PASSWORD"], crypt.mksalt(crypt.METHOD_BLOWFISH, rounds=1024)))')
[[ $hash =~ ^\$2[aby]\$[0-9]{2}\$[./A-Za-z0-9]{53}$ ]]
echo "::add-mask::$hash"
printf '%s\n' "$DEPLOY_SSH_PRIVATE_KEY" > "$qa/key"
printf '%s\n' "$DEPLOY_SSH_KNOWN_HOSTS" > "$qa/known_hosts"
ssh_args=(-i "$qa/key" -p "${DEPLOY_PORT:-22}" -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=15 -o ServerAliveInterval=15 -o ServerAliveCountMax=4 -o "UserKnownHostsFile=$qa/known_hosts")
target="$DEPLOY_USER@$DEPLOY_HOST"
remote() {
  ssh "${ssh_args[@]}" "$target" bash -s -- "$1" "$DEPLOY_PATH" "$DEPLOY_COMPOSE_PROJECT" "$QA_RELEASE" "$tag" "$leader" "$member" "$ops" \
    < fitbest-server/deploy/issue12-production-qa-remote.sh
}
pg() {
  ssh "${ssh_args[@]}" "$target" "docker exec -i '${DEPLOY_COMPOSE_PROJECT}-postgres-1' psql -X -q -v ON_ERROR_STOP=1 -U fitbest -d fitbest"
}
cleanup_needed=0
cleanup() {
  outcome=$?
  trap - EXIT
  set +e
  clean=0
  if [[ $cleanup_needed == 1 ]]; then
    remote restore || clean=1
    {
      cat "$qa/media-ids" 2>/dev/null || true
      pg <<SQL
select distinct media from equipment_catalog, jsonb_array_elements(entries) e
cross join lateral (values (e->'draft'->>'mediaId'), (e->'draft'->>'imageId')) t(media)
where starts_with(e->'draft'->>'title', 'A1 $tag ') and media is not null;
SQL
    } | grep -Eo '[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}' | sort -u > "$qa/clean-media" || true
    pg <<SQL || clean=1
begin;
update equipment_catalog set entries = coalesce(
  (select jsonb_agg(e order by n) from jsonb_array_elements(entries) with ordinality t(e,n)
   where not starts_with(e->'draft'->>'title','A1 $tag ')), '[]'::jsonb)
where id=1 and exists (select 1 from jsonb_array_elements(entries) e where starts_with(e->'draft'->>'title','A1 $tag '));
delete from challenges where acceptance and leader_id in ('$leader','$member');
delete from users where id in ('$leader','$member') and nickname in ('A1 QA Leader $tag','A1 QA Member $tag');
update admin_users set status='disabled', session_version=session_version+1 where id='$ops' and name='A1 QA Ops $tag';
commit;
SQL
    if [[ -s $qa/clean-media ]]; then
      FITBEST_A1_QA_OBJECT_IDS=$(paste -sd, "$qa/clean-media")
      export FITBEST_A1_QA_OBJECT_IDS
      if mvn -q -f fitbest-server/pom.xml -Dtest=A1QaMediaCleanupTest test > "$qa/oss-cleanup.log" 2>&1; then
        awk '{printf "delete from equipment_media where id='\''%s'\'';\n",$0}' "$qa/clean-media" | pg || clean=1
        echo "OSS test objects removed: $(wc -l < "$qa/clean-media")."
      else
        echo 'OSS test object cleanup did not complete; test entries have been removed from the public catalog.' >&2
        clean=1
      fi
    fi
    pg <<SQL || clean=1
select 'QA accounts remaining=' || count(*) from users where id in ('$leader','$member');
select 'QA active administrators=' || count(*) from admin_users where id='$ops' and status='active';
select 'QA published media remaining=' || count(*) from equipment_catalog, jsonb_array_elements(entries) e
where starts_with(e->'draft'->>'title','A1 $tag ') and jsonb_typeof(e->'published')='object';
SQL
  fi
  rm -rf -- "$qa"
  if (( outcome != 0 )); then exit "$outcome"; fi
  exit "$clean"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# The existing production environment is already available to the deployment job. Read only its OSS settings here.
python3 - "$qa/oss-settings" <<'PY'
from pathlib import Path
import os, re, shlex, sys, urllib.parse
keys = ("ENDPOINT","REGION","BUCKET","CNAME","ACCESS_KEY_ID","ACCESS_KEY_SECRET")
values = {}
for line in os.environ["FITBEST_PRODUCTION_ENV"].splitlines():
    found = re.match(r"^\s*(?:export\s+)?FITBEST_OSS_([A-Z_]+)\s*=\s*(.*)",line)
    if found and found[1] in keys:
        raw = shlex.split(found[2],comments=True)
        values[found[1]] = raw[0] if raw else ""
assert all(values.get(k) for k in keys if k!="CNAME"), "Official OSS settings are incomplete"
u = urllib.parse.urlparse(values["ENDPOINT"])
assert u.scheme=="https" and u.hostname and not u.username and not u.password
host = u.hostname if values.get("CNAME","false").lower()=="true" else values["BUCKET"]+"."+u.hostname
values["CNAME"] = values.get("CNAME","false")
lines = ["export FITBEST_OSS_"+k+"="+shlex.quote(values[k]) for k in keys]
lines.append("export FITBEST_A1_E2E_STORAGE_ORIGIN="+shlex.quote("https://"+host))
Path(sys.argv[1]).write_text("\n".join(lines)+"\n")
PY
source "$qa/oss-settings"
echo "::add-mask::$FITBEST_OSS_ACCESS_KEY_ID"
echo "::add-mask::$FITBEST_OSS_ACCESS_KEY_SECRET"
unset FITBEST_PRODUCTION_ENV DEPLOY_SSH_PRIVATE_KEY

remote backup
npm --prefix fit-best-admin ci --no-audit --no-fund
command -v google-chrome >/dev/null
ffmpeg -hide_banner -loglevel error -y -f lavfi -i 'testsrc2=size=96x54:rate=8' -t 8 -c:v libx264 -crf 30 -pix_fmt yuv420p -movflags +faststart "$qa/a1.mp4"
ffmpeg -hide_banner -loglevel error -y -f lavfi -i 'color=c=0x6A181A:size=96x54' -frames:v 1 -threads 1 -update 1 "$qa/a1.png"
remote wait
cleanup_needed=1
pg <<SQL
begin;
insert into users(id,nickname,updated_at) values ('$leader','A1 QA Leader $tag',now()),('$member','A1 QA Member $tag',now());
insert into user_identities(id,user_id,type,identifier,verified_at,created_at) values
  (gen_random_uuid(),'$leader','email','a1-$tag-leader@example.invalid',now(),now()),
  (gen_random_uuid(),'$member','email','a1-$tag-member@example.invalid',now(),now());
insert into user_credentials(user_id,password_hash,updated_at) values
  ('$leader','$hash',now()),('$member','$hash',now());
insert into admin_users(id,org_id,name,phone,password_hash,role)
select '$ops',org_id,'A1 QA Ops $tag','$phone','$hash','super' from admin_users
where role='super' and status='active' order by created_at limit 1;
commit;
SQL
remote enable
echo 'Regression uses production host, two isolated training accounts, and a time-limited operator.'
export FITBEST_A1_E2E_PRODUCTION=true FITBEST_A1_E2E_URL=https://cloud.thinkfiter.com
export FITBEST_A1_E2E_LEADER="a1-$tag-leader@example.invalid" FITBEST_A1_E2E_MEMBER="a1-$tag-member@example.invalid"
export FITBEST_A1_E2E_PASSWORD="$password" FITBEST_A1_E2E_ADMIN_PHONE="$phone"
export FITBEST_A1_E2E_BROWSER_CHANNEL=chrome FITBEST_A1_E2E_TAG="$tag"
export FITBEST_A1_E2E_EVIDENCE="$RUNNER_TEMP/issue12-evidence"
export FITBEST_A1_E2E_VIDEO="$qa/a1.mp4" FITBEST_A1_E2E_IMAGE="$qa/a1.png" FITBEST_A1_E2E_MEDIA_IDS="$qa/media-ids"
set +e
node fit-best-admin/tests/a1-acceptance.mjs > "$qa/browser.log" 2>&1
browser_status=$?
set -e
sed -E 's#(https?://[^ ?"'\'']+)\?[^ "'\'']+#\1?[redacted]#g' "$qa/browser.log" | tee "$RUNNER_TEMP/issue12-evidence/e2e.log"
exit "$browser_status"
