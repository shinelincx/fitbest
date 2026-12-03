#!/usr/bin/env bash
set -euo pipefail
umask 077

path=$1 project=$2
approved_controls=${4:-}
[[ $path =~ ^/[a-zA-Z0-9_./-]+$ && $path != *..* && $path != / ]]
[[ $project =~ ^[a-z0-9][a-z0-9_-]*$ ]]
[[ -z $approved_controls || $approved_controls =~ ^000000:(OPEN|LOCK|UNLOCK)(,000000:(OPEN|LOCK|UNLOCK)){0,2}$ ]]
exec 9>/run/fitbest-sh002-monitor.lock
flock -n 9
pilot=/etc/emqx/fitbest-sh002-pilot
state=/etc/emqx/fitbest-sh002-monitor
conf=$(readlink -f /etc/emqx/emqx.conf)
acl=$pilot/acl.conf
app_state=$path/.fitbest-locker-broker
port=28883
user=fitbest-sh002-monitor
marker='# Fitbest SH002 private TLS monitor'
[[ -d $pilot && -f $conf && -f $acl && -d $app_state ]]
systemctl is-active --quiet emqx.service
emqx ctl status </dev/null | grep -E '5\.8\.9'
grep -Fq '# Fitbest SH002 TCP pilot' "$conf"
grep -Fq 'no_match = deny' "$conf"
grep -Fxq '{deny, all}.' "$acl"

