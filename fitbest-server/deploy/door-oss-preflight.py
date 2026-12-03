import json
import os
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory
import uuid

import oss2
from oss2.credentials import EnvironmentVariableCredentialsProvider


with TemporaryDirectory() as temporary:
    root = Path(temporary)
    (root / ".env").write_text(os.environ["FITBEST_PRODUCTION_ENV"], encoding="utf-8")
    (root / "compose.yml").write_text("services:\n  probe:\n    image: busybox\n    env_file: [.env]\n", encoding="utf-8")
    response = subprocess.run(["docker", "compose", "config", "--format", "json"], cwd=root,
                              capture_output=True, check=False)
    if response.returncode:
        raise SystemExit("Could not resolve the production configuration")
    settings = json.loads(response.stdout)["services"]["probe"]["environment"]

direct_bucket = settings.get("FITBEST_DOOR_OSS_BUCKET")
candidate_bucket = direct_bucket or settings.get("FITBEST_OSS_BUCKET")
print(json.dumps({"door_bucket_configured": bool(direct_bucket), "candidate_bucket_configured": bool(candidate_bucket)}))
if not candidate_bucket:
    raise SystemExit("Configure a private production OSS bucket before deploying face storage")

def setting(suffix):
    return settings.get("FITBEST_DOOR_OSS_" + suffix, settings.get("FITBEST_OSS_" + suffix, ""))

endpoint = setting("ENDPOINT")
if not endpoint.startswith("https://"):
    raise SystemExit("Candidate OSS endpoint must support HTTPS")
os.environ["OSS_ACCESS_KEY_ID"] = setting("ACCESS_KEY_ID")
os.environ["OSS_ACCESS_KEY_SECRET"] = setting("ACCESS_KEY_SECRET")
auth = oss2.ProviderAuthV4(EnvironmentVariableCredentialsProvider())
bucket = oss2.Bucket(auth, endpoint, candidate_bucket, region=setting("REGION"),
                     is_cname=(setting("CNAME").lower() == "true"), connect_timeout=8)
key = "door-access/faces/" + str(uuid.uuid4())
payload = b"Fitbest deployment test, no user data"

def action(name, run):
    try:
        return run()
    except oss2.exceptions.OssError as error:
        code = str(error.code)
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,48}", code):
            code = "Unknown"
        raise SystemExit(f"OSS {name} did not succeed: HTTP {error.status}, {code}") from None
    except Exception as error:
        raise SystemExit(f"OSS {name} did not succeed: {type(error).__name__}") from None

# Check DeleteObject first on the brand-new random key so a missing permission leaves no object behind.
action("delete-permission check", lambda: bucket.delete_object(key))
try:
    action("upload", lambda: bucket.put_object(key, payload, headers={"x-oss-server-side-encryption": "AES256"}))
    if action("read", lambda: bucket.get_object(key).read()) != payload:
        raise SystemExit("OSS returned unexpected verification bytes")
finally:
    action("cleanup", lambda: bucket.delete_object(key))

try:
    bucket.get_object(key).read()
except oss2.exceptions.NoSuchKey:
    print(json.dumps({"upload": True, "read": True, "delete": True, "read_after_delete": 404}))
except oss2.exceptions.OssError as error:
    raise SystemExit(f"Could not confirm deletion: HTTP {error.status}") from None
else:
    raise SystemExit("Verification object is still readable")
