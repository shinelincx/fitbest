import base64
import ctypes
import ctypes.util
import hashlib
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
from tempfile import TemporaryDirectory

KEY = "FITBEST_DOOR_ACCESS_PHOTO_KEY"
ORIGIN = "FITBEST_DOOR_ACCESS_PUBLIC_ORIGIN"
EXPECTED_ORIGIN = "https://cloud.thinkfiter.com"
EXPECTED_REVISION = "8fa7afb61c1c69a43f61985082a4c049ab9ec399"


def output(*command, **options):
    return subprocess.check_output(command, stderr=subprocess.PIPE, **options)


def container(project, service):
    found = output(
        "docker", "ps", "-q", "--filter", "label=com.docker.compose.project=" + project,
        "--filter", "label=com.docker.compose.service=" + service,
    ).decode().split()
    if len(found) != 1:
        raise RuntimeError("Expected one production container for " + service)
    return found[0]


def probe(root, project):
    active = (root / ".fitbest-current").resolve(strict=True)
    if active.parent != (root / ".fitbest-releases").resolve(strict=True):
        raise RuntimeError("The active release does not resolve inside the release directory.")
    server = container(project, "fitbest-server")
    inspect = json.loads(output("docker", "inspect", server))[0]
    if inspect["Config"]["Labels"].get("org.opencontainers.image.revision") != EXPECTED_REVISION:
        raise RuntimeError("The production image changed. Review the active release first.")
    if inspect["State"]["Health"]["Status"] != "healthy":
        raise RuntimeError("The production server is not healthy.")
    runtime = dict(line.split("=", 1) for line in inspect["Config"]["Env"] if "=" in line)
    postgres = container(project, "postgres")
    sql = "SELECT EXISTS (SELECT 1 FROM door_access_requests WHERE photo IS NOT NULL)"
    has_photos = output(
        "docker", "exec", postgres, "sh", "-c",
        'exec psql -XAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$1"',
        "door-photo", sql,
    ).decode().strip()
    if has_photos not in {"t", "f"}:
        raise RuntimeError("The encrypted photo presence check did not return a boolean.")
    print(json.dumps({
        "active_digest": hashlib.sha256((active / ".env").read_bytes()).hexdigest(),
        "photo_key_configured": len(runtime.get(KEY, "")) >= 32,
        "expected_origin_configured": runtime.get(ORIGIN, "").rstrip("/") == EXPECTED_ORIGIN,
        "has_encrypted_photos": has_photos == "t",
    }))


def effective_env(directory, value):
    (directory / ".env").write_bytes(value)
    config = output("docker", "compose", "config", "--format", "json", cwd=str(directory))
    return json.loads(config)["services"]["server"]["environment"]


def diagnose(project):
    server = container(project, "fitbest-server")
    revision = output(
        "docker", "inspect", "--format", '{{index .Config.Labels "org.opencontainers.image.revision"}}', server
    ).decode().strip()
    postgres = container(project, "postgres")
    sql = """
        SELECT json_build_object(
            'grant_state', g.state, 'attempts', g.attempts,
            'face_active', COALESCE(g.face_state='active' AND g.effective_face_id=m.face_id, false),
            'failure_kind', CASE
                WHEN g.failure IS NULL THEN null
                WHEN position('400014' IN g.failure)>0 THEN 'vendor_parameter_validation'
                WHEN position('appNo' IN g.failure)>0 THEN 'app_number_missing'
                ELSE 'other'
            END,
            'remote_person_known', m.remote_person IS NOT NULL,
            'remote_face_present', m.remote_face_key IS NOT NULL,
            'on_current_face', COALESCE(m.remote_face_id=m.face_id, false),
            'approved_face_with_photo', r.state='approved' AND r.photo IS NOT NULL AND r.photo_until>now(),
            'bound_device_known', g.remote_device IS NOT NULL,
            'remote_group_known', g.remote_group IS NOT NULL,
            'issue_attempted', g.attempted_at IS NOT NULL,
            'issue_batch_known', g.batch_no IS NOT NULL,
            'application_enabled', EXISTS (SELECT 1 FROM door_access_application WHERE enabled)
        )
        FROM door_access_grants g
        JOIN gyms s ON s.id=g.gym_id
        JOIN door_access_members m ON m.org_id=s.org_id AND m.user_id=g.user_id
        JOIN door_access_requests r ON r.id=m.face_id
        WHERE g.reservation_id IS NULL AND g.allowed AND s.name='厦门'
        ORDER BY r.created_at DESC LIMIT 1
    """
    evidence = output(
        "docker", "exec", postgres, "sh", "-c",
        'exec psql -XAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$1"',
        "door-photo", sql,
    ).decode().strip()
    print(json.dumps({"revision": revision, "delivery": json.loads(evidence) if evidence else None}))


