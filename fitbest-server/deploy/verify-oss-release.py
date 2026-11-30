import base64
import json
import os
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import uuid4
from xml.etree import ElementTree

import oss2

ORIGIN = "https://cloud.thinkfiter.com"
PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jLZkAAAAASUVORK5CYII="
)


def config():
    with TemporaryDirectory() as temp:
        path = Path(temp)
        os.umask(0o077)
        (path / ".env").write_text(os.environ["FITBEST_PRODUCTION_ENV"] + "\n")
        (path / "compose.yml").write_text("services:\n  server:\n    image: busybox\n    env_file: [.env]\n")
        output = subprocess.run(
            ["docker", "compose", "config", "--format", "json"],
            cwd=path, capture_output=True, check=True,
        )
    env = json.loads(output.stdout)["services"]["server"]["environment"]
    names = ("ENDPOINT", "BUCKET", "REGION", "ACCESS_KEY_ID", "ACCESS_KEY_SECRET")
    missing = [f"FITBEST_OSS_{name}" for name in names if not env.get(f"FITBEST_OSS_{name}", "").strip()]
    if missing:
        raise SystemExit("Missing OSS environment variables: " + ", ".join(missing))
    return env


def tokens(response, name):
    return {token.strip().lower() for token in response.headers.get(name, "").split(",")}


stage = "production environment parsing"
uploaded = False
bucket = None
key = "equipment-content/.release-probe/" + str(uuid4()) + ".png"
try:
    env = config()
    stage = "OSS client setup"
    endpoint = env["FITBEST_OSS_ENDPOINT"]
    if not endpoint.startswith("https://"):
        raise SystemExit("OSS endpoint must use public HTTPS for browser uploads.")
    os.environ["OSS_ACCESS_KEY_ID"] = env["FITBEST_OSS_ACCESS_KEY_ID"]
    os.environ["OSS_ACCESS_KEY_SECRET"] = env["FITBEST_OSS_ACCESS_KEY_SECRET"]
    auth = oss2.ProviderAuthV4(oss2.credentials.EnvironmentVariableCredentialsProvider())
    bucket = oss2.Bucket(
        auth, endpoint, env["FITBEST_OSS_BUCKET"], region=env["FITBEST_OSS_REGION"],
        is_cname=env.get("FITBEST_OSS_CNAME", "false").lower() == "true", connect_timeout=15,
    )
    put_headers = {
        "Content-Type": "image/png",
        "Content-Length": str(len(PNG)),
        "x-oss-forbid-overwrite": "true",
    }
    put_url = bucket.sign_url("PUT", key, 120, headers=put_headers, slash_safe=True)
    stage = "browser CORS preflight"
    cors_headers = {
        "Origin": ORIGIN,
        "Access-Control-Request-Method": "PUT",
        "Access-Control-Request-Headers": "content-type,x-oss-forbid-overwrite",
    }
    with urlopen(Request(put_url.split("?")[0], method="OPTIONS", headers=cors_headers), timeout=20) as response:
        if response.headers.get("Access-Control-Allow-Origin") not in (ORIGIN, "*"):
            raise RuntimeError
        if "put" not in tokens(response, "Access-Control-Allow-Methods"):
            raise RuntimeError
        allowed = tokens(response, "Access-Control-Allow-Headers")
        if "*" not in allowed and not {"content-type", "x-oss-forbid-overwrite"} <= allowed:
            raise RuntimeError
    print("OSS browser upload CORS verified.", flush=True)
    stage = "signed PUT"
    with urlopen(Request(put_url, data=PNG, method="PUT", headers={"Origin": ORIGIN, **put_headers}), timeout=20) as response:
        uploaded = True
        if response.status != 200 or response.headers.get("Access-Control-Allow-Origin") not in (ORIGIN, "*"):
            raise RuntimeError
    stage = "object metadata"
    head = bucket.head_object(key)
    if head.content_type != "image/png" or head.content_length != len(PNG):
        raise RuntimeError
    stage = "signed range GET"
    get_url = bucket.sign_url(
        "GET", key, 120, params={"response-content-disposition": "inline"}, slash_safe=True,
    )
    with urlopen(Request(get_url, headers={"Range": "bytes=0-15"}), timeout=20) as response:
        if response.status != 206 or response.read() != PNG[:16]:
            raise RuntimeError
    print("OSS V4 signature, PUT, HeadObject and range GET verified.", flush=True)
except Exception as error:
    code = getattr(error, "code", None)
    if isinstance(error, HTTPError):
        try:
            code = ElementTree.fromstring(error.read(8192)).findtext("Code")
        except ElementTree.ParseError:
            code = None
    safe_code = code if isinstance(code, str) and re.fullmatch(r"[A-Za-z0-9]+", code) else type(error).__name__
    status = getattr(error, "status", None)
    raise SystemExit(f"OSS verification failed at {stage}: HTTP {status or 'unavailable'} ({safe_code}).") from None
finally:
    if uploaded:
        try:
            bucket.delete_object(key)
            print("OSS synthetic probe object removed.", flush=True)
        except Exception:
            print(f"OSS synthetic probe retained at {key} (no catalog entry).", flush=True)
