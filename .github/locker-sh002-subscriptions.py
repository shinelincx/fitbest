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


def replace_acl(path, content):
    perms = path.stat()
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=str(path.parent), delete=False) as stream:
        temp = Path(stream.name)
        stream.write(content)
    try:
        os.chown(str(temp), perms.st_uid, perms.st_gid)
        os.chmod(str(temp), perms.st_mode & 0o777)
        temp.replace(path)
    finally:
        if temp.exists():
            temp.unlink()


state = Path("/etc/emqx/fitbest-sh002-pilot")
acl = state / "acl.conf"
original = acl.read_text(encoding="utf-8")
config = Path("/etc/emqx/emqx.conf").read_text(encoding="utf-8")
assert "# Fitbest SH002 TCP pilot" in config and str(acl) in config and "no_match = deny" in config
assert original.count("{deny, all}.") == 1 and original.rstrip().endswith("{deny, all}.")
topics = ("box", "cabinet", "time-limit", "user")
topic_filter = ", ".join('{eq, "/device/{}/000000"}'.format(name) for name in topics)
rule = '{allow, {username, "fitbest-sh002-cabinet"}, subscribe, [' + topic_filter + ']}.\n'
if rule in original:
    print("Firmware subscription allowlist is already configured.")
    raise SystemExit(0)
backup = state / ("acl.conf.before-firmware-subscriptions." + str(int(time.time())))
shutil.copy2(str(acl), str(backup))
restarted = False
try:
    replace_acl(acl, original.replace("{deny, all}.", rule + "{deny, all}."))
    if run("emqx", "check_config").returncode:
        raise RuntimeError("Native EMQX rejected the exact device subscription list")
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
    if str(acl) not in live or not re.search(r"no_match\s*[=:]\s*\"?deny\b", live):
        raise RuntimeError("Live authorization policy no longer points to the exact deny-by-default ACL")
except Exception:
    replace_acl(acl, original)
    if restarted:
        run("systemctl", "restart", "emqx.service")
    raise
print("Added four exact subscribe-only rules for SH002 firmware startup. Publisher permissions unchanged.")
