import json
import os
from pathlib import Path
import socket
import struct
import subprocess
import time
import uuid


REQUEST_TOPIC = "/device/forward/000000"
REPLY_TOPIC = "fitbest/lockers/reply/pilot/000000"


def field(value):
    data = value.encode()
    return struct.pack("!H", len(data)) + data


def publish_packet(kind, data):
    size = len(data)
    length = bytearray()
    while size >= 128:
        length.append((size & 127) | 128)
        size >>= 7
    length.append(size)
    return bytes([kind]) + length + data


def receive_packet(stream):
    header = stream.read(1)
    if not header:
        raise EOFError()
    size = 0
    for shift in range(0, 28, 7):
        flag, = stream.read(1)
        size += (flag & 127) << shift
        if flag < 128:
            if size > 1024 * 1024:
                raise ValueError("MQTT packet exceeds the probe limit")
            payload = stream.read(size)
            if len(payload) != size:
                raise EOFError()
            return header[0], payload
    raise ValueError("Bad MQTT size")


def broker_output(*args):
    command = subprocess.run(
        ["emqx", "ctl", *args],
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, universal_newlines=True,
        stdin=subprocess.DEVNULL, timeout=8,
    )
    return command.stdout.splitlines()


METRICS = ("packets.connect.received", "packets.connack.sent", "packets.connack.auth_error",
           "packets.subscribe.received", "packets.subscribe.auth_error", "authorization.deny")


def read_metrics():
    result = {}
    for line in broker_output("broker", "metrics"):
        key, _, value = line.partition(":")
        if key.strip() in METRICS and value.strip().isdigit():
            result[key.strip()] = int(value)
    return result


def cabinet_sessions():
    return sum("username=fitbest-sh002-cabinet," in line for line in broker_output("clients", "list"))


baseline = read_metrics()
peak_sessions = 0
deadline = time.monotonic() + 55
print("Observing SH002 sessions and subscriptions for up to 55 seconds.", flush=True)
while time.monotonic() < deadline:
    if any(line.startswith(REQUEST_TOPIC + " -> ") for line in broker_output("topics", "show", REQUEST_TOPIC)):
        break
    peak_sessions = max(peak_sessions, cabinet_sessions())
    time.sleep(3)
else:
    print("Peak visible SH002 cabinet sessions:", peak_sessions, flush=True)
    for name, value in read_metrics().items():
        if name in baseline:
            print("Broker-wide delta", name, value - baseline[name], flush=True)
    raise SystemExit("Cabinet subscription not observed. No query sent.")

print("Cabinet subscription observed for SH002.", flush=True)
state = Path("/etc/emqx/fitbest-sh002-pilot")
password = (state / "operator.password").read_text().strip()
os.umask(0o077)


def query(path):
    request_id = str(uuid.uuid4())
    request = {"method": "get", "url": path, "data": "{}", "uuid": request_id, "backTopic": REPLY_TOPIC}
    with socket.create_connection(("127.0.0.1", 1883), timeout=12) as conn, conn.makefile("rb") as stream:
        response = read_reply(conn, stream, request)
    if response is None:
        print("Subscription present, no correlated reply for GET", path, flush=True)
        return False
    snapshot = state / (path.strip("/").replace("/", "-") + "-" + request_id + ".json")
    snapshot.write_text(json.dumps(response, ensure_ascii=False), encoding="utf-8")
    code = response.get("code")
    data = response.get("data")
    if isinstance(data, str):
        try:
            data = json.loads(data)
        except ValueError:
            pass
    print("Correlated reply for GET", path, "code:", code if type(code) is int else "(not an integer)", "data type:", type(data).__name__)
    if isinstance(data, list):
        summarize(path, data)
    return code == 0


def read_reply(conn, stream, request):
    auth = field("MQTT") + bytes([4, 194, 0, 20])
    auth += field("sh002-box-" + uuid.uuid4().hex[:12]) + field("fitbest-sh002-probe") + field(password)
    conn.sendall(publish_packet(16, auth))
    assert receive_packet(stream) == (32, b"\0\0")
    conn.sendall(publish_packet(130, b"\0\1" + field(REPLY_TOPIC) + b"\0"))
    assert receive_packet(stream) == (144, b"\0\1\0")
    conn.sendall(publish_packet(48, field(REQUEST_TOPIC) + json.dumps(request).encode()))
    topic = field(REPLY_TOPIC)
    deadline = time.monotonic() + 12
    while time.monotonic() < deadline:
        try:
            kind, payload = receive_packet(stream)
        except socket.timeout:
            return None
        if kind == 48 and payload.startswith(topic):
            try:
                response = json.loads(payload[len(topic):])
            except ValueError:
                continue
            if isinstance(response, dict) and response.get("uuid") == request["uuid"]:
                return response
    return None


def summarize(path, data):
    fields = ("boxId", "lockId", "state", "useUserId", "unLock", "doorClosed", "doorOpened")
    rows = [row for row in data if isinstance(row, dict)]
    for key in fields:
        field_count = sum(key in row for row in rows)
        if field_count:
            print("GET", path, "field", key, "present in", field_count, "rows")
    print("GET", path, "total rows:", len(data))


checks = [query(path) for path in ("/box/list", "/lock/state")]
if not all(checks):
    raise SystemExit("At least one read-only operation did not return a success code.")
