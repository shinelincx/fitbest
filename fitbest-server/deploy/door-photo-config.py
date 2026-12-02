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
            'retry_in_seconds', CASE WHEN g.state IN ('queued','syncing','partial','failed','revoking')
                THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (g.next_attempt-now()))))::int END,
            'vendor_error_code', substring(g.failure from '[0-9]{6}'),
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
    caches = list(Path("/tmp").glob("fitbest-image-*"))
    def cached_bytes():
        total = 0
        for cache in caches:
            for entry in cache.rglob("*"):
                try:
                    if entry.is_file():
                        total += entry.stat().st_size
                except FileNotFoundError:
                    pass
        return total
    before = cached_bytes()
    if caches:
        from time import sleep
        sleep(8)
    print(json.dumps({
        "revision": revision, "delivery": json.loads(evidence) if evidence else None,
        "verified_app_number_saved": application_credentials(server, postgres).get("appNo") == "__UNI__E32B021",
        "image_cache_bytes": before, "bytes_added_in_sample": cached_bytes() - before,
    }))


def application_credentials(server, postgres):
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    entries = json.loads(output("docker", "inspect", "--format", "{{json .Config.Env}}", server))
    runtime = dict(line.split("=", 1) for line in entries if "=" in line)
    sql = "SELECT encode(credentials,'hex') FROM door_access_application WHERE id=1 AND enabled"
    sealed = bytes.fromhex(output(
        "docker", "exec", postgres, "sh", "-c",
        'exec psql -XAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$1"',
        "door-photo", sql,
    ).decode().strip())
    return json.loads(AESGCM(base64.b64decode(runtime["FITBEST_HIKIOT_CONFIG_KEY"]))
        .decrypt(sealed[:12], sealed[12:], None))


