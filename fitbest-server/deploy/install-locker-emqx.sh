#!/usr/bin/env bash
set -euo pipefail
umask 077

path=$1
[[ $path =~ ^/[a-zA-Z0-9_./-]+$ && $path != *..* && $path != / ]]
broker=fitbest-locker-emqx
network=fitbest-net
state="$path/.fitbest-locker-broker"
case "$(uname -m)" in
  x86_64) digest=8b92a101d1a1642a191507b9133c46aad095bb64300dba1770108a2c7261b11a ;;
  aarch64) digest=c455c60feced3452a5fa81a761f840983039118b1c126fdad6c86f93467a3be5 ;;
  *) echo 'No verified EMQX 5.8.9 image for this architecture.' >&2; exit 1 ;;
esac
image="emqx/emqx@sha256:$digest"

install -d -m 700 "$state"
exec 9>"$state/.install.lock"
flock 9
docker network inspect "$network" > /dev/null

mounted_name=$(docker inspect -f '{{.Config.Image}}' "$broker" 2>/dev/null || true)
existing_digest=$(docker inspect -f '{{index .Config.Labels "com.fitbest.locker-emqx.digest"}}' "$broker" 2>/dev/null || true)
if [[ -n $mounted_name && $existing_digest != "sha256:$digest" ]]; then
  echo 'Existing locker broker uses a different image. Refusing to replace it.' >&2
  exit 1
fi

if [[ ! -d $state/config ]]; then
  if [[ -n $mounted_name ]]; then
    echo 'Existing locker broker configuration was not found.' >&2
    exit 1
  fi
  staging=$(mktemp -d "$state/config.XXXXXX")
  openssl req -x509 -newkey rsa:3072 -nodes -days 3650 -sha256 -subj '/CN=Fitbest Locker MQTT CA' \
    -addext 'basicConstraints=critical,CA:TRUE' -addext 'keyUsage=critical,keyCertSign,cRLSign' \
    -keyout "$staging/ca.key" -out "$staging/ca.crt" 2>/dev/null
  openssl req -new -newkey rsa:2048 -nodes -subj "/CN=$broker" \
    -keyout "$staging/server.key" -out "$staging/server.csr" 2>/dev/null
  printf 'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:%s\n' \
    "$broker" > "$staging/server.ext"
  openssl x509 -req -in "$staging/server.csr" -CA "$staging/ca.crt" -CAkey "$staging/ca.key" \
    -CAcreateserial -out "$staging/server.crt" -days 397 -sha256 -extfile "$staging/server.ext" 2>/dev/null
  printf 'user_id,password,is_superuser\nfitbest-locker-app,%s,false\n' "$(openssl rand -hex 32)" > "$staging/users.csv"
  cat > "$staging/acl.conf" <<'EOF'
{allow, {username, "fitbest-locker-app"}, publish, ["fitbest/lockers/+/request"]}.
{allow, {username, "fitbest-locker-app"}, subscribe, ["fitbest/lockers/reply/+/+"]}.
{deny, all}.
EOF
  {
    printf 'node.cookie = "%s"\n' "$(openssl rand -hex 32)"
    cat <<'EOF'
node.name = "emqx@fitbest-locker-emqx.internal"
node.data_dir = "/opt/emqx/data"
cluster.discovery_strategy = manual
telemetry.enable = false
dashboard.listeners.http.bind = 0
listeners.tcp.default.enable = false
listeners.ws.default.enable = false
listeners.wss.default.enable = false
listeners.ssl.default {
  enable = true
  bind = "0.0.0.0:8883"
  ssl_options {
    certfile = "/opt/emqx/etc/fitbest-locker/server.crt"
    keyfile = "/opt/emqx/etc/fitbest-locker/server.key"
    verify = verify_none
    fail_if_no_peer_cert = false
  }
}
authentication = [{
  mechanism = password_based
  backend = built_in_database
  user_id_type = username
  password_hash_algorithm { name = sha256, salt_position = suffix }
  bootstrap_file = "/opt/emqx/etc/fitbest-locker/users.csv"
  bootstrap_type = plain
}]
authorization {
  no_match = deny
  deny_action = disconnect
  sources = [{ type = file, enable = true, path = "/opt/emqx/etc/fitbest-locker/acl.conf" }]
}
EOF
  } > "$staging/emqx.conf"
  install -d -m 755 "$staging/broker"
  mv "$staging"/{acl.conf,server.crt,server.key,users.csv} "$staging/broker/"
  chmod 444 "$staging/emqx.conf" "$staging/broker/acl.conf" "$staging/broker/server.crt"
  chown 1000:1000 "$staging/broker/server.key" "$staging/broker/users.csv"
  chmod 400 "$staging/broker/server.key" "$staging/broker/users.csv"
  mv "$staging" "$state/config"
