set -euo pipefail
umask 077
probe=$1
conf=$(readlink -f /etc/emqx/emqx.conf)
state=/etc/emqx/fitbest-sh002-pilot
backup=
restarted=false
rollback() {
  local result=$?
  rm -f -- "$probe" "$0" /root/.fitbest-sh002-probe.46858032189.py
  if [[ -n $backup ]]; then
    rm -f -- "$state/users.csv"
    cp -p -- "$backup" "$conf"
    if $restarted; then systemctl restart emqx.service; fi
    printf 'Restored the prior native broker configuration (exit %s).\n' "$result"
  fi
}
trap rollback EXIT

systemctl is-active --quiet emqx.service
emqx ctl status | grep -E '5\.8\.9'
if [[ -f $state/check.log && -f $state/emqx.conf.before && ! -e $state/users.csv ]] && cmp -s "$state/emqx.conf.before" "$conf"; then
  python3 - "$state/check.log" <<'PY'
from pathlib import Path
import re
import sys

log = Path(sys.argv[1]).read_text(errors="replace")
for line in log.splitlines():
    if re.search(r"syntax error|parse error|permission denied|check_schema|validation_error|unknown_fields|invalid_hocon|not_found|expected|unrecognized|badmatch|more than one|deprecated|could not|ERROR|Error", line):
        if not re.search(r"secret|cookie|token|private.key|passwd|password\s*[=:]", line, re.I):
            print(line[:240])
PY
  exit 1
fi
[[ -f $conf && ! -e $state ]]
emqx ctl clients list | awk '/^Client\(/ {seen=1} END {exit seen}'
printf 'Native broker version and idle state checked.\n'
main_pid=$(systemctl show -p MainPID --value emqx.service)
group=$(ps -o egroup= -p "$main_pid" | xargs)

install -d -m 750 -o root -g "$group" "$state"
cp -p -- "$conf" "$state/emqx.conf.before"
operator_password=$(openssl rand -hex 32)
printf '%s\n' "$operator_password" > "$state/operator.password"
printf 'user_id,password,is_superuser\nfitbest-sh002-cabinet,%s,false\nfitbest-sh002-probe,%s,false\n' \
  "$CABINET_PASSWORD" "$operator_password" > "$state/users.csv"
cat > "$state/acl.conf" <<'ACL'
{allow, {username, "fitbest-sh002-cabinet"}, subscribe, [{eq, "/device/forward/000000"}]}.
{allow, {username, "fitbest-sh002-cabinet"}, {publish, {retain, false}}, [{eq, "fitbest/lockers/reply/pilot/000000"}]}.
{allow, {'and', [{username, "fitbest-sh002-probe"}, {ipaddr, "127.0.0.1/32"}]}, {publish, {retain, false}}, [{eq, "/device/forward/000000"}]}.
{allow, {'and', [{username, "fitbest-sh002-probe"}, {ipaddr, "127.0.0.1/32"}]}, subscribe, [{eq, "fitbest/lockers/reply/pilot/000000"}]}.
{deny, all}.
ACL
chgrp "$group" "$state/users.csv" "$state/acl.conf"
chmod 640 "$state/users.csv" "$state/acl.conf"
backup=$state/emqx.conf.before
cat >> "$conf" <<'HOCON'

# Fitbest SH002 TCP pilot
authentication = [{
  enable = true
  mechanism = password_based
  backend = built_in_database
  user_id_type = username
  password_hash_algorithm { name = sha256, salt_position = suffix }
  bootstrap_file = "/etc/emqx/fitbest-sh002-pilot/users.csv"
  bootstrap_type = plain
}]
authorization {
  no_match = deny
  deny_action = disconnect
  sources = [{ type = file, enable = true, path = "/etc/emqx/fitbest-sh002-pilot/acl.conf" }]
}
retainer.enable = false
HOCON
if ! emqx check_config > "$state/check.log" 2>&1; then
  rm -f -- "$state/users.csv"
  printf 'Native EMQX configuration check failed. Restricted check log is on the server.\n'
  exit 1
fi
printf 'Native EMQX configuration passed validation.\n'
restarted=true
systemctl restart emqx.service
for delay in {1..20}; do
  if emqx ctl status 2>/dev/null | grep -q '5\.8\.9'; then break; fi
  sleep 1
done
# Authentication is stored in the built-in database. Remove the temporary plaintext import.
sed -i 's|bootstrap_file = "/etc/emqx/fitbest-sh002-pilot/users.csv"|bootstrap_file = ""|' "$conf"
rm -f -- "$state/users.csv"
STATE="$state" python3 "$probe"
# Check a fresh start also works with the database and no plaintext import file.
systemctl restart emqx.service
for delay in {1..20}; do
  if emqx ctl status 2>/dev/null | grep -q '5\.8\.9'; then break; fi
  sleep 1
done
STATE="$state" python3 "$probe"
backup=
emqx ctl status
docker exec fitbest-locker-emqx emqx ctl clients list | awk '/^Client\(/ {count++} END {print "Private broker session count:", count+0; exit (count < 1)}'
