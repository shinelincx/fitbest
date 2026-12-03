import json
import re
import time
from pathlib import Path
import socket
import struct
import subprocess
import uuid

REQUEST = "/device/forward/000000"
REPLY = "fitbest/lockers/reply/pilot/000000"


def ctl(*args):
    return subprocess.run(["emqx", "ctl", *args], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                          universal_newlines=True, stdin=subprocess.DEVNULL, timeout=8).stdout.splitlines()


def field(value):
    data = value.encode()
    return struct.pack("!H", len(data)) + data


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
        raise EOFError()
    size = 0
    for shift in range(0, 28, 7):
        remaining, = stream.read(1)
        size += (remaining & 127) << shift
        if remaining < 128:
            if size > 1048576:
                raise ValueError("Reply exceeds the diagnostic limit")
            return head[0], stream.read(size)
    raise ValueError("Invalid MQTT remaining length")


clients = [
    l.split("Client(",1)[1].split(",",1)[0] for l in ctl("clients","list")
    if l.startswith("Client(") and "username=fitbest-sh002-cabinet," in l and "connected=true" in l
]
print("Connected sessions with the SH002 cabinet identity:", len(clients), flush=True)
subscriptions = ctl("subscriptions","list")
forward_matches = sum(line.startswith(client + " -> topic:" + REQUEST + " qos:")
                      for client in clients for line in subscriptions)
print("SH002 subscriptions to the configured forward topic:", forward_matches, flush=True)
if not forward_matches:
    raise SystemExit("No authenticated SH002 subscription. No query sent.")
password = Path("/etc/emqx/fitbest-sh002-pilot/operator.password").read_text().strip()



def query(path):
    with socket.create_connection(("127.0.0.1", 1883), timeout=5) as connection, connection.makefile("rb") as stream:
        connect = field("MQTT") + bytes([4, 194, 0, 15])
        connect += field("sh002-inspect-" + uuid.uuid4().hex[:12])
        connection.sendall(frame(16, connect + field("fitbest-sh002-probe") + field(password)))
        if receive(stream) != (32, bytes([0, 0])):
            raise RuntimeError("Probe account rejected")
        connection.sendall(frame(130, bytes([0, 1]) + field(REPLY) + bytes([0])))
        if receive(stream) != (144, bytes([0, 1, 0])):
            raise RuntimeError("Probe subscription rejected")
        identifier = str(uuid.uuid4())
        request = dict(method="get", url=path, data="{}", uuid=identifier, backTopic=REPLY)
        connection.sendall(frame(48, field(REQUEST) + json.dumps(request).encode()))
        deadline = time.monotonic() + 8
        while time.monotonic() < deadline:
            connection.settimeout(max(0.1, deadline - time.monotonic()))
            kind, payload = receive(stream)
            if kind == 48 and payload.startswith(field(REPLY)):
                result = json.loads(payload[len(field(REPLY)):])
                if result.get("uuid") == identifier:
                    return result
        raise TimeoutError("No correlated SH002 reply")


for route in ("/cabinet/get", "/lock/state", "/box/list"):
    try:
        result = query(route)
    except socket.timeout:
        print(route, "no correlated reply", flush=True)
        continue
    code = result.get("code")
    data = result.get("data")
    if isinstance(data, str) and data.lstrip().startswith(("[", "{")):
        data = json.loads(data)
    print(route, "code", code if type(code) is int else None,
          "route missing", "is not found" in str(result.get("msg")), flush=True)
    if code != 0:
        continue
    if route == "/cabinet/get" and isinstance(data, dict):
        version = str(data.get("version", ""))
        print("Reported firmware version:", version if re.fullmatch(r"[a-zA-Z0-9_. +-]{1,50}", version) else "unavailable")
    if isinstance(data, list):
        rows = [row for row in data if isinstance(row, dict)]
        numbers = [int(str(row["lockId"])) for row in rows if re.fullmatch(r"[1-9][0-9]{0,7}", str(row.get("lockId", "")))]
        known_fields = ("unLock", "doorClosed", "doorOpen", "doorOpened", "doorState", "doorStatus")
        print("Rows:", len(rows), "lock numbers:", sorted(numbers),
              "state fields observed:", [key for key in known_fields if any(key in row for row in rows)])
        print("Reported field names:", sorted({key for row in rows for key in row if re.fullmatch(r"[A-Za-z_]\w{0,39}", key)}))
        for row in rows:
            if re.fullmatch(r"[1-9][0-9]{0,7}", str(row.get("lockId", ""))):
                states = {key: (row[key] if type(row[key]) in (bool, int) else type(row[key]).__name__)
                          for key in known_fields if key in row}
                if states:
                    print("Lock", row["lockId"], "state signals:", json.dumps(states, sort_keys=True))
