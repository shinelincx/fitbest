import json
import os
import sys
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
    if l.startswith("Client(") and "username=fitbest-sh002-cabinet," in l
]
subscriptions = ctl("subscriptions","list")
if not any(line.startswith(client + " -> topic:" + REQUEST + " qos:") for client in clients for line in subscriptions):
    raise SystemExit("No authenticated SH002 subscription. No query sent.")
password = Path("/etc/emqx/fitbest-sh002-pilot/operator.password").read_text().strip()



def query(path, open_until=None):
    with socket.create_connection(("127.0.0.1", 1883), timeout=5) as connection, connection.makefile("rb") as stream:
        connect = field("MQTT") + bytes([5, 194, 0, 15, 0])
        connect += field("sh002-inspect-" + uuid.uuid4().hex[:12])
        connection.sendall(frame(16, connect + field("fitbest-sh002-probe") + field(password)))
        kind, connack = receive(stream)
        if kind != 32 or len(connack) < 3 or connack[:2] != bytes([0, 0]):
            raise RuntimeError("Probe account rejected")
        connection.sendall(frame(130, bytes([0, 1, 0]) + field(REPLY) + bytes([0])))
        kind, suback = receive(stream)
        if kind != 144 or len(suback) < 4 or suback[:2] != bytes([0, 1]) or suback[-1] != 0:
            raise RuntimeError("Probe subscription rejected")
        identifier = str(uuid.uuid4())
        request = dict(method="get", url=path, data="{}", uuid=identifier, backTopic=REPLY)
        properties = bytes([0])
        if open_until is not None:
            if path != "/box/open" or not time.time() < open_until <= time.time() + 240:
                raise RuntimeError("On-site confirmation expired")
            request["method"] = "post"
            request["data"] = json.dumps(dict(type=0, boxList=[1], startLock=1, endLock=1))
            latch = "/var/lib/emqx/fitbest-sh002-lock-1-20261202-attempt"
            with os.fdopen(os.open(latch, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as stamp:
                stamp.write("{} {}\n".format(time.time(), identifier))
                stamp.flush()
                os.fsync(stamp.fileno())
            print("Sending one non-retained request to SH002 lock 1:", identifier, flush=True)
            properties = bytes([5, 2]) + struct.pack("!I", 5)
        connection.sendall(frame(48, field(REQUEST) + properties + json.dumps(request).encode()))
        deadline = time.monotonic() + 8
        while time.monotonic() < deadline:
            connection.settimeout(max(0.1, deadline - time.monotonic()))
            kind, payload = receive(stream)
            if kind == 48 and payload.startswith(field(REPLY)):
                offset, property_length = len(field(REPLY)), 0
                for shift in range(0, 28, 7):
                    entry = payload[offset]
                    offset += 1
                    property_length += (entry & 127) << shift
                    if entry < 128:
                        break
                result = json.loads(payload[offset + property_length:])
                if result.get("uuid") == identifier:
                    return result
        raise TimeoutError("No correlated SH002 reply")


if len(sys.argv) == 2:
    open_until = int(sys.argv[1])
    before = query("/box/list")
    data = before.get("data")
    if isinstance(data, str):
        data = json.loads(data)
    rows = [row for row in data if isinstance(row, dict) and str(row.get("lockId")) == "1"] if isinstance(data, list) else []
    if (before.get("code") != 0 or len(rows) != 1 or str(rows[0].get("state")) != "0"
            or "useUserId" not in rows[0] or rows[0]["useUserId"] not in (None, "")):
        raise SystemExit("The cabinet did not report lock 1 free. No open request sent.")
    print("SH002 lock 1 reported available before the controlled test.", flush=True)
    result = query("/box/open", open_until)
    code = result.get("code")
    print("Correlated open reply code:", code if type(code) is int else None,
          "route missing:", "is not found" in str(result.get("msg")),
          "doorOpened:", result.get("doorOpened") if type(result.get("doorOpened")) is bool else "unavailable",
          "data type:", type(result.get("data")).__name__, flush=True)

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
