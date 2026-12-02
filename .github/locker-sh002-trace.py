import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import time


def command(*argv):
    return subprocess.run(argv, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL, universal_newlines=True, timeout=10).stdout


def live_cabinet():
    candidates = []
    for line in command("emqx", "ctl", "clients", "list").splitlines():
        match = re.match(r"Client\(([-\w.:]+), username=fitbest-sh002-cabinet,", line)
        if match:
            candidates.append(match.group(1))
    if len(candidates) == 1:
        return candidates[0]


if "/device/forward/000000 -> " in command("emqx", "ctl", "topics", "show", "/device/forward/000000"):
    raise SystemExit(0)
client_id = live_cabinet()
if client_id is None:
    print("Trace skipped: a single pilot cabinet session was not visible.")
    raise SystemExit(0)

pid = command("systemctl", "show", "-p", "MainPID", "--value", "emqx.service").strip()
owner = Path("/proc") / pid
assert pid.isdigit() and owner.is_dir()
stat = owner.stat()
trace_dir = Path(tempfile.mkdtemp(prefix="sh002-subscription-", dir="/var/lib/emqx"))
os.chown(str(trace_dir), stat.st_uid, stat.st_gid)
trace = trace_dir / "trace.log"
started = False
try:
    result = command("emqx", "ctl", "trace", "start", "client", client_id, str(trace), "all", "text")
    if "successfully" not in result:
        raise SystemExit("Could not start the exact-client trace.")
    started = True
    command("emqx", "ctl", "clients", "kick", client_id)
    deadline = time.monotonic() + 48
    observed = set()
    while time.monotonic() < deadline:
        for part in trace_dir.glob("trace.log*"):
            raw = part.read_text(encoding="utf-8", errors="replace")
            for line in raw.splitlines():
                if "mqtt_packet_received" in line and "SUBSCRIBE(" in line and "TopicFilters=[" in line:
                    filters = line.split("TopicFilters=[", 1)[1].split("]", 1)[0]
                    observed.update(re.findall(r"(?:^|,)([-A-Za-z0-9_/$+#.:]+)(?=[(,\]])", filters + "]"))
        if observed:
            time.sleep(1)
            break
        time.sleep(2)
    for topic in sorted(observed):
        print("SH002 firmware requested filter:", topic)
    print("Captured subscription filters:", len(observed))
finally:
    if started:
        command("emqx", "ctl", "trace", "stop", "client", client_id)
    shutil.rmtree(str(trace_dir))
