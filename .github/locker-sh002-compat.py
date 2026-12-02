import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import time


def run(*args):
    return subprocess.run(args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                          stderr=subprocess.STDOUT, universal_newlines=True, timeout=30)


def write_config(path, text):
    perms = path.stat()
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=str(path.parent), delete=False) as stream:
        temp = Path(stream.name)
        stream.write(text)
    try:
        os.chown(str(temp), perms.st_uid, perms.st_gid)
        os.chmod(str(temp), perms.st_mode & 0o777)
        temp.replace(path)
    finally:
        if temp.exists():
            temp.unlink()


state = Path("/etc/emqx/fitbest-sh002-pilot")
acl = state / "acl.conf"
config = Path("/etc/emqx/emqx.conf").resolve()
original = config.read_text(encoding="utf-8")
marker = "# Fitbest SH002 TCP pilot"
assert original.count(marker) == 1
head, pilot = original.split(marker)
assert "no_match = deny" in pilot and str(acl) in pilot
assert acl.read_text().rstrip().endswith("{deny, all}.")
if "deny_action = ignore" in pilot:
    print("Pilot already keeps connections after an unauthorized topic.")
    raise SystemExit(0)
assert pilot.count("deny_action = disconnect") == 1
backup = state / ("emqx.conf.before-partial-subscribe." + str(int(time.time())))
shutil.copy2(str(config), str(backup))
restarted = False
try:
    write_config(config, head + marker + pilot.replace("deny_action = disconnect", "deny_action = ignore"))
    check = run("emqx", "check_config")
    if check.returncode:
        raise RuntimeError("Native EMQX rejected the one-line configuration change")
    restarted = True
    if run("systemctl", "restart", "emqx.service").returncode:
        raise RuntimeError("Native EMQX restart failed")
    for attempt in range(12):
        if "5.8.9" in run("emqx", "ctl", "status").stdout:
            break
        time.sleep(1)
    else:
        raise RuntimeError("EMQX 5.8.9 did not return to service")
    live = run("emqx", "ctl", "conf", "show", "authorization").stdout
    if not re.search(r"deny_action\s*[=:]\s*\"?ignore\b", live):
        raise RuntimeError("Live authorization policy did not report the expected deny action")
except Exception:
    write_config(config, original)
    if restarted:
        run("systemctl", "restart", "emqx.service")
    raise
print("Native EMQX 5.8.9 now rejects unauthorized topics individually. Exact ACL and authentication retained.")
