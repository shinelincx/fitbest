import json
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


def query(label, path, data):
    identifier = str(uuid.uuid4())
    request = dict(method="get", url=path, data=json.dumps(data), uuid=identifier, backTopic=REPLY)
    try:
        with socket.create_connection(("127.0.0.1", 1883),timeout=10) as connection, connection.makefile("rb") as stream:
            payload = field("MQTT") + bytes([4,194,0,15])
            payload += field("sh002-history-" + uuid.uuid4().hex[:12]) + field("fitbest-sh002-probe") + field(password)
            connection.sendall(frame(16,payload))
            assert receive(stream) == (32,b"\0\0")
            connection.sendall(frame(130,b"\0\1" + field(REPLY) + b"\0"))
            assert receive(stream) == (144,b"\0\1\0")
            connection.sendall(frame(48,field(REQUEST) + json.dumps(request).encode()))
            kind, body = receive(stream)
            assert kind == 48 and body.startswith(field(REPLY))
            result = json.loads(body[len(field(REPLY)):])
            assert result.get("uuid") == identifier
    except socket.timeout:
        print(label, "no matching reply")
        return None
    code = result.get("code")
    entries = result.get("data")
    if isinstance(entries,str) and entries.startswith("["):
        try:
            entries = json.loads(entries)
        except ValueError:
            pass
    if type(code) is not int:
        print(label,"no numeric result code")
        return None
    print(label, "code", code, "type", type(entries).__name__,
          "route missing", "is not found" in str(result.get("msg")))
    if code == 0 and isinstance(entries,list):
        print(label,"row count",len(entries),"rows with stable ID",
              sum(isinstance(row,dict) and isinstance(row.get("recordId"),str) and bool(row["recordId"]) for row in entries))
        return [row.get("recordId") for row in entries if isinstance(row,dict)]
    return None


base = query("Default history","/record/list",{})
data_first = query("Data page 0","/record/list",{"pageNO":"0","pageSize":"1"})
url_first = query("URL page 0","/record/list?pageNO=0&pageSize=1",{})
if data_first and len(data_first) == 1:
    second = query("Data page 1","/record/list",{"pageNO":"1","pageSize":"1"})
    print("Data next page differs:",second is not None and second != data_first)
if url_first and len(url_first) == 1:
    second = query("URL page 1","/record/list?pageNO=1&pageSize=1",{})
    print("URL next page differs:",second is not None and second != url_first)
query("URL bounded history","/record/list?startTime=2026-12-01&endTime=2026-12-02&pageNO=0&pageSize=10",{})
