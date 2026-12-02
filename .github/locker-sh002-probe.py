import os
from pathlib import Path
import socket
import struct
import uuid


def pack(value):
    if isinstance(value, str):
        value = value.encode()
    return struct.pack("!H", len(value)) + value


def send(sock, kind, payload):
    assert len(payload) < 128
    sock.sendall(bytes([kind, len(payload)]) + payload)


def read(sock, size):
    data = b""
    while len(data) < size:
        chunk = sock.recv(size - len(data))
        if not chunk:
            raise EOFError()
        data += chunk
    return data


def packet(sock):
    kind, size = read(sock, 2)
    assert size < 128
    return kind, read(sock, size)


def connect(user=None, password=None, reject=False):
    sock = socket.create_connection(("127.0.0.1", 1883), timeout=5)
    flags = 2
    payload = pack("sh002-" + uuid.uuid4().hex[:12])
    if user:
        flags |= 192
        payload += pack(user) + pack(password)
    send(sock, 16, pack("MQTT") + bytes([4, flags, 0, 15]) + payload)
    kind, reply = packet(sock)
    assert kind == 32 and len(reply) == 2
    if reject:
        assert reply[1] in (4, 5)
        sock.close()
    else:
        assert reply[1] == 0
    return sock


def subscribe(sock, topic, allowed):
    send(sock, 130, b"\x00\x01" + pack(topic) + b"\x00")
    try:
        kind, reply = packet(sock)
    except (EOFError, ConnectionResetError):
        assert not allowed
        return
    assert (kind, reply) == (144, b"\x00\x01" + (b"\x00" if allowed else b"\x80"))


def deny_publish(sock, topic, retained=False):
    send(sock, 50 | retained, pack(topic) + b"\x00\x01" + b"broker-preflight")
    try:
        packet(sock)
    except (EOFError, ConnectionResetError):
        return
    raise AssertionError("Unexpected acknowledgment for forbidden publish")


cabinet = "fitbest-sh002-cabinet"
operator = "fitbest-sh002-probe"
password = os.environ["CABINET_PASSWORD"]
operator_password = (Path(os.environ["STATE"]) / "operator.password").read_text().strip()
request = "/device/forward/000000"
reply = "fitbest/lockers/reply/pilot/000000"

connect(reject=True)
connect(cabinet, "invalid", reject=True)
with connect(cabinet, password) as sock:
    subscribe(sock, request, True)
with connect(cabinet, password) as sock:
    subscribe(sock, "/device/forward/#", False)
with connect(cabinet, password) as sock:
    subscribe(sock, reply, False)
with connect(cabinet, password) as sock:
    deny_publish(sock, "fitbest/lockers/reply/pilot/invalid")
with connect(cabinet, password) as sock:
    deny_publish(sock, reply, retained=True)
with connect(operator, operator_password) as receiver, connect(cabinet, password) as sender:
    subscribe(receiver, reply, True)
    probe = b"sh002-broker-preflight"
    send(sender, 48, pack(reply) + probe)
    assert packet(receiver) == (48, pack(reply) + probe)
print("Authentication, exact request subscription, callback delivery, and forbidden topics verified.")
