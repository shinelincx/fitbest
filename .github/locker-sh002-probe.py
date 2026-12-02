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


def subscribed():
    command = subprocess.run(
        ["emqx", "ctl", "topics", "show", REQUEST_TOPIC],
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, universal_newlines=True,
        stdin=subprocess.DEVNULL, timeout=8,
    )
    return any(line.startswith(REQUEST_TOPIC + " -> ") for line in command.stdout.splitlines())


deadline = time.monotonic() + 90
while not subscribed():
    if time.monotonic() >= deadline:
        raise SystemExit("Cabinet subscription not observed. No query sent.")
    time.sleep(4)

print("Cabinet subscription observed for SH002.", flush=True)
state = Path("/etc/emqx/fitbest-sh002-pilot")
password = (state / "operator.password").read_text().strip()
request_id = str(uuid.uuid4())
request = {"method": "get", "url": "/box/list", "data": "{}", "uuid": request_id, "backTopic": REPLY_TOPIC}
with socket.create_connection(("127.0.0.1", 1883), timeout=12) as conn, conn.makefile("rb") as stream:
    auth = field("MQTT") + bytes([4, 194, 0, 20])
    auth += field("sh002-box-" + uuid.uuid4().hex[:12]) + field("fitbest-sh002-probe") + field(password)
    conn.sendall(publish_packet(16, auth))
    assert receive_packet(stream) == (32, b"\0\0")
    conn.sendall(publish_packet(130, b"\0\1" + field(REPLY_TOPIC) + b"\0"))
    assert receive_packet(stream) == (144, b"\0\1\0")
    conn.sendall(publish_packet(48, field(REQUEST_TOPIC) + json.dumps(request).encode()))
    try:
        kind, payload = receive_packet(stream)
    except socket.timeout:
        raise SystemExit("Cabinet subscribed but did not reply to GET /box/list.") from None
    assert kind == 48
    topic = field(REPLY_TOPIC)
    assert payload.startswith(topic)
    response = json.loads(payload[len(topic):])
    assert response.get("uuid") == request_id
    os.umask(0o077)
    (state / ("box-list-" + request_id + ".json")).write_text(json.dumps(response, ensure_ascii=False), encoding="utf-8")
    code = response.get("code")
    data = response.get("data")
    print("Correlated GET /box/list response. Code:", code if type(code) is int else "(not an integer)")
    print("Data type:", type(data).__name__)
    if isinstance(data, list):
        print("Rows:", len(data))
    if code != 0:
        raise SystemExit("The cabinet returned an application error.")