def check_vendor_contract(project):
    from cryptography.hazmat.primitives import serialization
    import urllib.parse
    import urllib.request

    server = container(project, "fitbest-server")
    postgres = container(project, "postgres")
    app = application_credentials(server, postgres)
    if not app["internal"]:
        raise RuntimeError("The vendor probe requires the scoped internal application.")
    base = "https://open-api.hikiot.com"
    auth = urllib.request.Request(
        base + "/auth/exchangeAppToken", data=json.dumps({k: app[k] for k in ("appKey", "appSecret")}).encode(),
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(auth, timeout=8) as response:
        token_reply = json.load(response)
    if token_reply.get("code") != 0:
        print(json.dumps({"exchange_code": token_reply.get("code")}))
        return
    headers = {
        "Content-Type": "application/json",
        "App-Access-Token": token_reply["data"]["appAccessToken"],
        "User-Access-Token": app["developerToken"],
    }
    app_key = serialization.load_der_private_key(base64.b64decode(app["appSecret"]), password=None)
    numbers = app_key.private_numbers()
    width = (app_key.key_size + 7) // 8
    team_sql = """
        SELECT DISTINCT t.auth_team_no FROM door_access_teams t
        JOIN gyms g ON g.org_id=t.org_id
        JOIN door_access_devices d ON d.gym_id=g.id AND d.auth_team_no=t.auth_team_no
        WHERE t.enabled AND g.name='厦门' AND d.name='厦门运动馆'
    """
    teams = output(
        "docker", "exec", postgres, "sh", "-c",
        'exec psql -XAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$1"',
        "door-photo", team_sql,
    ).decode().splitlines()
    if len(teams) != 1:
        raise RuntimeError("Could not identify the one authorized pilot team.")
    for name, params in (("missing_app_no", {"page": 1, "size": 50}),
                         ("verified_app_no", {"appNo": "__UNI__E32B021", "page": 1, "size": 50})):
        query = urllib.parse.urlencode(sorted(params.items()))
        if app["encrypted"]:
            message = urllib.parse.quote_plus(query).encode()
            if len(message) > width - 11:
                raise RuntimeError("Vendor probe request exceeded one encryption block.")
            padded = b"\x00\x01" + b"\xff" * (width - len(message) - 3) + b"\x00" + message
            block = pow(int.from_bytes(padded, "big"), numbers.d, numbers.public_numbers.n).to_bytes(width, "big")
            query = urllib.parse.urlencode({"querySecret": base64.b64encode(block).decode()})
        request = urllib.request.Request(base + "/issue/v1/authorityConfig/page?" + query, headers=headers)
        with urllib.request.urlopen(request, timeout=8) as response:
            result = json.load(response)
        rows = result.get("data")
        if result.get("code") == 0 and isinstance(rows, str) and app["encrypted"]:
            from cryptography.hazmat.primitives.asymmetric import padding
            encoded = base64.b64decode(rows)
            decoded = b"".join(app_key.decrypt(encoded[i:i+width], padding.PKCS1v15()) for i in range(0, len(encoded), width))
            rows = json.loads(urllib.parse.unquote_plus(decoded.decode()))
        matching_team = isinstance(rows, list) and bool(rows) and all(row.get("teamNo") == teams[0] for row in rows)
        print(json.dumps({
            "probe": name, "code": result.get("code"), "returned_count": result.get("count"),
            "returned_rows_belong_to_pilot_team": matching_team,
        }))


def retry_existing_face(project):
    server = container(project, "fitbest-server")
    postgres = container(project, "postgres")
    if application_credentials(server, postgres).get("appNo") != "__UNI__E32B021":
        raise RuntimeError("The verified application number has not been saved.")
    sql = """
        WITH eligible AS MATERIALIZED (
            SELECT g.id FROM door_access_grants g
            JOIN gyms s ON s.id=g.gym_id
            JOIN door_access_devices d ON d.gym_id=s.id AND d.serial=g.remote_device
            JOIN door_access_members m ON m.org_id=s.org_id AND m.user_id=g.user_id
            JOIN door_access_requests r ON r.id=m.face_id
            WHERE s.name='厦门' AND d.name='厦门运动馆' AND d.enabled AND d.managed
              AND g.reservation_id IS NULL AND g.allowed AND g.state='failed'
              AND g.batch_no IS NULL AND g.remote_group IS NULL AND g.attempted_at IS NULL
              AND (position('appNo' IN g.failure)>0 OR g.failure='海康接口错误 400014')
              AND r.state='approved' AND r.photo IS NOT NULL AND r.photo_until>now()
              AND r.created_at>now()-interval '3 hours'
              AND m.remote_face_id=m.face_id AND m.remote_face_key IS NOT NULL AND m.card_id IS NULL
        ), requeued AS (
            UPDATE door_access_grants SET next_attempt=now()
            WHERE id IN (SELECT id FROM eligible) AND (SELECT count(*) FROM eligible)=1
                AND allowed AND state='failed' AND next_attempt>now()
                AND (position('appNo' IN failure)>0 OR failure='海康接口错误 400014')
            RETURNING id
        )
        SELECT json_build_object(
            'eligible_existing_face_deliveries', (SELECT count(*) FROM eligible),
            'retry_brought_forward', EXISTS(SELECT 1 FROM requeued)
        )
    """
    result = output(
        "docker", "exec", postgres, "sh", "-c",
        'exec psql -XAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$1"',
        "door-photo", sql,
    )
    print(json.dumps(json.loads(result)))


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
    elif operation == "vendor_contract":
        check_vendor_contract(sys.argv[3])
    elif operation == "retry_existing_face":
        retry_existing_face(sys.argv[3])
    elif operation in {"prepare", "verify"}:
        check(operation, json.loads(Path(sys.argv[2]).read_text(encoding="utf-8")))
    else:
        raise RuntimeError("Unsupported photo configuration operation.")
except RuntimeError as error:
    raise SystemExit(str(error)) from None
except Exception as error:
    raise SystemExit(f"Photo configuration check failed ({type(error).__name__}).") from None
