import json
import os
from pathlib import Path
import re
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


def cabinet_clients():
    return {
        line.split("Client(", 1)[1].split(",", 1)[0]
        for line in broker_output("clients", "list")
        if line.startswith("Client(") and "username=fitbest-sh002-cabinet," in line
    }


def report_denials(client_ids):
    journal = subprocess.run(["journalctl", "-u", "emqx.service", "--since", "8 minutes ago", "--no-pager", "-o", "cat"],
                             stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, universal_newlines=True,
                             stdin=subprocess.DEVNULL, timeout=8).stdout.splitlines()
    logs = sorted(Path("/var/log/emqx").glob("emqx.log*"), key=lambda path: path.stat().st_mtime)[-2:]
    for log in logs:
        if log.is_file() and not log.name.endswith(".gz"):
            with log.open("rb") as stream:
                stream.seek(max(0, log.stat().st_size - 400000))
                journal.extend(stream.read().decode("utf-8", "replace").splitlines())
    results = set()
    for line in journal:
        if not re.search(r"authorization_permission_denied|cannot_publish_to_topic_due_to_not_authorized", line):
            continue
        candidates = re.findall(r'(?:clientid|client_id)"?\s*[:=]\s*"?([-\w.:]+)', line)
        if "fitbest-sh002-cabinet" not in line and not client_ids.intersection(candidates):
            continue
        topic = re.search(r'\btopic"?\s*[:=]\s*"?([-A-Za-z0-9/_+.#$:]{1,160})', line)
        if topic:
            operation = "publish" if "cannot_publish_to_topic" in line or "PUBLISH(" in line else "subscribe"
            results.add((operation, topic.group(1)))
    for operation, topic in sorted(results):
        print("SH002 scope denied:", operation, topic, flush=True)
    print("Distinct SH002 topic denials:", len(results), flush=True)


baseline = read_metrics()
peak_sessions = 0
clients_seen = set()
deadline = time.monotonic() + 35
print("Checking live subscriptions for the authenticated SH002 cabinet.", flush=True)
while time.monotonic() < deadline:
    current_clients = cabinet_clients()
    routes = broker_output("subscriptions", "list")
    if any(line.startswith(client + " -> topic:" + REQUEST_TOPIC + " qos:")
           for client in current_clients for line in routes):
        break
    peak_sessions = max(peak_sessions, len(current_clients))
    clients_seen.update(current_clients)
    time.sleep(3)
else:
    print("Peak visible SH002 cabinet sessions:", peak_sessions, flush=True)
    for name, value in read_metrics().items():
        if name in baseline:
            print("Broker-wide delta", name, value - baseline[name], flush=True)
    report_denials(clients_seen)
    raise SystemExit("Cabinet subscription not observed. No query sent.")

print("Cabinet subscription observed for SH002.", flush=True)
state = Path("/etc/emqx/fitbest-sh002-pilot")
password = (state / "operator.password").read_text().strip()
os.umask(0o077)


def query(path, argument="{}"):
    request_id = str(uuid.uuid4())
    request = {"method": "get", "url": path, "data": argument, "uuid": request_id, "backTopic": REPLY_TOPIC}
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
    print("Correlated reply for GET", path, "with {}" if argument else "with empty data",
          "code:", code if type(code) is int else "(not an integer)", "data type:", type(data).__name__, flush=True)
    if path == "/cabinet/get/state" and (type(data) is int or isinstance(data, str) and data in ("0", "1", "2")):
        print("Reported cabinet state code:", data)
    if isinstance(data, list):
        summarize(path, data)
    if code != 0:
        summarize_error(response)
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
    if path == "/box/list":
        lock_ids = [row.get("lockId") for row in rows]
        if all(re.fullmatch(r"[1-9][0-9]{0,8}", str(value)) for value in lock_ids):
            print("Distinct positive lock IDs:", len(set(map(str, lock_ids))))
        states = [str(row.get("state")) for row in rows]
        for value in sorted(set(states)):
            if re.fullmatch(r"[0-9]{1,3}", value):
                print("Box state code", value, "count:", states.count(value))
        unassigned = sum(row.get("useUserId") in (None, "") for row in rows)
        print("Rows with empty or null useUserId:", unassigned)


def summarize_error(response):
    for field in ("msg", "message", "data", "error"):
        if field not in response:
            continue
        value = response[field]
        if isinstance(value, str):
            if re.search(r"password|token|cookie|authorization|bearer|密钥|口令|密码", value, flags=re.I):
                print("Error field", field, "(redacted)")
                continue
            message = " ".join(value.split())
            message = re.sub(r"\b[0-9A-Za-z_-]{16,}\b|\b(?:[0-9]{1,3}\.){3}[0-9]{1,3}\b", "[redacted]", message)
            print("Error field", field, ":", message[:130] if message else "(empty)")
        else:
            print("Error field", field, "type:", type(value).__name__)


box_ok = query("/box/list")
lock_ok = query("/lock/state")
if not lock_ok:
    time.sleep(2)
    lock_ok = query("/lock/state", "")
    query("/cabinet/get/state")
if not box_ok or not lock_ok:
    raise SystemExit("At least one read-only operation did not return a success code.")