fi

if [[ -z $mounted_name ]]; then
  if ! docker image inspect "$image" > /dev/null 2>&1 && ! docker pull "$image"; then
    image="docker.m.daocloud.io/emqx/emqx@sha256:$digest"
    docker pull "$image"
  fi
  docker run -d --name "$broker" --hostname "$broker.internal" --network "$network" --network-alias "$broker.internal" \
    -e "EMQX_NODE__NAME=emqx@$broker.internal" \
    --label "com.fitbest.locker-emqx.digest=sha256:$digest" --restart unless-stopped \
    --mount "type=bind,src=$state/config/emqx.conf,dst=/opt/emqx/etc/emqx.conf,readonly" \
    --mount "type=bind,src=$state/config/broker,dst=/opt/emqx/etc/fitbest-locker,readonly" \
    --mount "type=volume,src=fitbest-locker-emqx-data,dst=/opt/emqx/data" \
    --mount "type=volume,src=fitbest-locker-emqx-log,dst=/opt/emqx/log" \
    "$image" > /dev/null
else
  docker start "$broker" > /dev/null
fi

for _ in $(seq 1 28); do
  if docker exec "$broker" emqx ctl status >/dev/null 2>&1; then break; fi
  sleep 3
done
docker exec "$broker" emqx ctl status
version=$(docker exec "$broker" emqx ctl broker | awk '$1 == "version" { print $3 }')
[[ $version == 5.8.9 ]]
[[ $(docker inspect -f '{{len .HostConfig.PortBindings}}' "$broker") == 0 ]]
address=$(docker inspect -f '{{(index .NetworkSettings.Networks "fitbest-net").IPAddress}}' "$broker")
[[ -n $address ]]
python3 - "$address" "$broker" "$state/config" <<'PY'
import csv
from pathlib import Path
import socket
import ssl
import sys

address, name, path = sys.argv[1:]
directory = Path(path)
with (directory / "broker/users.csv").open() as source:
    member = next(csv.DictReader(source))
context = ssl.create_default_context(cafile=str(directory / "ca.crt"))

def field(value):
    data = value.encode()
    return len(data).to_bytes(2, "big") + data

def frame(stream, opcode, payload):
    assert len(payload) < 128
    stream.sendall(bytes([opcode, len(payload)]) + payload)

def received(stream):
    header = stream.read(2)
    assert len(header) == 2 and header[1] < 128
    payload = stream.read(header[1])
    return header[0], payload

for authenticated in (False, True):
    with socket.create_connection((address, 8883), timeout=6) as raw:
        with context.wrap_socket(raw, server_hostname=name) as tls:
            body = b"\x00\x04MQTT\x05" + bytes([0xc2 if authenticated else 2, 0, 15, 0])
            body += field("fitbest-locker-deploy-check")
            if authenticated:
                body += field(member["user_id"]) + field(member["password"])
            frame(tls, 0x10, body)
            with tls.makefile("rb") as reader:
                opcode, ack = received(reader)
                assert opcode == 0x20 and len(ack) >= 3
                assert (ack[1] == 0) == authenticated
                if authenticated:
                    frame(tls, 0x82, b"\x00\x01\x00" + field("fitbest/lockers/reply/deploy-check/+") + b"\x00")
                    opcode, ack = received(reader)
                    assert opcode == 0x90 and ack[-1] == 0
                    frame(tls, 0xe0, b"")
print("EMQX MQTT 5 authentication, TLS hostname and application subscription verified.")
PY

credential=$(awk -F, 'NR==2 {print $2}' "$state/config/broker/users.csv")
[[ $credential =~ ^[a-f0-9]{64}$ ]]
{
  printf 'FITBEST_LOCKER_MQTT_URI=ssl://%s:8883\n' "$broker"
  printf 'FITBEST_LOCKER_MQTT_USERNAME=fitbest-locker-app\n'
  printf 'FITBEST_LOCKER_MQTT_PASSWORD=%s\n' "$credential"
  printf 'FITBEST_LOCKER_MQTT_CA_BASE64=%s\n' "$(base64 -w0 "$state/config/ca.crt")"
} > "$state/app.env.next"
mv -Tf -- "$state/app.env.next" "$state/app.env"
echo "Fitbest locker EMQX $version is healthy on the private application network."