mapfile -t network < <(docker network inspect fitbest-net | python3 -c '
import ipaddress,json,sys
addresses=[]
for row in json.load(sys.stdin)[0]["IPAM"]["Config"]:
    net=ipaddress.ip_network(row["Subnet"])
    if net.version == 4:
        assert net.is_private and ipaddress.ip_address(row["Gateway"]) in net
        addresses.append((str(net),row["Gateway"]))
assert len(addresses)==1
print(*addresses[0],sep="\n")
')
[[ ${#network[@]} == 2 ]]
subnet=${network[0]} gateway=${network[1]}
mapfile -t api < <(docker ps -q --filter "label=com.docker.compose.project=$project" \
  --filter label=com.docker.compose.service=fitbest-server)
[[ ${#api[@]} == 1 ]]
docker inspect "${api[0]}" --format '{{with index .NetworkSettings.Networks "fitbest-net"}}{{.IPAddress}}{{end}}' |
  grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$'
mapfile -t postgres < <(docker ps -q --filter "label=com.docker.compose.project=$project" --filter label=com.docker.compose.service=postgres)
[[ ${#postgres[@]} == 1 ]]
inactive=$(docker exec -i "${postgres[0]}" sh -c 'exec psql -X -At -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
SELECT NOT EXISTS (SELECT 1 FROM locker_cabinets WHERE enabled OR verified)
   AND NOT EXISTS (SELECT 1 FROM locker_uses WHERE ended_at IS NULL);
SQL
)
if [[ $inactive != t ]]; then
  echo 'Withheld the protocol switch because an existing cabinet or active use depends on the current wiring.' >&2
  exit 1
fi
echo 'Verified that switching the application protocol will not interrupt an existing enabled cabinet or active storage use.'

work=$(mktemp -d)
changed=false
restarted=false
drop=/etc/systemd/system/emqx.service.d/fitbest-sh002-monitor.conf
drop_added=false
trace_dir=
trace_ip=
cleanup() {
  local result=$?
  if [[ -n $trace_dir ]]; then
    emqx ctl trace stop ip_address "$trace_ip" </dev/null >/dev/null 2>&1 || true
    if (( result != 0 )); then
      python3 - "$trace_dir" <<'TRACE' || true
import re,sys
from pathlib import Path
lines=[]
for path in Path(sys.argv[1]).glob("tls.log*"):
    lines.extend(path.read_text(errors="replace").splitlines())
for label in ("mqtt_packet_received","CONNECT(","CONNACK","authentication","ssl_error","socket_force_closed","peername"):
    print("Scoped trace",label,sum(label in row for row in lines))
reasons=set()
for row in lines:
    reasons.update(re.findall(r'(?:msg|reason|exception)"?\s*[:=]\s*"?([A-Za-z0-9_]{3,80})',row))
print("Scoped trace events:", " ".join(sorted(reasons)) or "none")
TRACE
    fi
    rm -rf -- "$trace_dir"
  fi
  if (( result != 0 )) && $changed; then
    if $restarted; then
      python3 - <<'PY' || true
import re
from pathlib import Path
from subprocess import DEVNULL, PIPE, run
entries = run(["journalctl","-u","emqx.service","--since","2 minutes ago","-o","cat","--no-pager"],
              stdout=PIPE,stderr=DEVNULL,universal_newlines=True,timeout=8).stdout.splitlines()
files = sorted(Path("/var/log/emqx").glob("emqx.log*"),key=lambda path:path.stat().st_mtime)[-2:]
for path in files:
    if path.is_file() and not path.name.endswith(".gz"):
        with path.open("rb") as stream:
            stream.seek(max(0,path.stat().st_size-200000))
            entries.extend(stream.read().decode("utf-8","replace").splitlines())
seen = set()
for line in entries:
    if not any(label in line for label in ("sh002-tls-check","fitbest_sh002_monitor","fitbest-sh002-monitor")):
        continue
    signals = re.findall(r'(?:msg|reason|exception)"?\s*[:=]\s*"?([A-Za-z0-9_]{3,80})',line)
    seen.update(signals)
print("Scoped EMQX diagnostics:", " ".join(sorted(seen)) or "no matching diagnostic")
PY
    fi
    cp -p -- "$work/emqx.conf" "$conf"
    cp -p -- "$work/acl.conf" "$acl"
    if $drop_added; then rm -f -- "$drop"; systemctl daemon-reload; fi
    if $restarted; then systemctl restart emqx.service; fi
    echo 'Restored prior EMQX configuration after the TLS check failed.' >&2
  fi
  rm -rf -- "$work"
}
trap cleanup EXIT

main_pid=$(systemctl show -p MainPID --value emqx.service)
group=$(ps -o egroup= -p "$main_pid" | xargs)
[[ -n $group ]]
install -d -m 750 -o root -g "$group" "$state"
if [[ ! -f $state/server.crt ]]; then
  openssl rand -hex 32 > "$state/password"
  salt=$(openssl rand -hex 16)
  hash=$(printf '%s%s' "$(<"$state/password")" "$salt" | sha256sum | cut -d ' ' -f1)
  printf 'user_id,password_hash,salt,is_superuser\n%s,%s,%s,false\n' "$user" "$hash" "$salt" > "$state/monitor.csv"
  cat > "$work/ca.cnf" <<'CA'
[req]
distinguished_name=dn
x509_extensions=ca
prompt=no
[dn]
CN=Fitbest SH002 Monitor CA
[ca]
basicConstraints=critical,CA:TRUE,pathlen:0
keyUsage=critical,keyCertSign,cRLSign
subjectKeyIdentifier=hash
CA
  openssl req -new -x509 -nodes -newkey rsa:3072 -sha256 -days 1825 -config "$work/ca.cnf" \
    -keyout "$state/ca.key" -out "$state/ca.crt" > "$work/openssl.log" 2>&1
  openssl req -new -nodes -newkey rsa:2048 -subj '/CN=Fitbest SH002 Monitor' \
    -keyout "$state/server.key" -out "$work/server.csr" >> "$work/openssl.log" 2>&1
  cat > "$work/server.cnf" <<CERT
[server]
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=IP:$gateway
CERT
  openssl x509 -req -in "$work/server.csr" -CA "$state/ca.crt" -CAkey "$state/ca.key" -CAcreateserial \
    -sha256 -days 397 -extfile "$work/server.cnf" -extensions server -out "$state/server.crt" \
    >> "$work/openssl.log" 2>&1
  chgrp "$group" "$state/server.key" "$state/server.crt" "$state/monitor.csv"
  chmod 640 "$state/server.key" "$state/server.crt" "$state/monitor.csv"
fi
[[ -s $state/password && -s $state/ca.crt && -s $state/ca.key && -s $state/monitor.csv ]]
openssl x509 -in "$state/server.crt" -noout -checkend 2592000 >/dev/null
openssl x509 -in "$state/server.crt" -noout -text | grep -Fq "IP Address:$gateway"

if ! grep -Fxq "$marker" "$conf"; then
  if ss -Hln -t "( sport = :$port )" | grep -q .; then
    echo 'The dedicated TLS port is already in use.' >&2
    exit 1
  fi
  [[ ! -e $drop ]]
  cp -p -- "$conf" "$work/emqx.conf"
  cp -p -- "$acl" "$work/acl.conf"
  changed=true
  cat >> "$conf" <<HOCON

$marker
listeners.ssl.fitbest_sh002_monitor {
  bind = "$gateway:$port"
  max_connections = 12
  ssl_options {
    certfile = "$state/server.crt"
    keyfile = "$state/server.key"
    verify = verify_none
    fail_if_no_peer_cert = false
  }
  authentication = [{
    enable = true
    mechanism = password_based
    backend = built_in_database
    user_id_type = username
    password_hash_algorithm { name = sha256, salt_position = suffix }
    bootstrap_file = "$state/monitor.csv"
    bootstrap_type = hash
  }]
}
HOCON
  python3 - "$acl" "$subnet" "$user" <<'PY'
import sys
from pathlib import Path
path, subnet, name = Path(sys.argv[1]), sys.argv[2], sys.argv[3]
base = path.read_text()
assert base.count("{deny, all}.") == 1 and "fitbest-sh002-monitor" not in base
principal = '{\'and\', [{username, "' + name + '"}, {ipaddr, "' + subnet + '"}]}'
rules = (
    '{allow, ' + principal + ', {publish, [{retain, false}]}, [{eq, "/device/forward/000000"}]}.\n'
    '{allow, ' + principal + ', subscribe, [{eq, "fitbest/lockers/reply/pilot/000000"}]}.\n'
)
path.write_text(base.replace("{deny, all}.", rules + "{deny, all}."))
PY
  if ! emqx check_config </dev/null >"$state/schema-check.log" 2>&1; then
    grep -Eo 'failed_to_check_schema|validation_error|unknown_fields|invalid_authorization_[a-z_]+|syntax_error' \
      "$state/schema-check.log" | sort -u || true
    exit 1
  fi
  install -d -m 755 "$(dirname "$drop")"
  drop_added=true
  printf '[Unit]\nAfter=docker.service\nWants=docker.service\n' | install -m 644 /dev/stdin "$drop"
  systemctl daemon-reload
  restarted=true
  systemctl restart emqx.service
fi

for _ in $(seq 1 15); do
  if emqx ctl status </dev/null 2>/dev/null | grep -Eq '5\.8\.9.*started' &&
     ss -Hln -t "( sport = :$port )" | awk -v expected="$gateway:$port" '$4==expected {found=1} END {exit !found}'; then break; fi
  sleep 1
done
bound=$(ss -Hln -t "( sport = :$port )" | awk '{print $4}')
[[ $bound == "$gateway:$port" ]]
mapfile -t api < <(docker ps -q --filter "label=com.docker.compose.project=$project" --filter label=com.docker.compose.service=fitbest-server)
[[ ${#api[@]} == 1 ]]
api_pid=$(docker inspect --format '{{.State.Pid}}' "${api[0]}")
[[ $api_pid =~ ^[1-9][0-9]*$ ]]
trace_ip=$(docker inspect "${api[0]}" --format '{{with index .NetworkSettings.Networks "fitbest-net"}}{{.IPAddress}}{{end}}')
[[ $trace_ip =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]
trace_dir=$(mktemp -d /var/lib/emqx/fitbest-sh002-trace.XXXXXX)
chown "$(ps -o euid= -p "$(systemctl show -p MainPID --value emqx.service)" | xargs):$group" "$trace_dir"
emqx ctl trace start ip_address "$trace_ip" "$trace_dir/tls.log" all text </dev/null | grep -F 'successfully' || true
nsenter -t "$api_pid" -n python3 - "$state" "$gateway" "$port" "$user" <<'PY'
import json
from pathlib import Path
import socket
import ssl
import struct
import sys
import time
import uuid

state = Path(sys.argv[1])
host, port, user = sys.argv[2], int(sys.argv[3]), sys.argv[4]
password = (state / "password").read_text().strip()
tls = ssl.create_default_context(cafile=str(state / "ca.crt"))
reply = "fitbest/lockers/reply/pilot/000000"

def field(text):
    value = text.encode()
    return struct.pack("!H", len(value)) + value

def frame(kind, data):
    size = len(data)
    length = bytearray()
    while size >= 128:
        length.append((size & 127) | 128)
        size >>= 7
    length.append(size)
    return bytes([kind]) + length + data

def receive(stream):
    head = stream.read(1)
    if not head:
        raise EOFError("MQTT closed")
    size = 0
    for shift in range(0, 28, 7):
        flag, = stream.read(1)
        size += (flag & 127) << shift
        if flag < 128:
            assert size < 1048576
            return head[0], stream.read(size)
    raise ValueError("Invalid packet")

def connect(conn, secret):
    client_id = "sh002-tls-" + uuid.uuid4().hex[:9]
    flags = 194 if secret else 2
    payload = field("MQTT") + bytes([5, flags, 0, 20, 0]) + field(client_id)
    if secret:
        payload += field(user) + field(secret)
    conn.sendall(frame(16, payload))

def check_session(stream):
    kind, data = receive(stream)
    assert kind == 32 and len(data) >= 3 and data[:2] == b"\0\0"

def subscribe(conn, stream, topic, packet_id):
    message_id = struct.pack("!H", packet_id)
    conn.sendall(frame(130, message_id + b"\0" + field(topic) + b"\0"))
    kind, data = receive(stream)
    assert kind == 144 and len(data) >= 4 and data.startswith(message_id)
    return data[-1]

for _ in range(5):
    try:
        with socket.create_connection((host,port),timeout=5) as raw, tls.wrap_socket(raw,server_hostname=host) as conn, conn.makefile("rb") as stream:
            connect(conn,password)
            check_session(stream)
            print("Validated MQTT CONNECT with the private TLS account.", flush=True)
            break
    except (EOFError, ConnectionResetError, socket.timeout):
        time.sleep(2)
else:
    raise SystemExit("No MQTT CONNACK received for the private TLS account")

for invalid in (None, "incorrect"):
    with socket.create_connection((host,port),timeout=5) as raw, tls.wrap_socket(raw,server_hostname=host) as conn, conn.makefile("rb") as stream:
        connect(conn, invalid)
        try:
            kind, data = receive(stream)
        except (EOFError, ConnectionResetError):
            # An EMQX listener may close a failed CONNECT without sending CONNACK.
            continue
        assert kind == 32 and data[1] in (0x86,0x87)
with socket.create_connection((host,port),timeout=4) as raw, tls.wrap_socket(raw,server_hostname=host) as conn, conn.makefile("rb") as stream:
    connect(conn,password)
    check_session(stream)
    try:
        assert subscribe(conn,stream,"#",1) in (0x80,0x87)
    except (EOFError, ConnectionResetError):
        pass
with socket.create_connection((host,port),timeout=4) as raw, tls.wrap_socket(raw,server_hostname=host) as conn, conn.makefile("rb") as stream:
    connect(conn,password)
    check_session(stream)
    assert subscribe(conn,stream,reply,2) == 0
    print("Validated private TLS trust and name, MQTT authentication, exact reply authorization and wildcard denial.")
for attempt in range(4):
    try:
        with socket.create_connection((host,port),timeout=7) as raw, tls.wrap_socket(raw,server_hostname=host) as conn, conn.makefile("rb") as stream:
            connect(conn,password)
            check_session(stream)
            assert subscribe(conn,stream,reply,1) == 0
            request_id = str(uuid.uuid4())
            request = dict(method="get",url="/cabinet/get/state",data="{}",uuid=request_id,backTopic=reply)
            conn.sendall(frame(48,field("/device/forward/000000")+b"\0"+json.dumps(request).encode()))
            kind, payload = receive(stream)
            assert kind == 48 and payload.startswith(field(reply))
            offset, properties_size = len(field(reply)), 0
            for shift in range(0,28,7):
                byte = payload[offset]
                offset += 1
                properties_size += (byte & 127) << shift
                if byte < 128:
                    break
            data = json.loads(payload[offset + properties_size:])
            assert data.get("uuid") == request_id and data.get("code") == 0
            print("Authenticated SH002 returned a successful read-only cabinet state from the application network.")
            break
    except socket.timeout:
        time.sleep(3)
else:
    raise SystemExit("SH002 did not return a cabinet state through the TLS channel")
PY

free_state=$(docker exec -i "${postgres[0]}" sh -c 'exec psql -X -At -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
BEGIN;
UPDATE locker_cabinets c SET free_state='0'
FROM gyms g WHERE g.id=c.gym_id AND g.code='SH002' AND c.device_key='000000'
  AND c.free_state='PILOT_ONLY' AND NOT c.enabled AND NOT c.verified;
SELECT c.free_state FROM locker_cabinets c JOIN gyms g ON g.id=c.gym_id
WHERE g.code='SH002' AND c.device_key='000000' AND NOT c.enabled AND NOT c.verified;
COMMIT;
SQL
)
if ! grep -Fxq '0' <<< "$free_state"; then
  echo 'The free-state value for the existing SH002 cabinet is not the tested value.' >&2
  exit 1
fi
overlay=$(mktemp "$app_state/.vendor-env.XXXXXX")
writes=false
if [[ -n $approved_controls ]]; then writes=true; fi
{
  printf 'FITBEST_LOCKER_MQTT_PROTOCOL=vendor\n'
  printf 'FITBEST_LOCKER_MQTT_URI=ssl://%s:%s\n' "$gateway" "$port"
  printf 'FITBEST_LOCKER_MQTT_USERNAME=%s\n' "$user"
  printf 'FITBEST_LOCKER_MQTT_PASSWORD=%s\n' "$(<"$state/password")"
  printf 'FITBEST_LOCKER_MQTT_CA_BASE64=%s\n' "$(base64 -w0 "$state/ca.crt")"
  printf 'FITBEST_LOCKER_MQTT_REQUEST_TOPIC=/device/forward/{device}\n'
  printf 'FITBEST_LOCKER_MQTT_REPLY_TOPIC=fitbest/lockers/reply/pilot/{device}\n'
  printf 'FITBEST_LOCKER_MQTT_VENDOR_GET_QUERY=true\n'
  printf 'FITBEST_LOCKER_MQTT_NO_LOCK_STATE_DEVICES=000000\n'
  printf 'FITBEST_LOCKER_MQTT_ALLOW_LOCAL_PLAINTEXT=false\nFITBEST_LOCKER_MQTT_ALLOW_VENDOR_WRITES=%s\n' "$writes"
  printf 'FITBEST_LOCKER_VERIFIED_DEVICE_ACTIONS=%s\nFITBEST_LOCKER_ALLOW_SENSITIVE_MQTT=false\n' "$approved_controls"
} > "$overlay"
mv -f -- "$overlay" "$app_state/vendor.env"
printf 'Prepared SH002 TLS runtime. Approved controls: %s\n' "${approved_controls:-none}"