def sealed_payload(value):
    key = base64.b64decode(os.environ["ACTIONS_KEY"], validate=True)
    if len(key) != 32:
        raise RuntimeError("The GitHub Actions public key must be 32 bytes.")
    sodium = ctypes.CDLL(ctypes.util.find_library("sodium") or "libsodium.so.23")
    if sodium.sodium_init() < 0:
        raise RuntimeError("Cannot initialize sealed-box encryption.")
    sealed = ctypes.create_string_buffer(len(value) + 48)
    sodium.crypto_box_seal.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_ulonglong, ctypes.c_char_p]
    if sodium.crypto_box_seal(sealed, value, len(value), key) != 0:
        raise RuntimeError("Cannot seal the updated production secret.")
    return {"key_id": os.environ["ACTIONS_KEY_ID"], "encrypted_value": base64.b64encode(sealed.raw).decode("ascii")}


def check(operation, evidence):
    raw = os.environ["FITBEST_PRODUCTION_ENV"].encode()
    if not raw.endswith(b"\n"):
        raw += b"\n"
    if evidence.pop("active_digest") != hashlib.sha256(raw).hexdigest():
        raise RuntimeError("The Actions secret and production release environment do not match.")
    print(json.dumps(evidence), flush=True)
    if operation == "verify":
        if not evidence["photo_key_configured"] or not evidence["expected_origin_configured"]:
            raise RuntimeError("The new photo configuration is not active in the production container.")
        return

    os.umask(0o077)
    with TemporaryDirectory() as temporary:
        directory = Path(temporary)
        (directory / "compose.yml").write_text(
            "services:\n  server:\n    image: busybox\n    env_file: [.env]\n", encoding="utf-8"
        )
        old = effective_env(directory, raw)
        if (len(old.get(KEY) or "") >= 32) != evidence["photo_key_configured"]:
            raise RuntimeError("The runtime and stored photo key statuses differ.")
        origin = old.get(ORIGIN) or ""
        if origin.rstrip("/") not in {"", EXPECTED_ORIGIN}:
            raise RuntimeError("A different photo origin already exists. Confirm it before changing it.")
        if (origin.rstrip("/") == EXPECTED_ORIGIN) != evidence["expected_origin_configured"]:
            raise RuntimeError("The runtime and stored photo origins differ.")
        changes = {}
        if not evidence["photo_key_configured"]:
            if evidence["has_encrypted_photos"]:
                raise RuntimeError("Existing encrypted photos require recovering their original key.")
            changes[KEY] = secrets.token_hex(32)
        if not evidence["expected_origin_configured"]:
            changes[ORIGIN] = EXPECTED_ORIGIN
        if not changes:
            raise RuntimeError("The production photo service is already configured.")
        merged = raw + "".join(f"{name}={value}\n" for name, value in changes.items()).encode("ascii")
        if len(merged) > 49152 or effective_env(directory, merged) != {**old, **changes}:
            raise RuntimeError("The effective environment would change outside the photo settings or exceed the secret limit.")
    path = Path(os.environ["RUNNER_TEMP"]) / "door-photo-config-sealed.json"
    path.write_text(json.dumps(sealed_payload(merged)), encoding="utf-8")
    print("Prepared only these settings: " + ", ".join(changes))


try:
    operation = sys.argv[1]
    if operation == "probe":
        probe(Path(sys.argv[2]), sys.argv[3])
    elif operation == "diagnose":
        diagnose(sys.argv[3])
    elif operation in {"prepare", "verify"}:
        check(operation, json.loads(Path(sys.argv[2]).read_text(encoding="utf-8")))
    else:
        raise RuntimeError("Unsupported photo configuration operation.")
except RuntimeError as error:
    raise SystemExit(str(error)) from None
except Exception as error:
    raise SystemExit(f"Photo configuration check failed ({type(error).__name__}).") from None
