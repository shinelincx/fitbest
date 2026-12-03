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
RESERVATION_PILOT_RELEASES = {
    "6a5607b4cf946c2c6623d6b3cf7566c8af897fd1",
    "dfc0e39e92422dc05a0e5498b5c4df58e94049ee",
    "2b980d6a832102f0599ba0da38e5b009d362031d",
    "c2152053c7977f0a2744858cad575be85485361d",
    "75a2208f7356d6b22d120972fa099ddae2291852",
}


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
            'grant_state', g.state, 'attempts', g.attempts, 'device_scoped', g.device_id IS NOT NULL,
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
        ORDER BY (substring(g.failure from '[0-9]{6}')='120002') DESC NULLS LAST,
            r.created_at DESC, g.next_attempt DESC LIMIT 6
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
        "revision": revision, "deliveries": [json.loads(line) for line in evidence.splitlines()],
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


def vendor_client(app):
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import padding
    import urllib.parse
    import urllib.request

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
        raise RuntimeError("The exchange endpoint did not grant an application token.")
    headers = {
        "Content-Type": "application/json",
        "App-Access-Token": token_reply["data"]["appAccessToken"],
        "User-Access-Token": app["developerToken"],
    }
    app_key = serialization.load_der_private_key(base64.b64decode(app["appSecret"]), password=None)
    numbers = app_key.private_numbers()
    width = (app_key.key_size + 7) // 8

    def encrypt(value):
        message = urllib.parse.quote_plus(value).encode()
        encoded = b""
        for start in range(0, len(message), width - 11):
            part = message[start:start + width - 11]
            padded = b"\x00\x01" + b"\xff" * (width - len(part) - 3) + b"\x00" + part
            encoded += pow(int.from_bytes(padded, "big"), numbers.d, numbers.public_numbers.n).to_bytes(width, "big")
        return base64.b64encode(encoded).decode()

    def request(path, params, method="GET", timeout=8):
        url, body = base + path, None
        if method == "GET":
            query = urllib.parse.urlencode(sorted(params.items()))
            if app["encrypted"] and query:
                query = urllib.parse.urlencode({"querySecret": encrypt(query)})
            if query:
                url += "?" + query
        else:
            payload = json.dumps(params, separators=(",", ":"), ensure_ascii=False)
            body = (json.dumps({"bodySecret": encrypt(payload)}) if app["encrypted"] else payload).encode()
        with urllib.request.urlopen(urllib.request.Request(url, data=body, headers=headers, method=method), timeout=timeout) as response:
            result = json.load(response)
        rows = result.get("data")
        if result.get("code") == 0 and isinstance(rows, str) and rows and app["encrypted"]:
            encoded = base64.b64decode(rows)
            decoded = b"".join(app_key.decrypt(encoded[i:i+width], padding.PKCS1v15()) for i in range(0, len(encoded), width))
            result["data"] = json.loads(urllib.parse.unquote_plus(decoded.decode()))
        return result
    return request


def check_vendor_contract(project):
    server = container(project, "fitbest-server")
    postgres = container(project, "postgres")
    request = vendor_client(application_credentials(server, postgres))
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
        result = request("/issue/v1/authorityConfig/page", params)
        rows = result.get("data")
        matching_team = isinstance(rows, list) and bool(rows) and all(row.get("teamNo") == teams[0] for row in rows)
        print(json.dumps({
            "probe": name, "code": result.get("code"), "returned_count": result.get("count"),
            "returned_rows_belong_to_pilot_team": matching_team,
        }))


def device_diagnosis(project):
    server = container(project, "fitbest-server")
    postgres = container(project, "postgres")
    request = vendor_client(application_credentials(server, postgres))
    sql = """
        SELECT json_build_object('serial', d.serial, 'team', d.auth_team_no, 'door_nos',
            (SELECT array_agg(p.door_no ORDER BY p.door_no) FROM door_access_points p WHERE p.device_id=d.id AND p.enabled))
        FROM door_access_devices d JOIN gyms g ON g.id=d.gym_id
        JOIN door_access_teams t ON t.org_id=d.org_id AND t.auth_team_no=d.auth_team_no AND t.enabled
        WHERE g.name='厦门' AND d.name='厦门运动馆' AND d.enabled AND d.managed
    """
    selected = output(
        "docker", "exec", postgres, "sh", "-c",
        'exec psql -XAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$1"',
        "door-photo", sql,
    ).decode().splitlines()
    if len(selected) != 1:
        raise RuntimeError("Expected exactly one configured pilot device.")
    site = json.loads(selected[0])
    serial = site["serial"]
    device = request("/device/v1/info", {"deviceSerial": serial})
    found = device.get("data")
    print(json.dumps({
        "device_info_code": device.get("code"), "configured_serial_length": len(serial),
        "device_info_matches_serial": isinstance(found, dict) and found.get("deviceSerial") == serial,
        "configured_door_count": len(site["door_nos"] or []),
    }))
    for name, params in (("by_device", {"deviceSerial": serial}), ("team_door_list", {})):
        result = request("/device/acs/v1/doorList", params)
        data = result.get("data")
        rows = data if isinstance(data, list) else []
        matching = [row for row in rows if row.get("deviceSerial") == serial]
        print(json.dumps({
            "door_lookup": name, "code": result.get("code"), "matched_device_doors": len(matching),
            "configured_doors_match": bool(matching) and sorted(row.get("doorNo") for row in matching) == site["door_nos"],
            "door_has_distinct_resource_id": bool(matching) and all(row.get("id") and str(row["id"]) != serial for row in matching),
        }))
    plans = request("/time/v1/plan/list", {"page": 1, "size": 20})
    plan_rows = plans.get("data")
    print(json.dumps({
        "time_plan_code": plans.get("code"), "time_plan_count": len(plan_rows) if isinstance(plan_rows, list) else None,
        "has_default_time_plan": isinstance(plan_rows, list) and any(row.get("isDefault") in [1, True, "1"] for row in plan_rows),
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


def vendor_receipt(project, pilot_account):
    from collections import Counter
    import re
    import time
    import urllib.error
    import urllib.parse
    import urllib.request
    from pathlib import Path

    server = container(project, "fitbest-server")
    revision = output(
        "docker", "inspect", "--format", '{{index .Config.Labels "org.opencontainers.image.revision"}}', server
    ).decode().strip()
    print(json.dumps({"active_server_revision": revision if re.fullmatch(r"[a-f0-9]{40}", revision) else None}))
    postgres = container(project, "postgres")
    sql = """
        SELECT json_build_object('person', m.remote_person, 'serial', d.serial, 'batch', COALESCE(g.batch_no,
            (SELECT a.reference FROM door_access_activity a WHERE a.target=g.id::text AND a.user_id=g.user_id
             AND a.category='delivery' AND a.outcome='syncing' ORDER BY a.created_at DESC LIMIT 1)),
            'state', g.state, 'face_active', COALESCE(g.face_state='active' AND g.effective_face_id=m.face_id,false),
            'retry_in_seconds', CASE WHEN g.state IN ('queued','syncing','partial','failed','revoking')
                THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (g.next_attempt-now()))))::int END,
            'no_pending_delivery', g.failure='海康无待下发任务，尚无对应设备确认',
            'job_number', replace(u.id::text,'-',''),
            'reservation_enabled', COALESCE((SELECT r.enabled FROM store_reservation_rules r WHERE r.gym_id=s.id),false),
            'reservation_device_accepted', EXISTS(SELECT 1 FROM store_reservation_device_checks c WHERE c.device_id=d.id),
            'photo_request', m.face_id, 'remote_face_key', m.remote_face_key,
            'other_effective_face', EXISTS(
                SELECT 1 FROM door_access_grants active JOIN gyms active_gym ON active_gym.id=active.gym_id
                WHERE active.user_id=g.user_id AND active_gym.org_id=s.org_id AND active.id<>g.id
                   AND active.effective_allowed AND active.effective_face_id=m.face_id),
            'failure_code', substring(g.failure from '[0-9]{6}'),
            'door_no',(SELECT CASE WHEN count(*)=1 THEN min(p.door_no) END
                FROM door_access_points p WHERE p.device_id=d.id AND p.enabled))
        FROM door_access_grants g JOIN users u ON u.id=g.user_id JOIN gyms s ON s.id=g.gym_id
        JOIN door_access_devices d ON d.gym_id=s.id AND d.serial=g.remote_device
        JOIN door_access_members m ON m.org_id=s.org_id AND m.user_id=g.user_id
        WHERE lower(trim(u.nickname))=lower(:'pilot_account') AND s.name='厦门' AND d.name='厦门运动馆'
          AND g.reservation_id IS NULL AND g.allowed;
    """
    result = output(
        "docker", "exec", "-i", postgres, "sh", "-c",
        'exec psql -qXAt -v ON_ERROR_STOP=1 -v "pilot_account=$1" -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
        "door-pilot", pilot_account, input=sql.encode(),
    ).decode().splitlines()
    if len(result) != 1:
        print(json.dumps({"matched_pilot_deliveries": len(result)}))
        return
    delivery = json.loads(result[0])
    print(json.dumps({key: delivery[key] for key in
                      ("state", "face_active", "failure_code", "retry_in_seconds", "no_pending_delivery",
                       "reservation_enabled", "reservation_device_accepted")}))
    request = vendor_client(application_credentials(server, postgres))
    device_serial = {"deviceSerial": delivery["serial"]}
    for path, payload, method, probe in (
        ("/device/v1/info", device_serial, "GET", "identity"),
        ("/device/direct/v1/acsStorage/count", device_serial, "GET", "capacity"),
        ("/device/direct/v1/userInfo/search", {**device_serial, "keyword": delivery["person"], "size": 2}, "POST", "person"),
        ("/device/direct/v1/userInfo/search", {**device_serial, "keyword": delivery["job_number"][:30], "size": 2}, "POST", "job_number"),
    ):
        try:
            reply = request(path, payload, method, timeout=22)
        except (TimeoutError, urllib.error.URLError):
            print(json.dumps({"device_probe": probe, "response_unavailable": True}))
            continue
        payload = reply.get("data")
        result = {"device_probe": probe, "vendor_code": reply.get("code")}
        if probe == "identity" and isinstance(payload, dict):
            version = str(payload.get("deviceVersion", ""))
            result["firmware"] = version if re.fullmatch(r"V[\d.]+(?: build \d+)?", version) else None
            result["online"] = payload.get("status") == 1
        elif probe == "capacity" and isinstance(payload, dict):
            for name in ("UserInfo", "FaceAccess"):
                values = payload.get(name)
                if isinstance(values, dict):
                    result[name] = {key: values.get(key) for key in ("count", "maxNum")
                                    if type(values.get(key)) is int}
        elif probe in ("person", "job_number") and isinstance(payload, list):
            matched = [item for item in payload if item.get("employeeNo") == delivery[probe]]
            result["matched_pilot_persons"] = len(matched)
            if len(matched) == 1 and type(matched[0].get("numOfFace")) is int:
                result["faces_on_terminal"] = matched[0]["numOfFace"]
        print(json.dumps(result))
    expected_door = delivery["serial"] + "-" + str(delivery["door_no"])
    credential = request("/team/v1/person/listIdentifications", {"personNo": delivery["person"]})
    face_rows = [row for row in (credential.get("data") or [])
                 if str(row.get("type")) == "3" and str(row.get("id")) == delivery["remote_face_key"]]
    summary = request("/issue/v1/personDevice/page", {"personNos": [delivery["person"]],
                      "deviceSerials": [delivery["serial"], expected_door], "page": 1, "size": 20}, "POST")
    rows = summary.get("data")
    current = []
    for item in rows if isinstance(rows, list) else []:
        if item.get("personNo") != delivery["person"] or item.get("deviceSerial") not in (delivery["serial"], expected_door):
            continue
        face = item.get("faceVO") or {}
        detail = face.get("dataTypeDetail")
        photo_link = face_rows[0].get("content") if len(face_rows) == 1 else None
        current.append({**{key: (item.get(key) or {}).get("infoStatus") for key in ("userVO", "faceVO", "cardVO")},
                        "has_face_detail": bool(detail), "has_expected_door": any(door.get("resourceSerial") == expected_door
                            for door in item.get("doorVOList") or []),
                        "face_detail_exact_link": bool(photo_link) and detail == photo_link,
                        "face_detail_contains_link": bool(photo_link) and photo_link in str(detail),
                        "face_detail_has_approved_path": "/api/v1/door-access/photo/" + str(delivery["photo_request"]) in str(detail)})
    print(json.dumps({"current_permission_status_code": summary.get("code"), "matching_permissions": current}))
    for scoped_person, qualified in ((True, True), (True, False), (False, True), (False, False)):
        device_filter = {"deviceSerial": expected_door} if qualified else {"deviceSerials": [delivery["serial"]]}
        filters = {**device_filter, "startDate": "2026-12-02 15:40:00", "endDate": "2026-12-02 15:55:00",
                   "authResults": [1], "accessTypes": [2, 4], "page": 1, "size": 20}
        if scoped_person:
            filters["personNos"] = [delivery["person"]]
        try:
            events = request("/issue/v1/event/person/page", filters, "POST")
        except (TimeoutError, urllib.error.URLError):
            print(json.dumps({"person_filtered_access_query": scoped_person, "response_unavailable": True}))
            continue
        rows = events.get("data")
        candidates = [event for event in rows if event.get("deviceSerial") in (delivery["serial"], expected_door)
                      and event.get("authResult") == 1 and event.get("accessType") == 2] if isinstance(rows, list) else []
        proof = [{
            "person_matches": event.get("personNo") == delivery["person"],
            "person_number_present": bool(event.get("personNo")),
            "has_event_id": bool(event.get("originId")),
            "event_time": str(event.get("gmtCreate", ""))[:19] if re.match(r"^2026-12-02[ T]\d{2}:\d{2}:\d{2}$",
                                                                     str(event.get("gmtCreate", ""))[:19]) else None,
        } for event in candidates]
        print(json.dumps({"person_filtered_access_query": scoped_person, "door_qualified_query": qualified,
                          "vendor_code": events.get("code"), "returned_count": len(rows) if isinstance(rows, list) else None,
                          "face_success_events": proof}))
    if len(face_rows) == 1:
        url = urllib.parse.urlsplit(face_rows[0].get("content", ""))
        expected_path = "/api/v1/door-access/photo/" + str(delivery["photo_request"])
        ticket = urllib.parse.parse_qs(url.query).get("ticket", [])
        valid_shape = (url.scheme == "https" and url.netloc == "cloud.thinkfiter.com" and url.path == expected_path
                       and len(ticket) == 1 and bool(re.fullmatch(r"[0-9]{10}\.[A-Za-z0-9_-]{43}", ticket[0])))
        photo_http = None
        if valid_shape:
            recent = Counter()
            log_files = 0
            photo_downloads = []
            ticket_request = (expected_path + "?" + url.query).encode()
            for path in Path("/var/log/nginx").glob("*access*.log"):
                try:
                    with path.open("rb") as log:
                        log_files += 1
                        log.seek(max(0, path.stat().st_size - 8 * 1024 * 1024))
                        for line in log:
                            if ticket_request not in line:
                                continue
                            found = re.search(rb'"(GET|HEAD) [^"]* HTTP/[0-9.]+" ([0-9]{3}) ', line)
                            if found:
                                recent[(found[1] + b" " + found[2]).decode()] += 1
                                if found[1] == b"GET":
                                    metadata = re.search(rb'\[([0-9]{2}/[A-Za-z]{3}/[0-9]{4}:[\d:]+ [+-]\d{4})\] "GET [^"]+" \d{3} (\d+)', line)
                                    if metadata:
                                        photo_downloads.append({"time": metadata[1].decode(), "bytes": int(metadata[2])})
                except OSError:
                    continue
            print(json.dumps({"readable_nginx_access_logs": log_files, "exact_ticket_request_counts": recent,
                              "matching_downloads": photo_downloads[-10:]}))
            try:
                with urllib.request.urlopen(urllib.request.Request(url.geturl()), timeout=8) as response:
                    photo_http = response.status
                    image = response.read(1_000_001)
                    print(json.dumps({"photo_jpeg_header": image.startswith(b"\xff\xd8\xff"),
                                      "photo_jpeg_footer": image.endswith(b"\xff\xd9"),
                                      "photo_byte_length": len(image),
                                      "photo_content_type_is_jpeg": response.headers.get_content_type() == "image/jpeg"}))
            except urllib.error.HTTPError as error:
                photo_http = error.code
            if photo_http == 200 and not delivery["face_active"] and not delivery["other_effective_face"]:
                result = request("/team/v1/person/faceDetect", {"image": url.geturl()}, "POST")
                score = (result["data"] or {}).get("totalQuality") if isinstance(result.get("data"), dict) else None
                print(json.dumps({"vendor_face_check_code": result.get("code"),
                                  "face_meets_vendor_reference_score": score >= 0.6 if isinstance(score, (int, float)) else None}))
        print(json.dumps({
            "remote_face_photo_ref_matches": valid_shape,
            "remote_face_ticket_expired": valid_shape and int(ticket[0][:10]) <= time.time(),
            "photo_get_http": photo_http,
            "other_effective_face": delivery["other_effective_face"],
        }))
    if not delivery["batch"]:
        return
    reply = request("/issue/v1/issuedJob/batchDetailPage", {"batchNo": delivery["batch"], "page": 1, "size": 50}, "POST")
    rows = reply.get("data")
    door_serial = delivery["serial"] + "-" + str(delivery["door_no"])
    found = []
    for row in rows if isinstance(rows, list) else []:
        if row.get("personNo") != delivery["person"]:
            continue
        serial = row.get("deviceSerial")
        if serial not in {door_serial, delivery["serial"]}:
            continue
        reasons = {}
        for key in ("failReason", "failedReason", "failureReason", "errorMsg", "errorMessage",
                    "sendFailedReason", "remark", "reason", "resultMsg", "errorCode", "sendErrorCode"):
            if row.get(key):
                text = str(row[key])
                for value in (delivery["person"], delivery["serial"], pilot_account):
                    if value:
                        text = re.sub(re.escape(value), "", text, flags=re.IGNORECASE)
                reasons[key] = text if re.fullmatch(r"-?[0-9]{1,12}", text) else re.sub(r"[^\u4e00-\u9fff ，。！？（）]", "", text)[:100]
        found.append({
            "door_qualified": serial == door_serial, "data_type": row.get("dataType"),
            "operation": row.get("operateType"), "send_status": row.get("sendStatus"),
            "reason_fields": [key for key in row if re.search("reason|error|msg", key, re.IGNORECASE)],
            "reasons": reasons,
        })
    print(json.dumps({"vendor_receipt_code": reply.get("code"), "matched_rows": found}))


def inspect_failed_group(project, pilot_account):
    import re
    from uuid import UUID

    server = container(project, "fitbest-server")
    postgres = container(project, "postgres")
    app = application_credentials(server, postgres)
    if app.get("appNo") != "__UNI__E32B021":
        raise RuntimeError("The verified application number has not been saved.")
    request = vendor_client(app)
    command = [
        "docker", "exec", "-i", postgres, "sh", "-c",
        'exec psql -qXAt -v ON_ERROR_STOP=1 -v "pilot_account=$1" -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
        "door-pilot", pilot_account,
    ]
    with subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                          universal_newlines=True, encoding="utf-8") as session:
        session.stdin.write("BEGIN;\nSELECT pg_try_advisory_xact_lock(1161943120);\n")
        session.stdin.flush()
        try:
            if session.stdout.readline().strip() != "t":
                print('{"approved_group_probe":"worker_busy"}')
                return
            session.stdin.write("""
                SELECT json_build_object('grant', g.id, 'serial', d.serial, 'person', m.remote_person,
                    'door_numbers', (SELECT array_agg(p.door_no) FROM door_access_points p WHERE p.device_id=d.id AND p.enabled))
                FROM door_access_grants g
                JOIN users u ON u.id=g.user_id
                JOIN gyms s ON s.id=g.gym_id
                JOIN door_access_devices d ON d.gym_id=s.id AND d.serial=g.remote_device
                JOIN door_access_members m ON m.org_id=s.org_id AND m.user_id=g.user_id
                JOIN door_access_requests r ON r.id=m.face_id
                WHERE s.name='厦门' AND d.name='厦门运动馆' AND d.enabled AND d.managed
                  AND g.reservation_id IS NULL AND g.allowed AND g.state='failed'
                  AND g.failure='海康接口错误 120002'
                  AND lower(trim(u.nickname))=lower(:'pilot_account')
                  AND g.batch_no IS NULL AND g.remote_group IS NULL AND g.attempted_at IS NULL
                  AND (g.expires_at IS NULL OR g.expires_at>now())
                  AND r.state='approved' AND r.photo_until>now() AND r.created_at>now()-interval '3 hours'
                  AND m.remote_face_id=m.face_id AND m.remote_face_key IS NOT NULL AND m.card_id IS NULL
                FOR SHARE OF g,d,m,r;
                SELECT 'end-of-pilot-rows';
            """)
            session.stdin.flush()
            matched = []
            for line in session.stdout:
                if line.strip() == "end-of-pilot-rows":
                    break
                matched.append(json.loads(line))
            if len(matched) != 1:
                print(json.dumps({"approved_group_probe": "requires_one_matching_failure", "matching": len(matched)}))
                return
            row = matched[0]
            grant = row["grant"]
            name = "FB" + grant.replace("-", "")[:16]
            description = "Fitbest " + grant
            groups = request("/issue/v1/authorityConfig/page", {"page": 1, "size": 50, "appNo": app["appNo"]})
            if groups.get("code") != 0 or not isinstance(groups.get("data"), list) or groups.get("count", 51) > 50:
                print(json.dumps({"approved_group_probe": "existing_group_check_failed", "code": groups.get("code")}))
                return

            def readback(group):
                reply = request("/issue/v1/authorityConfig/detail", {"id": group})
                detail = reply.get("data")
                devices = detail.get("deviceResponseVOList", []) if isinstance(detail, dict) else []
                people = detail.get("personResponseVOList", []) if isinstance(detail, dict) else []
                door_nums = row["door_numbers"] or []
                expected = {row["serial"], *[row["serial"] + "-" + str(n) for n in door_nums]}
                serial_matches = len(devices) == 1 and devices[0].get("deviceSerial") in expected
                person_matches = len(people) == 1 and row["person"] in (people[0].get("personNo"), people[0].get("subjectNo"))
                print(json.dumps({
                    "vendor_detail_code": reply.get("code"),
                    "detail_fields": list(detail) if isinstance(detail, dict) else [],
                    "device_count": len(devices), "device_fields": list(devices[0]) if len(devices) == 1 else [],
                    "person_count": len(people), "person_fields": list(people[0]) if len(people) == 1 else [],
                    "serial_matches": serial_matches, "person_matches": person_matches,
                    "readback_has_door_number": len(devices) == 1 and devices[0].get("deviceSerial") in expected - {row["serial"]},
                }), flush=True)
                return serial_matches and person_matches

            def requeue():
                grant_id = str(UUID(grant))
                session.stdin.write(
                    "UPDATE door_access_grants SET next_attempt=now() "
                    "WHERE id='" + grant_id + "' AND allowed AND state='failed' "
                    "AND failure='海康接口错误 120002' AND next_attempt>now() RETURNING 'brought-forward';\n"
                    "COMMIT;\nSELECT 'queue-checked';\n"
                )
                session.stdin.flush()
                result = []
                for line in session.stdout:
                    if line.strip() == "queue-checked":
                        break
                    result.append(line.strip())
                print(json.dumps({"normal_worker_retry_brought_forward": "brought-forward" in result}), flush=True)

            for group in groups["data"]:
                if group.get("configDesc") == description:
                    print('{"approved_group_probe":"existing_group_found"}', flush=True)
                    if readback(str(group["id"])):
                        requeue()
                    return
            doors = request("/device/acs/v1/doorList", {"deviceSerial": row["serial"]})
            door_rows = doors.get("data")
            if doors.get("code") != 0 or not isinstance(door_rows, list) or len(door_rows) != 1:
                raise RuntimeError("The pilot device does not resolve to exactly one door.")
            door = door_rows[0]
            if door.get("deviceSerial") != row["serial"] or row["door_numbers"] != [door.get("doorNo")]:
                raise RuntimeError("The configured door did not match the vendor door.")
            candidates = [
                ("device_serial", row["serial"]),
                ("device_serial_with_door_number", row["serial"] + "-" + str(door["doorNo"])),
                ("door_resource_id", str(door["id"])),
            ]
            for shape, target in candidates:
                result = request("/issue/v1/authorityConfig/add", {
                    "configName": name, "configDesc": description, "selectSubjectType": 1,
                    "persons": [{"type": 1, "id": row["person"]}],
                    "devices": [{"type": 1, "id": target}],
                }, "POST")
                code = result.get("code")
                msg = str(result.get("msg", ""))
                for value in (row["serial"], row["person"], pilot_account, name, target, description):
                    if value:
                        msg = re.sub(re.escape(str(value)), "", msg, flags=re.IGNORECASE)
                msg = re.sub(r"[^\u4e00-\u9fff ，。！？（）]", "", msg).strip()[:80]
                print(json.dumps({
                    "approved_group_target_shape": shape, "vendor_code": code, "vendor_message": msg,
                }, ensure_ascii=False), flush=True)
                if code == 0:
                    group = str(result.get("data", ""))
                    if not group.isdigit():
                        raise RuntimeError("The vendor returned an unrecognized permission group identifier.")
                    if not readback(group):
                        deleted = request("/issue/v1/authorityConfig/delete", {"id": group})
                        print(json.dumps({"unverified_new_group_reverted": deleted.get("code") == 0}))
                        raise RuntimeError("The group readback did not match the one approved person and device.")
                    print(json.dumps({"group_readback_verified": True, "verified_target_shape": shape}))
                    requeue()
                    return
                if code != 120002:
                    return
        finally:
            if session.poll() is None:
                session.stdin.write("ROLLBACK;\n\\q\n")
                session.stdin.flush()


def refresh_pilot_photo(project, pilot_account):
    import re
    import time
    import urllib.parse
    from uuid import UUID

    server = container(project, "fitbest-server")
    postgres = container(project, "postgres")
    app = application_credentials(server, postgres)
    if app.get("appNo") != "__UNI__E32B021":
        raise RuntimeError("The verified application number has not been saved.")
    request = vendor_client(app)
    command = [
        "docker", "exec", "-i", postgres, "sh", "-c",
        'exec psql -qXAt -v ON_ERROR_STOP=1 -v "pilot_account=$1" -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
        "door-pilot", pilot_account,
    ]
    with subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                          universal_newlines=True, encoding="utf-8") as session:
        session.stdin.write("BEGIN;\nSELECT pg_try_advisory_xact_lock(1161943120);\n")
        session.stdin.flush()
        try:
            if session.stdout.readline().strip() != "t":
                print('{"pilot_photo_retry":"worker_busy"}')
                return
            session.stdin.write("""
                SELECT json_build_object('grant',g.id,'user',g.user_id,'org',s.org_id,'request',r.id,
                    'person',m.remote_person,'face_key',m.remote_face_key)
                FROM door_access_grants g JOIN users u ON u.id=g.user_id JOIN gyms s ON s.id=g.gym_id
                JOIN door_access_devices d ON d.gym_id=s.id AND d.serial=g.remote_device
                JOIN door_access_members m ON m.org_id=s.org_id AND m.user_id=g.user_id
                JOIN door_access_requests r ON r.id=m.face_id
                WHERE lower(trim(u.nickname))=lower(:'pilot_account') AND s.name='厦门' AND d.name='厦门运动馆'
                  AND d.enabled AND d.managed AND g.allowed AND g.reservation_id IS NULL AND g.state='failed'
                  AND g.batch_no IS NULL AND g.remote_group IS NOT NULL AND g.effective_face_id IS NULL
                  AND (g.failure='部分凭证未获设备确认' OR g.failure='海康无待下发任务，尚无对应设备确认')
                  AND (g.expires_at IS NULL OR g.expires_at>now())
                  AND m.remote_face_id=r.id AND m.remote_face_key IS NOT NULL AND m.card_id IS NULL
                  AND r.state='approved' AND r.consent_at IS NOT NULL AND r.photo IS NOT NULL AND r.photo_until>now()
                  AND NOT EXISTS(
                      SELECT 1 FROM door_access_grants e JOIN gyms eg ON eg.id=e.gym_id
                      WHERE e.id<>g.id AND e.user_id=g.user_id AND eg.org_id=s.org_id AND (e.allowed OR e.effective_allowed))
                FOR UPDATE OF g,m;
                SELECT 'end-of-photo-rows';
            """)
            session.stdin.flush()
            rows = []
            for line in session.stdout:
                if line.strip() == "end-of-photo-rows":
                    break
                rows.append(json.loads(line))
            if len(rows) != 1:
                print(json.dumps({"eligible_failed_pilot_photo": len(rows)}))
                return
            row = rows[0]
            creds = request("/team/v1/person/listIdentifications", {"personNo": row["person"]})
            if creds.get("code") != 0 or not isinstance(creds.get("data"), list):
                raise RuntimeError("Could not verify the owned vendor face entry.")
            faces = [face for face in creds["data"] if str(face.get("type")) == "3"]
            if faces:
                if len(faces) != 1 or str(faces[0].get("id")) != row["face_key"] or not row["face_key"].isdigit():
                    raise RuntimeError("The vendor face no longer matches the stored credential.")
                link = urllib.parse.urlsplit(faces[0].get("content", ""))
                ticket = urllib.parse.parse_qs(link.query).get("ticket", [])
                if (link.scheme != "https" or link.netloc != "cloud.thinkfiter.com"
                    or link.path != "/api/v1/door-access/photo/" + row["request"] or len(ticket) != 1
                    or not re.fullmatch(r"[0-9]{10}\.[A-Za-z0-9_-]{43}", ticket[0])
                    or int(ticket[0][:10]) > time.time()):
                    raise RuntimeError("Only the owned expired photo link is eligible.")
                deleted = request("/team/v1/person/deleteIdentification", {"id": int(row["face_key"])}, "POST")
                if deleted.get("code") != 0 or deleted.get("data") is not True:
                    print(json.dumps({"expired_vendor_link_removed": False, "vendor_code": deleted.get("code")}))
                    return
            user, org, grant = (str(UUID(row[key])) for key in ("user", "org", "grant"))
            session.stdin.write(
                "UPDATE door_access_members SET remote_face_key=NULL WHERE user_id='" + user + "' AND org_id='" + org + "';\n"
                "UPDATE door_access_grants SET state='queued',next_attempt=now(),failure=NULL WHERE id='" + grant + "';\n"
                "COMMIT;\nSELECT 'pilot-photo-requeued';\n"
            )
            session.stdin.flush()
            print(json.dumps({"expired_vendor_link_removed": bool(faces),
                              "existing_approval_requeued": session.stdout.readline().strip() == "pilot-photo-requeued"}))
        finally:
            if session.poll() is None:
                session.stdin.write("ROLLBACK;\n\\q\n")
                session.stdin.flush()


def recheck_released_pilot(project, pilot_account):
    server = container(project, "fitbest-server")
    revision = output(
        "docker", "inspect", "--format", '{{index .Config.Labels "org.opencontainers.image.revision"}}', server
    ).decode().strip()
    if revision not in RESERVATION_PILOT_RELEASES:
        raise RuntimeError("The revised face confirmation code is not active.")
    postgres = container(project, "postgres")
    sql = """
        WITH worker AS MATERIALIZED (SELECT pg_try_advisory_xact_lock(1161943120) AS available),
        candidate AS MATERIALIZED (
            SELECT g.id FROM door_access_grants g JOIN users u ON u.id=g.user_id
            JOIN gyms s ON s.id=g.gym_id JOIN door_access_devices d ON d.gym_id=s.id AND d.serial=g.remote_device
            JOIN door_access_members m ON m.user_id=u.id AND m.org_id=s.org_id
            JOIN door_access_requests r ON r.id=m.face_id
            WHERE lower(trim(u.nickname))=lower(:'pilot_account') AND s.name='厦门' AND d.name='厦门运动馆'
              AND d.enabled AND d.managed AND g.allowed AND g.state='failed' AND g.reservation_id IS NULL
              AND g.failure='海康无待下发任务，尚无对应设备确认' AND g.remote_group IS NOT NULL AND g.batch_no IS NULL
              AND (g.expires_at IS NULL OR g.expires_at>now()) AND g.effective_face_id IS NULL
              AND m.remote_face_id=r.id AND m.remote_face_key IS NOT NULL AND m.card_id IS NULL
              AND r.state='approved' AND r.consent_at IS NOT NULL
              AND NOT EXISTS(SELECT 1 FROM store_reservation_rules rr WHERE rr.gym_id=s.id AND rr.enabled)
        ),
        queued AS (
            UPDATE door_access_grants SET next_attempt=now()
            WHERE (SELECT available FROM worker) AND (SELECT count(*) FROM candidate)=1
              AND id=(SELECT id FROM candidate LIMIT 1) AND state='failed' AND next_attempt>now()
            RETURNING id
        )
        SELECT json_build_object('worker_available', (SELECT available FROM worker),
            'pending_pilot_rechecks', (SELECT count(*) FROM candidate),
            'pilot_status_check_scheduled', EXISTS(SELECT 1 FROM queued));
    """
    result = output("docker", "exec", "-i", postgres, "sh", "-c",
        'exec psql -qXAt -v ON_ERROR_STOP=1 -v "pilot_account=$1" -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
        "door-pilot", pilot_account, input=sql.encode()).decode().strip()
    print(json.dumps(json.loads(result)))


def verify_issue17(project):
    server = container(project, "fitbest-server")
    inspected = json.loads(output("docker", "inspect", server))[0]
    runtime = dict(item.split("=", 1) for item in inspected["Config"]["Env"] if "=" in item)
    postgres = container(project, "postgres")
    sql = """
        SELECT json_build_object(
            'schema_version',(SELECT version FROM flyway_schema_history WHERE success AND version IS NOT NULL
                               ORDER BY installed_rank DESC LIMIT 1),
            'public_booking_enabled', EXISTS(SELECT 1 FROM store_reservation_rules r JOIN gyms g ON g.id=r.gym_id
                                              WHERE g.name='厦门' AND r.enabled),
            'profiles_table_exists',to_regclass('door_member_profiles') IS NOT NULL,
            'oss_reference_present', EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema='public' AND table_name='door_access_requests' AND column_name='oss_key'),
            'test_store_devices', (SELECT json_agg(d.name ORDER BY d.name)
                                   FROM door_access_devices d JOIN gyms g ON g.id=d.gym_id
                                   WHERE g.name='厦门' AND d.enabled AND d.managed)
        );
    """
    evidence = json.loads(output("docker", "exec", postgres, "sh", "-c",
        'exec psql -XAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$1"',
        "door-issue-17", sql).decode())
    keys = ("BUCKET", "REGION", "ENDPOINT", "ACCESS_KEY_ID", "ACCESS_KEY_SECRET")
    evidence["oss_config_complete"] = all(runtime.get("FITBEST_DOOR_OSS_"+key, runtime.get("FITBEST_OSS_"+key)) for key in keys)
    evidence["runtime_revision"] = inspected["Config"]["Labels"].get("org.opencontainers.image.revision")
    evidence["healthy"] = inspected["State"]["Health"]["Status"] == "healthy"
    print(json.dumps(evidence, ensure_ascii=False))


def issue17_member_requests(project, pilot_account):
    import re
    from datetime import datetime, timedelta, timezone
    from pathlib import Path

    postgres = container(project, "postgres")
    sql = """
        SELECT json_build_object('gym',s.id,'linked',EXISTS(
            SELECT 1 FROM door_member_profiles p WHERE p.org_id=s.org_id AND p.user_id=u.id AND p.gym_id=s.id),
            'recent_member_audit',EXISTS(SELECT 1 FROM audit_logs a WHERE a.gym_id=s.id AND a.admin_id IS NOT NULL
                AND a.action='door.member.save'
                AND EXISTS(SELECT 1 FROM door_member_profiles p WHERE p.org_id=s.org_id AND p.user_id=u.id
                    AND p.gym_id=s.id AND p.id::text=a.target_id)
                AND a.created_at>=(now() AT TIME ZONE 'UTC')-interval '25 minutes'))
        FROM users u JOIN door_access_members m ON m.user_id=u.id JOIN gyms s ON s.org_id=m.org_id
        JOIN door_access_devices d ON d.gym_id=s.id AND d.enabled AND d.managed AND d.name='厦门运动馆'
        WHERE lower(trim(u.nickname))=lower(:'pilot_account') AND u.status='active' AND s.name='厦门'
          AND EXISTS(SELECT 1 FROM store_reservations b JOIN audit_logs a ON a.target_id=b.id::text
              AND a.gym_id=b.gym_id AND a.action='reservation.issue17.pilot' WHERE b.user_id=u.id AND b.device_id=d.id
              AND b.entered_at IS NOT NULL AND b.created_at>now()-interval '90 minutes');
    """
    rows = output("docker", "exec", "-i", postgres, "sh", "-c",
        'exec psql -qXAt -v ON_ERROR_STOP=1 -v "pilot_account=$1" -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
        "issue17-member-audit", pilot_account, input=sql.encode()).decode().splitlines()
    if len(rows) != 1:
        raise RuntimeError("Could not identify the scoped membership")
    row = json.loads(rows[0])
    base = ("/admin/door-access/gyms/" + row.pop("gym") + "/members").encode()
    now = datetime.now(timezone.utc)
    recent = []
    for path in Path("/var/log/nginx").glob("*access*.log"):
        try:
            with path.open("rb") as log:
                log.seek(max(0, path.stat().st_size - 8 * 1024 * 1024))
                for line in log:
                    if base not in line:
                        continue
                    match = re.search(rb'\[([^\]]+)\] "(POST|GET|PUT) (\S+) HTTP/[0-9.]+" (\d{3}) ', line)
                    if not match:
                        continue
                    try:
                        clock = datetime.strptime(match[1].decode(), "%d/%b/%Y:%H:%M:%S %z")
                    except ValueError:
                        continue
                    if clock < now-timedelta(minutes=25):
                        continue
                    path_info = match[3].split(b"?", 1)[0]
                    if path_info.endswith(base) or path_info.endswith(b"/face"):
                        recent.append({"method": match[2].decode(), "status": int(match[4]),
                            "type": "roster" if path_info.endswith(base) else "photo",
                            "time": clock.astimezone(timezone(timedelta(hours=8))).strftime("%H:%M:%S")})
        except OSError:
            continue
    print(json.dumps({**row, "recent_roster_requests": recent[-16:]}))

def issue17_member_credentials(project, pilot_account, public_key_der):
    import base64
    from pathlib import Path
    from tempfile import TemporaryDirectory

    postgres = container(project, "postgres")
    sql = """
        BEGIN READ ONLY;
        SELECT json_build_object('phone',i.identifier,'card',c.card_no)
        FROM users u JOIN user_identities i ON i.user_id=u.id AND i.type='phone' AND i.verified_at IS NOT NULL
        JOIN door_access_members m ON m.user_id=u.id
        JOIN gyms s ON s.org_id=m.org_id AND s.name='厦门' AND s.status='active'
        JOIN door_access_devices d ON d.gym_id=s.id AND d.org_id=s.org_id
            AND d.name='厦门运动馆' AND d.enabled AND d.managed
        JOIN door_access_requests f ON f.id=m.face_id AND f.user_id=u.id AND f.state='approved' AND f.oss_key LIKE 'faces/%'
        JOIN door_access_requests c ON c.id=m.card_id AND c.user_id=u.id AND c.org_id=s.org_id
            AND c.kind='card' AND c.state='approved' AND c.card_no IS NOT NULL
        WHERE lower(trim(u.nickname))=lower(:'pilot_account') AND u.status='active'
            AND EXISTS(SELECT 1 FROM store_reservations b JOIN audit_logs a ON a.target_id=b.id::text
                AND a.gym_id=b.gym_id AND a.action='reservation.issue17.pilot'
                WHERE b.user_id=u.id AND b.device_id=d.id AND b.entered_at IS NOT NULL
                    AND b.created_at>now()-interval '90 minutes')
            AND NOT EXISTS(SELECT 1 FROM door_member_profiles p WHERE p.user_id=u.id AND p.org_id=s.org_id);
        ROLLBACK;
    """
    rows = output("docker", "exec", "-i", postgres, "sh", "-c",
        'exec psql -qXAt -v ON_ERROR_STOP=1 -v "pilot_account=$1" -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
        "issue17-member", pilot_account, input=sql.encode()).decode().splitlines()
    if len(rows) != 1:
        raise RuntimeError("One approved test account with one verified phone and existing card is required")
    with TemporaryDirectory() as directory:
        key = Path(directory) / "public.der"
        key.write_bytes(base64.b64decode(public_key_der, validate=True))
        encrypted = output("openssl", "pkeyutl", "-encrypt", "-pubin", "-inkey", str(key), "-keyform", "DER",
            "-pkeyopt", "rsa_padding_mode:oaep", "-pkeyopt", "rsa_oaep_md:sha256", input=rows[0].encode())
    print("issue17_member_envelope=" + base64.b64encode(encrypted).decode())

def issue17_retry_expiry(project, pilot_account):
    server = container(project, "fitbest-server")
    revision = output("docker", "inspect", "--format",
        '{{index .Config.Labels "org.opencontainers.image.revision"}}', server).decode().strip()
    if revision != "580b060df5be40156a61a3294e1000ecdef79211":
        raise RuntimeError("The verified reservation expiry fix is not active")
    postgres = container(project, "postgres")
    sql = """
        BEGIN;
        SET LOCAL lock_timeout='4s';
        SELECT pg_advisory_xact_lock(1161943120);
        WITH target AS MATERIALIZED (
            SELECT g.id, s.id gym_id, s.org_id
            FROM store_reservations b JOIN users u ON u.id=b.user_id
            JOIN gyms s ON s.id=b.gym_id
            JOIN door_access_devices d ON d.id=b.device_id AND d.gym_id=s.id AND d.org_id=s.org_id
            JOIN door_access_grants g ON g.reservation_id=b.id AND g.device_id=d.id AND g.user_id=u.id
            WHERE lower(trim(u.nickname))=lower(:'pilot_account') AND u.status='active'
                AND s.name='厦门' AND d.name='厦门运动馆' AND d.enabled AND d.managed
                AND b.starts_at='2026-12-03 15:38:00+08'::timestamptz
                AND b.ends_at='2026-12-03 15:48:00+08'::timestamptz
                AND b.ends_at<now() AND b.state='confirmed' AND b.entered_at IS NOT NULL
                AND EXISTS(SELECT 1 FROM audit_logs a WHERE a.gym_id=s.id AND a.target_id=b.id::text
                    AND a.action='reservation.issue17.pilot')
        ), rescheduled AS (
            UPDATE door_access_grants g SET next_attempt=now() FROM target t
            WHERE (SELECT count(*) FROM target)=1 AND g.id=t.id AND NOT g.allowed
                AND g.state='revoking' AND g.remote_group IS NULL
                AND NOT EXISTS(SELECT 1 FROM audit_logs a WHERE a.gym_id=t.gym_id AND a.target_id=g.id::text
                    AND a.action='reservation.issue17.recheck')
            RETURNING g.id,t.gym_id,t.org_id
        ), audit AS (
            INSERT INTO audit_logs(id,org_id,gym_id,action,target_type,target_id,payload)
            SELECT gen_random_uuid()::text,r.org_id,r.gym_id,'reservation.issue17.recheck','door_access',r.id::text,
                '{"source":"confirmed-expiry-verification"}'::jsonb FROM rescheduled r
        )
        SELECT json_build_object('scoped_bookings',(SELECT count(*) FROM target),
            'retry_queued',EXISTS(SELECT 1 FROM rescheduled),
            'already_revoked',EXISTS(SELECT 1 FROM target t JOIN door_access_grants g ON g.id=t.id WHERE g.state='revoked'));
        COMMIT;
    """
    rows = output("docker", "exec", "-i", postgres, "sh", "-c",
        'exec psql -qXAt -v ON_ERROR_STOP=1 -v "pilot_account=$1" -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
        "issue17-expiry", pilot_account, input=sql.encode()).decode().splitlines()
    response = [json.loads(line) for line in rows if line.startswith("{")]
    if len(response) != 1 or response[0]["scoped_bookings"] != 1:
        raise RuntimeError("Could not identify the single approved expired pilot")
    print(json.dumps(response[0]))

def issue17_short_pilot(project, pilot_account):
    postgres = container(project, "postgres")
    server = container(project, "fitbest-server")
    revision = output("docker", "inspect", "--format",
        '{{index .Config.Labels "org.opencontainers.image.revision"}}', server).decode().strip()
    if revision != "3ac6e28cdb26218b85f503dc338d4f441b4d9875":
        raise RuntimeError("Expected approved Issue 17 production revision")
    sql = """
        BEGIN;
        SET LOCAL lock_timeout = '4s';
        SELECT pg_advisory_xact_lock(1161943131);
        WITH target AS MATERIALIZED (
            SELECT u.id user_id,s.id gym_id,s.org_id,s.timezone,d.id device_id,
                   date_trunc('minute',now())+interval '8 minutes' AS opens,
                   date_trunc('minute',now())+interval '18 minutes' AS ends,
                   b.opens_at AS formal_opens
            FROM store_reservations b JOIN users u ON u.id=b.user_id
            JOIN gyms s ON s.id=b.gym_id
            JOIN door_access_devices d ON d.id=b.device_id AND d.gym_id=s.id AND d.org_id=s.org_id
            JOIN store_reservation_rules r ON r.gym_id=s.id AND r.device_id=d.id AND r.enabled
            JOIN door_access_members m ON m.user_id=u.id AND m.org_id=s.org_id AND m.remote_team=d.auth_team_no
            JOIN door_access_requests face ON face.id=m.face_id AND face.id=m.remote_face_id AND face.user_id=u.id
                AND face.kind='face' AND face.state='approved' AND face.oss_key LIKE 'faces/%'
            JOIN door_access_requests card ON card.id=m.card_id AND card.id=m.remote_card_id AND card.user_id=u.id
                AND card.kind='card' AND card.state='approved' AND card.card_no IS NOT NULL
            JOIN door_access_grants g ON g.reservation_id=b.id AND g.state='active' AND g.allowed
                AND g.face_state='active' AND g.card_state='active'
            WHERE lower(trim(u.nickname))=lower(:'pilot_account') AND u.status='active'
                AND s.name='厦门' AND s.status='active' AND s.timezone='Asia/Shanghai'
                AND d.name='厦门运动馆' AND d.enabled AND d.managed
                AND b.starts_at='2026-12-03 16:00:00+08'::timestamptz
                AND b.state='confirmed' AND b.entered_at IS NULL
                AND (SELECT count(*) FROM door_access_points p WHERE p.device_id=d.id AND p.enabled)=1
            FOR UPDATE OF u,s
        ), eligible AS (
            SELECT t.* FROM target t WHERE (SELECT count(*) FROM target)=1
                AND t.ends+interval '4 minutes'<t.formal_opens
                AND NOT EXISTS(SELECT 1 FROM door_access_grants ordinary WHERE ordinary.user_id=t.user_id
                    AND ordinary.gym_id=t.gym_id AND ordinary.reservation_id IS NULL
                    AND (ordinary.allowed OR ordinary.effective_allowed OR ordinary.remote_group IS NOT NULL))
                AND NOT EXISTS(SELECT 1 FROM store_reservations other WHERE other.state<>'cancelled'
                    AND (other.device_id=t.device_id OR other.user_id=t.user_id)
                    AND other.opens_at<t.ends AND other.ends_at>t.opens)
                AND NOT EXISTS(SELECT 1 FROM audit_logs a WHERE a.gym_id=t.gym_id
                    AND a.action='reservation.issue17.pilot' AND a.created_at>=(now() AT TIME ZONE 'UTC')-interval '1 hour')
        ), booking AS (
            INSERT INTO store_reservations(id,user_id,gym_id,device_id,starts_at,ends_at,opens_at,timezone,cutoff_minutes)
            SELECT gen_random_uuid(),user_id,gym_id,device_id,opens,ends,opens,timezone,5 FROM eligible
            RETURNING id,user_id,gym_id,device_id,starts_at,ends_at
        ), grant_job AS (
            INSERT INTO door_access_grants(id,user_id,gym_id,device_id,reservation_id,allowed,expires_at,face_state,card_state)
            SELECT id,user_id,gym_id,device_id,id,true,ends_at,'queued','queued' FROM booking RETURNING id
        ), audit AS (
            INSERT INTO audit_logs(id,org_id,gym_id,action,target_type,target_id,payload)
            SELECT gen_random_uuid()::text,e.org_id,b.gym_id,'reservation.issue17.pilot','door_access',b.id::text,
                jsonb_build_object('source','approved-on-site-acceptance','singleEntrance',true)
            FROM booking b JOIN eligible e ON e.gym_id=b.gym_id
        )
        SELECT json_build_object('short_reservation_queued',EXISTS(SELECT 1 FROM grant_job),
            'opens_beijing',(SELECT to_char(starts_at AT TIME ZONE 'Asia/Shanghai','HH24:MI') FROM booking),
            'ends_beijing',(SELECT to_char(ends_at AT TIME ZONE 'Asia/Shanghai','HH24:MI') FROM booking));
        COMMIT;
    """
    rows = output("docker", "exec", "-i", postgres, "sh", "-c",
        'exec psql -qXAt -v ON_ERROR_STOP=1 -v "pilot_account=$1" -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
        "issue17-short", pilot_account, input=sql.encode()).decode().splitlines()
    response = [json.loads(line) for line in rows if line.startswith("{")]
    if len(response) != 1 or not response[0]["short_reservation_queued"]:
        raise RuntimeError("The unique short pilot did not satisfy the scope or time constraints")
    print(json.dumps(response[0]))

def issue17_pilot_events(project, pilot_account):
    import re
    from datetime import datetime, timedelta, timezone
    from pathlib import Path

    postgres = container(project, "postgres")
    server = container(project, "fitbest-server")
    sql = """
        SELECT json_build_object('person',m.remote_person,'serial',d.serial,
            'booking',b.id,'entered',b.entered_at IS NOT NULL,
            'short_plan',(SELECT g.reservation_plan_id FROM door_access_grants g WHERE g.reservation_id=b.id),
            'future_plan',(SELECT g.reservation_plan_id FROM store_reservations later
                JOIN door_access_grants g ON g.reservation_id=later.id WHERE later.user_id=b.user_id
                    AND later.device_id=b.device_id AND later.starts_at>b.ends_at AND g.allowed
                ORDER BY later.starts_at LIMIT 1),
            'door',d.serial || '-' || (SELECT min(p.door_no)::text FROM door_access_points p
                                      WHERE p.device_id=d.id AND p.enabled HAVING count(*)=1),
            'from_local',to_char((b.opens_at-interval '35 minutes') AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD HH24:MI:SS'),
            'to_local',to_char(LEAST(now(),b.ends_at+interval '5 minutes') AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD HH24:MI:SS'))
        FROM store_reservations b JOIN users u ON u.id=b.user_id JOIN gyms s ON s.id=b.gym_id
        JOIN door_access_devices d ON d.id=b.device_id AND d.gym_id=s.id AND d.org_id=s.org_id
        JOIN door_access_members m ON m.user_id=u.id AND m.org_id=s.org_id AND m.remote_team=d.auth_team_no
        WHERE lower(trim(u.nickname))=lower(:'pilot_account') AND u.status='active' AND s.name='厦门'
          AND d.name='厦门运动馆' AND d.enabled AND d.managed
          AND EXISTS(SELECT 1 FROM audit_logs a WHERE a.gym_id=b.gym_id AND a.action='reservation.issue17.pilot'
              AND a.target_id=b.id::text AND a.created_at>=(now() AT TIME ZONE 'UTC')-interval '3 hours')
          AND EXISTS(SELECT 1 FROM store_reservation_rules r WHERE r.gym_id=s.id AND r.device_id=d.id AND r.enabled);
    """
    rows = output("docker", "exec", "-i", postgres, "sh", "-c",
        'exec psql -qXAt -v ON_ERROR_STOP=1 -v "pilot_account=$1" -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
        "issue17-events", pilot_account, input=sql.encode()).decode().splitlines()
    if len(rows) != 1:
        raise RuntimeError("Could not match exactly one Issue 17 acceptance booking")
    row = json.loads(rows[0])
    if not row["door"] or not row["person"]:
        raise RuntimeError("Could not match the acceptance entrance and person")
    cancel_path = ("/me/store-reservations/" + row["booking"] + "/cancel").encode()
    cancel_requests = []
    for path in Path("/var/log/nginx").glob("*access*.log"):
        try:
            with path.open("rb") as log:
                log.seek(max(0, path.stat().st_size - 8 * 1024 * 1024))
                for line in log:
                    if cancel_path not in line:
                        continue
                    match = re.search(rb'\[([^\]]+)\] "POST (\S+) HTTP/[0-9.]+" (\d{3}) ', line)
                    if not match or not match[2].split(b"?", 1)[0].endswith(cancel_path):
                        continue
                    moment = datetime.strptime(match[1].decode(), "%d/%b/%Y:%H:%M:%S %z").astimezone(
                        timezone(timedelta(hours=8)))
                    cancel_requests.append({"time_beijing": moment.isoformat(), "http_status": int(match[3])})
        except (OSError, ValueError):
            continue
    print(json.dumps({"db_entered": row["entered"], "cancel_requests": cancel_requests[-6:]}))
    request = vendor_client(application_credentials(server, postgres))
    events = request("/issue/v1/event/person/page", {"deviceSerial": row["door"], "personNos": [row["person"]],
                     "startDate": row["from_local"], "endDate": row["to_local"], "accessTypes": [2, 4],
                     "page": 1, "size": 20}, "POST")
    data = events.get("data")
    matched = []
    for event in (data if isinstance(data, list) else []):
        if event.get("personNo") != row["person"] or event.get("deviceSerial") not in (row["serial"], row["door"]):
            continue
        when = str(event.get("gmtCreate", ""))[:19]
        if re.fullmatch(r"2026-12-03[ T]\d{2}:\d{2}:\d{2}", when):
            matched.append({"method": event.get("accessType"), "result": event.get("authResult"), "time_beijing": when})
    print(json.dumps({"event_vendor_code": events.get("code"), "exact_entrance_events": matched}))

    if row["short_plan"] and row["future_plan"]:
        from time import sleep
        sleep(1)
        permissions = request("/issue/v1/personDevice/page", {"personNos": [row["person"]],
            "deviceSerials": [row["serial"], row["door"]], "page": 1, "size": 20}, "POST")
        data = permissions.get("data")
        matching_doors = [
            door for entry in (data if isinstance(data, list) else [])
            if entry.get("personNo") == row["person"] and entry.get("deviceSerial") in (row["serial"], row["door"])
            for door in (entry.get("doorVOList") or [])
            if door.get("resourceSerial") == row["door"] and isinstance(door.get("timePlanIds"), list)
        ]
        installed_plans = {str(plan) for door in matching_doors for plan in door["timePlanIds"]}
        print(json.dumps({"permission_query_code": permissions.get("code"), "confirmed_door_rows": len(matching_doors),
            "expired_plan_present": row["short_plan"] in installed_plans,
            "future_plan_present": row["future_plan"] in installed_plans,
            "sending": [door.get("isSending") for door in matching_doors
                       if type(door.get("isSending")) in (int, bool)]}))

def issue17_pilot_status(project, pilot_account):
    postgres = container(project, "postgres")
    sql = """
        BEGIN READ ONLY;
        WITH target AS MATERIALIZED (
            SELECT u.id user_id, s.id gym_id, s.org_id, d.id device_id
            FROM users u CROSS JOIN gyms s JOIN door_access_devices d ON d.gym_id=s.id AND d.org_id=s.org_id
            WHERE lower(trim(u.nickname))=lower(:'pilot_account') AND u.status='active'
              AND s.name='厦门' AND d.name='厦门运动馆' AND d.enabled AND d.managed
              AND EXISTS (SELECT 1 FROM store_reservation_rules rr WHERE rr.gym_id=s.id AND rr.device_id=d.id AND rr.enabled)
              AND (SELECT count(*) FROM door_access_points p WHERE p.device_id=d.id AND p.enabled)=1
        ), face AS (
            SELECT r.id,r.state,r.oss_key
            FROM target t JOIN door_access_requests r ON r.user_id=t.user_id
            WHERE r.kind='face' AND r.oss_key LIKE 'faces/%'
        )
        SELECT json_build_object(
            'active_originals',(SELECT count(*) FROM face WHERE state='approved'),
            'retired_originals',(SELECT count(*) FROM face WHERE state='withdrawn'),
            'original_cleanup_pending',(SELECT count(*) FROM face f JOIN door_access_photo_cleanup q ON q.object_key=f.oss_key WHERE f.state='withdrawn'),
            'profile_linked',EXISTS(SELECT 1 FROM door_member_profiles p WHERE p.org_id=t.org_id AND p.user_id=t.user_id),
            'card_recorded',EXISTS(SELECT 1 FROM door_access_members m JOIN door_access_requests r ON r.id=m.card_id
                WHERE m.org_id=t.org_id AND m.user_id=t.user_id AND r.state='approved' AND r.card_no IS NOT NULL),
            'ordinary_entitlement',EXISTS(SELECT 1 FROM door_access_grants g WHERE g.user_id=t.user_id AND g.gym_id=t.gym_id
                AND g.reservation_id IS NULL AND (g.allowed OR g.effective_allowed)),
            'other_bookings_around_close',(SELECT count(*) FROM store_reservations other
                WHERE other.user_id<>t.user_id AND other.device_id=t.device_id AND other.state<>'cancelled'
                  AND EXISTS(SELECT 1 FROM store_reservations probe WHERE probe.user_id=t.user_id AND probe.device_id=t.device_id
                    AND probe.created_at>=now()-interval '4 hours' AND probe.state='confirmed'
                    AND other.opens_at<probe.ends_at+interval '5 minutes' AND other.ends_at>probe.ends_at-interval '5 minutes')),
            'other_ordinary_entitlements',(SELECT count(*) FROM door_access_grants other
                WHERE other.user_id<>t.user_id AND other.gym_id=t.gym_id
                    AND (other.device_id=t.device_id OR other.device_id IS NULL) AND other.reservation_id IS NULL
                    AND (other.allowed OR other.effective_allowed)),
            'recent_bookings',COALESCE((SELECT json_agg(json_build_object(
                'starts',to_char(b.starts_at AT TIME ZONE 'Asia/Shanghai','HH24:MI'),
                'ends',to_char(b.ends_at AT TIME ZONE 'Asia/Shanghai','HH24:MI'),
                'entered',b.entered_at IS NOT NULL, 'booking_state',b.state, 'door_state',g.state,
                'face_state',g.face_state, 'card_state',g.card_state, 'allowed',g.allowed,
                'group_present',g.remote_group IS NOT NULL,
                'time_plan_written',g.reservation_plan_id IS NOT NULL,
                'effective_access',g.effective_allowed,
                'plan_registered',EXISTS(SELECT 1 FROM store_reservation_vendor_plans p
                    WHERE p.org_id=t.org_id AND p.plan_id=g.reservation_plan_id),
                'cloud_current_face_registered',EXISTS(SELECT 1 FROM door_access_members m JOIN face f ON m.remote_face_id=f.id
                    WHERE m.user_id=t.user_id AND m.org_id=t.org_id AND m.remote_face_key IS NOT NULL AND f.state='approved'),
                'cloud_card_registered',EXISTS(SELECT 1 FROM door_access_members m
                    WHERE m.user_id=t.user_id AND m.org_id=t.org_id AND m.remote_card_id=m.card_id AND m.remote_card_key IS NOT NULL),
                'failure_code',substring(g.failure FROM '海康接口错误 ([0-9]{4,9})'),
                'failure_reason',CASE WHEN g.failure LIKE '海康接口错误 %' THEN 'vendor_error'
                    WHEN g.failure IN ('海康尚未准备好可用预约凭证','部分凭证未获设备确认','海康无待下发任务，尚无对应设备确认',
                        '设备尚未确认撤销','海康团队映射已变更，需先处理历史授权','门店设备映射已变更，需先处理历史授权')
                    THEN g.failure ELSE CASE WHEN g.failure IS NOT NULL THEN 'other' END END,
                'attempts',g.attempts,'next_attempt',to_char(g.next_attempt AT TIME ZONE 'Asia/Shanghai','HH24:MI:SS'),
                'current_face_confirmed',EXISTS(SELECT 1 FROM face f WHERE f.state='approved' AND f.id=g.effective_face_id),
                'full_notice',b.notified_at IS NOT NULL, 'partial_notice',b.partial_notice_at IS NOT NULL
            ) ORDER BY b.starts_at)
                FROM store_reservations b JOIN door_access_grants g ON g.reservation_id=b.id
                WHERE b.user_id=t.user_id AND b.gym_id=t.gym_id AND b.device_id=t.device_id
                  AND b.created_at>=now()-interval '4 hours'), '[]'::json)
        ) FROM target t WHERE (SELECT count(*) FROM target)=1;
        ROLLBACK;
    """
    result = output("docker", "exec", "-i", postgres, "sh", "-c",
        'exec psql -qXAt -v ON_ERROR_STOP=1 -v "pilot_account=$1" -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
        "issue17-pilot", pilot_account, input=sql.encode()).decode().strip()
    if not result:
        raise RuntimeError("Could not resolve exactly one approved pilot account and active entrance")
    print(json.dumps(json.loads(result), ensure_ascii=False))

def pilot_readiness(project, pilot_account, deploy_path):
    server = container(project, "fitbest-server")
    revision = output(
        "docker", "inspect", "--format", '{{index .Config.Labels "org.opencontainers.image.revision"}}', server
    ).decode().strip()
    postgres = container(project, "postgres")
    sql = """
        SELECT json_build_object(
            'store_active', s.status='active',
            'expected_timezone', s.timezone='Asia/Shanghai',
            'pinned_door_count', (SELECT count(*) FROM door_access_points p WHERE p.device_id=d.id AND p.enabled),
            'store_booking_open', EXISTS(SELECT 1 FROM store_reservation_rules rr WHERE rr.gym_id=s.id AND rr.enabled),
            'existing_store_rule', (SELECT json_build_object('matches_tested_entrance',rr.device_id=d.id,
                'days_ahead',rr.days_ahead,'cutoff_minutes',rr.cutoff_minutes,'early_minutes',rr.early_minutes,
                'weekly_slot_count',jsonb_array_length(rr.weekly),'exception_count',jsonb_array_length(rr.exceptions),
                'weekly_exact',(SELECT count(DISTINCT (q.day,q.start_at))=60 AND bool_and(q.day BETWEEN 1 AND 5
                    AND q.start_at BETWEEN time '08:00' AND time '19:00' AND extract(minute FROM q.start_at)=0
                    AND extract(second FROM q.start_at)=0 AND q.end_at=q.start_at+interval '1 hour' AND q.capacity=30)
                    FROM jsonb_to_recordset(rr.weekly) AS x(day integer, "start" time, "end" time, capacity integer)
                    CROSS JOIN LATERAL (SELECT x.day,x."start" AS start_at,x."end" AS end_at,x.capacity) q))
                FROM store_reservation_rules rr WHERE rr.gym_id=s.id),
            'existing_device_acceptance', EXISTS(SELECT 1 FROM store_reservation_device_checks dc WHERE dc.device_id=d.id),
            'recorded_min_lead_minutes', (SELECT dc.min_lead_minutes FROM store_reservation_device_checks dc WHERE dc.device_id=d.id),
            'registered_early_entry', (SELECT dc.early_entry_verified
                FROM store_reservation_device_checks dc WHERE dc.device_id=d.id),
            'open_saved_by_admin', EXISTS(SELECT 1 FROM audit_logs a WHERE a.gym_id=s.id AND a.admin_id IS NOT NULL
                AND a.action='reservation.rules.save' AND a.payload->'changes'->>'enabled'='true'
                AND a.created_at>=(now() AT TIME ZONE 'UTC')-interval '2 hours'),
            'final_pilot', (SELECT json_build_object('expired',b.ends_at<=now(),'entered',b.entered_at IS NOT NULL,
                'cancelled',b.state='cancelled','door_state',g.state,'allows_access',g.allowed OR g.effective_allowed,
                'remote_group_present',g.remote_group IS NOT NULL,'vendor_plan_registered',
                EXISTS(SELECT 1 FROM store_reservation_vendor_plans p WHERE p.team=d.auth_team_no AND p.plan_id=g.reservation_plan_id))
                FROM store_reservations b JOIN door_access_grants g ON g.reservation_id=b.id
                WHERE b.user_id=u.id AND b.gym_id=s.id AND b.device_id=d.id
                  AND b.starts_at='2026-12-02 20:24:00+08'::timestamptz AND b.ends_at='2026-12-02 20:36:00+08'::timestamptz),
            'verified_phone', EXISTS(SELECT 1 FROM user_identities i WHERE i.user_id=u.id AND i.type='phone' AND i.verified_at IS NOT NULL),
            'member_face_ready', f.state='approved' AND f.consent_at IS NOT NULL
                AND (m.remote_face_key IS NOT NULL OR (f.photo IS NOT NULL AND f.photo_until>now())),
            'member_bound_nfc', c.state='approved' AND c.card_no IS NOT NULL
                AND EXISTS(SELECT 1 FROM door_access_card_claims cc WHERE cc.org_id=s.org_id AND cc.user_id=u.id AND cc.card_no=c.card_no),
            'approved_nfc_in_org', EXISTS(SELECT 1 FROM door_access_requests x WHERE x.org_id=s.org_id
                AND x.user_id=u.id AND x.kind='card' AND x.state='approved' AND x.card_no IS NOT NULL),
            'approved_nfc_without_org', EXISTS(SELECT 1 FROM door_access_requests x WHERE x.org_id IS NULL
                AND x.user_id=u.id AND x.kind='card' AND x.state='approved' AND x.card_no IS NOT NULL),
            'ordinary_pilot_grant', (SELECT json_build_object('allowed',g.allowed,'state',g.state,'has_group',g.remote_group IS NOT NULL)
                FROM door_access_grants g WHERE g.user_id=u.id AND g.gym_id=s.id AND g.device_id=d.id AND g.reservation_id IS NULL),
            'other_active_target_grants', (SELECT count(*) FROM door_access_grants g
                WHERE g.user_id=u.id AND g.gym_id=s.id AND (g.allowed OR g.effective_allowed)
                  AND (g.device_id IS DISTINCT FROM d.id OR g.reservation_id IS NOT NULL)),
            'future_pilot_bookings', (SELECT count(*) FROM store_reservations b
                WHERE b.user_id=u.id AND b.state<>'cancelled' AND b.ends_at>now())
        )
        FROM users u CROSS JOIN gyms s JOIN door_access_devices d ON d.gym_id=s.id AND d.org_id=s.org_id
        JOIN door_access_teams t ON t.org_id=s.org_id AND t.auth_team_no=d.auth_team_no AND t.enabled
        LEFT JOIN door_access_members m ON m.user_id=u.id AND m.org_id=s.org_id
        LEFT JOIN door_access_requests f ON f.id=m.face_id LEFT JOIN door_access_requests c ON c.id=m.card_id
        WHERE lower(trim(u.nickname))=lower(:'pilot_account') AND u.status='active'
          AND s.name='厦门' AND d.name='厦门运动馆' AND d.enabled AND d.managed;
    """
    result = output("docker", "exec", "-i", postgres, "sh", "-c",
        'exec psql -qXAt -v ON_ERROR_STOP=1 -v "pilot_account=$1" -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
        "door-pilot", pilot_account, input=sql.encode()).decode().splitlines()
    if len(result) != 1:
        raise RuntimeError("Could not match exactly one pilot identity and terminal.")
    evidence = json.loads(result[0])
    evidence["runtime_contains_rehearsal_release"] = revision in RESERVATION_PILOT_RELEASES
    evidence["runtime_contains_time_plan_fix"] = revision in {
        "2b980d6a832102f0599ba0da38e5b009d362031d", "c2152053c7977f0a2744858cad575be85485361d",
        "75a2208f7356d6b22d120972fa099ddae2291852"
    }
    evidence["runtime_contains_receipt_and_mobile_feedback_fix"] = revision == "75a2208f7356d6b22d120972fa099ddae2291852"
    evidence["runtime_revision"] = revision
    target = deploy_path / ".fitbest-releases" / "46874615273-1"
    pull_script = os.fsencode(target / "pull-ghcr-images.py")
    pulling = False
    for proc in Path("/proc").glob("[0-9]*/cmdline"):
        try:
            if pull_script in proc.read_bytes().split(bytes(1)):
                pulling = True
                break
        except OSError:
            pass
    image_tag = "sha-75a2208f7356d6b22d120972fa099ddae2291852"
    evidence["rollout"] = {
        "release_uploaded": (target / "docker-compose.yml").is_file(),
        "image_pull_running": pulling,
        "server_image_ready": subprocess.run(
            ["docker", "image", "inspect", f"ghcr.io/shinelincx/fitbest-server:{image_tag}"],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=8).returncode == 0,
        "web_image_ready": subprocess.run(
            ["docker", "image", "inspect", f"ghcr.io/shinelincx/fitbest-web:{image_tag}"],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=8).returncode == 0,
        "release_pointer_active": (deploy_path / ".fitbest-current").resolve() == target.resolve(),
    }
    print(json.dumps(evidence))


def pilot_stage_rule(project):
    postgres = container(project, "postgres")
    sql = """
        WITH target AS MATERIALIZED (
            SELECT s.id AS gym_id, s.org_id, d.id AS device_id
            FROM gyms s JOIN orgs o ON o.id=s.org_id
            JOIN door_access_devices d ON d.gym_id=s.id AND d.org_id=s.org_id
            JOIN door_access_teams t ON t.org_id=s.org_id AND t.auth_team_no=d.auth_team_no AND t.enabled
            WHERE s.name='厦门' AND o.name='FITBEST' AND s.status='active' AND s.timezone='Asia/Shanghai'
              AND d.name='厦门运动馆' AND d.enabled AND d.managed
              AND (SELECT count(*) FROM door_access_points p WHERE p.device_id=d.id AND p.enabled)=1
            FOR UPDATE OF s
        ), schedule AS (
            SELECT jsonb_agg(jsonb_build_object(
                'day',day,'start',lpad(hour::text,2,'0')||':00',
                'end',lpad((hour+1)::text,2,'0')||':00','capacity',30
            ) ORDER BY day,hour) AS weekly
            FROM generate_series(1,5) day CROSS JOIN generate_series(8,19) hour
        ), inserted AS (
            INSERT INTO store_reservation_rules(gym_id,device_id,enabled,days_ahead,cutoff_minutes,early_minutes,weekly,exceptions)
            SELECT t.gym_id,t.device_id,false,7,30,0,s.weekly,'[]'::jsonb
            FROM target t CROSS JOIN schedule s
            WHERE (SELECT count(*) FROM target)=1 AND jsonb_array_length(s.weekly)=60
              AND NOT EXISTS(SELECT 1 FROM store_reservations b WHERE b.gym_id=t.gym_id
                  AND b.state<>'cancelled' AND b.ends_at>now())
            ON CONFLICT(gym_id) DO NOTHING
            RETURNING gym_id,device_id,enabled,days_ahead,cutoff_minutes,early_minutes,weekly,exceptions
        ), audit AS (
            INSERT INTO audit_logs(id,org_id,gym_id,action,target_type,target_id,payload)
            SELECT gen_random_uuid()::text,t.org_id,i.gym_id,'reservation.rules.stage','door_access',i.gym_id::text,
                jsonb_build_object('source','closed-pilot-operations','enabled',i.enabled,'deviceId',i.device_id,
                    'daysAhead',i.days_ahead,'cutoffMinutes',i.cutoff_minutes,'earlyMinutes',i.early_minutes,
                    'weeklyPeriods',jsonb_array_length(i.weekly),'capacityPerPeriod',30)
            FROM inserted i JOIN target t ON t.gym_id=i.gym_id
            RETURNING id
        ), observed AS (
            SELECT enabled,device_id,days_ahead,cutoff_minutes,early_minutes,weekly,exceptions FROM inserted
            UNION ALL
            SELECT r.enabled,r.device_id,r.days_ahead,r.cutoff_minutes,r.early_minutes,r.weekly,r.exceptions
            FROM store_reservation_rules r JOIN target t ON t.gym_id=r.gym_id
            WHERE (SELECT count(*) FROM target)=1 AND NOT EXISTS(SELECT 1 FROM inserted)
        )
        SELECT json_build_object('reviewed_closed_draft',
            NOT p.enabled AND p.device_id=t.device_id AND p.days_ahead=7 AND p.cutoff_minutes=30
            AND p.early_minutes=0 AND p.weekly=s.weekly AND p.exceptions='[]'::jsonb,
            'open',p.enabled,'periods',jsonb_array_length(p.weekly),'created',EXISTS(SELECT 1 FROM audit))
        FROM observed p CROSS JOIN target t CROSS JOIN schedule s WHERE (SELECT count(*) FROM target)=1;
    """
    outcome = output("docker", "exec", "-i", postgres, "sh", "-c",
        'exec psql -qXAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
        input=sql.encode()).decode().strip()
    if not outcome or not json.loads(outcome)["reviewed_closed_draft"]:
        raise RuntimeError("The exact closed schedule was not verified. No existing rule was replaced.")
    print(outcome)


def run_reservation_pilot(project, pilot_account, operation):
    postgres = container(project, "postgres")
    if operation != "pilot_booking_status":
        server = container(project, "fitbest-server")
        released = output(
            "docker", "inspect", "--format", '{{index .Config.Labels "org.opencontainers.image.revision"}}', server
        ).decode().strip()
        if released not in RESERVATION_PILOT_RELEASES:
            raise RuntimeError("The revised entrance and event code is not active.")
    target_scope = """
        SELECT u.id AS account_id, s.id AS gym_id, s.org_id, s.timezone, d.id AS device_id, d.serial
        FROM users u CROSS JOIN gyms s JOIN door_access_devices d ON d.gym_id=s.id AND d.org_id=s.org_id
        JOIN door_access_teams t ON t.org_id=s.org_id AND t.auth_team_no=d.auth_team_no AND t.enabled
        JOIN door_access_members m ON m.user_id=u.id AND m.org_id=s.org_id AND m.remote_person IS NOT NULL
            AND m.remote_team=t.auth_team_no
        JOIN door_access_requests f ON f.id=m.face_id AND f.user_id=u.id AND f.org_id=s.org_id
            AND f.state='approved' AND f.consent_at IS NOT NULL AND f.kind='face'
            AND ((m.remote_face_id=f.id AND m.remote_face_key IS NOT NULL) OR (f.photo IS NOT NULL AND f.photo_until>now()))
        JOIN door_access_requests c ON c.id=m.card_id AND c.user_id=u.id AND c.org_id=s.org_id
            AND c.state='approved' AND c.kind='card' AND c.card_no IS NOT NULL
        JOIN door_access_card_claims cc ON cc.org_id=s.org_id AND cc.user_id=u.id AND cc.card_no=c.card_no
        WHERE lower(trim(u.nickname))=lower(:'pilot_account') AND u.status='active'
          AND s.name='厦门' AND s.status='active' AND s.timezone='Asia/Shanghai'
          AND d.name='厦门运动馆' AND d.enabled AND d.managed
          AND (SELECT count(*) FROM door_access_points p WHERE p.device_id=d.id AND p.enabled)=1
          AND NOT EXISTS(SELECT 1 FROM store_reservation_rules rr WHERE rr.gym_id=s.id AND rr.enabled)
          AND EXISTS(SELECT 1 FROM user_identities i WHERE i.user_id=u.id AND i.type='phone'
              AND i.verified_at IS NOT NULL AND i.identifier ~ '^1[3-9][0-9]{9}$')
    """
    if operation == "pilot_booking_status":
        sql = "WITH target AS MATERIALIZED (" + target_scope + ")" + """
            SELECT json_build_object('ordinary_state',
                (SELECT json_build_object('allowed',g.allowed,'state',g.state,'group_present',g.remote_group IS NOT NULL,
                    'manually_confirmed',g.effective_allowed,'next_retry_seconds',
                    GREATEST(0,FLOOR(EXTRACT(EPOCH FROM (g.next_attempt-now()))))::int)
                 FROM door_access_grants g WHERE g.user_id=target.account_id AND g.gym_id=target.gym_id
                    AND g.device_id=target.device_id AND g.reservation_id IS NULL),
                'pilot_booking', (SELECT json_build_object('starts_at',b.starts_at AT TIME ZONE 'Asia/Shanghai',
                    'ends_at',b.ends_at AT TIME ZONE 'Asia/Shanghai','booking_state',b.state,
                    'entered_at',b.entered_at AT TIME ZONE 'Asia/Shanghai','door_state',g.state,
                    'face_state',g.face_state,'card_state',g.card_state,'has_time_plan',g.reservation_plan_id IS NOT NULL,
                    'has_group',g.remote_group IS NOT NULL,'has_batch',g.batch_no IS NOT NULL,
                    'next_retry_seconds',GREATEST(0,FLOOR(EXTRACT(EPOCH FROM (g.next_attempt-now()))))::int,
                    'remote_error_code', substring(g.failure from '[0-9]{6}'),
                    'no_pending_delivery',g.failure='海康无待下发任务，尚无对应设备确认',
                    'failure', CASE WHEN g.failure IN ('部分凭证未获设备确认','设备尚未确认撤销','海康权限制定门店不可用',
                        '海康尚未准备好可用预约凭证','海康权限组与该次预约的人员、入口或时间窗不匹配',
                        '海康时间计划与预约时间窗不匹配','海康实际时间计划与预约时段不一致',
                        '海康时间计划无法核对为单次预约窗口','海康预约时间计划包含循环时段',
                        '海康权限组和本次预约的人员、设备或时间计划不匹配') THEN g.failure END)
                 FROM store_reservations b JOIN door_access_grants g ON g.reservation_id=b.id
                 WHERE b.user_id=target.account_id AND b.gym_id=target.gym_id AND b.device_id=target.device_id
                    AND b.created_at>now()-interval '2 hours'
                 ORDER BY b.created_at DESC LIMIT 1))
            FROM target WHERE (SELECT count(*) FROM target)=1;
        """
    elif operation == "pilot_cancel_unready":
        sql = "WITH worker AS MATERIALIZED (SELECT pg_try_advisory_xact_lock(1161943120) AS available), target AS MATERIALIZED (" + target_scope + ")" + """
            , cancelled AS (
                UPDATE store_reservations b SET state='cancelled',cancelled_at=now(),cancel_reason='试点设备下发未就绪'
                FROM target JOIN door_access_grants g ON g.user_id=target.account_id AND g.device_id=target.device_id
                WHERE (SELECT available FROM worker) AND (SELECT count(*) FROM target)=1 AND g.reservation_id=b.id
                    AND b.user_id=target.account_id AND b.gym_id=target.gym_id AND b.device_id=target.device_id
                    AND b.starts_at='2026-12-02 20:24:00+08'::timestamptz AND b.ends_at='2026-12-02 20:36:00+08'::timestamptz
                    AND b.opens_at>now() AND b.entered_at IS NULL AND b.state='confirmed' AND g.state<>'active'
                RETURNING b.id
            ), revoked AS (
                UPDATE door_access_grants g SET allowed=false,state='revoking',revision=g.revision+1,
                    failure=NULL,attempts=0,next_attempt=now()
                FROM cancelled c WHERE g.reservation_id=c.id AND g.allowed RETURNING g.id
            )
            SELECT json_build_object('worker_available',(SELECT available FROM worker),
                'cancelled_unready_booking',EXISTS(SELECT 1 FROM cancelled),'revocation_queued',EXISTS(SELECT 1 FROM revoked));
        """
    else:
        sql = "BEGIN;\nSELECT pg_advisory_xact_lock(1161943131);\n" + """
            WITH worker AS MATERIALIZED (SELECT pg_try_advisory_xact_lock(1161943120) AS available),
            target AS MATERIALIZED (""" + target_scope + """ FOR UPDATE OF u),
            eligible AS MATERIALIZED (
                SELECT target.*, g.id AS ordinary_id, g.allowed, g.state, g.remote_group
                FROM target JOIN door_access_grants g ON g.user_id=target.account_id AND g.gym_id=target.gym_id
                    AND g.device_id=target.device_id AND g.reservation_id IS NULL AND g.remote_device=target.serial
                WHERE (SELECT available FROM worker) AND (SELECT count(*) FROM target)=1
                  AND NOT EXISTS(SELECT 1 FROM door_access_grants other WHERE other.user_id=target.account_id
                    AND other.gym_id=target.gym_id AND other.id<>g.id
                    AND (other.allowed OR other.effective_allowed OR other.remote_group IS NOT NULL))
                  AND NOT EXISTS(SELECT 1 FROM store_reservations b WHERE b.user_id=target.account_id
                    AND b.ends_at>now() AND b.state<>'cancelled')
                FOR UPDATE OF g
            ),
        """
        if operation == "pilot_revoke_ordinary":
            sql += """
                scheduled AS (
                    UPDATE door_access_grants g SET allowed=false, state='revoking', revision=g.revision+1,
                        failure=NULL, attempts=0, next_attempt=now()
                    FROM eligible e WHERE g.id=e.ordinary_id AND e.allowed AND e.remote_group IS NOT NULL
                    RETURNING g.id
                )
                SELECT json_build_object('worker_available',(SELECT available FROM worker),
                    'eligible_pilot',(SELECT count(*) FROM eligible), 'ordinary_revoke_scheduled',EXISTS(SELECT 1 FROM scheduled));
            """
        else:
            sql += """
                sample AS MATERIALIZED (
                    SELECT gen_random_uuid() AS booking_id, eligible.*,
                        date_trunc('minute',now())+interval '9 minutes' AS opens, date_trunc('minute',now())+interval '21 minutes' AS ends
                    FROM eligible WHERE NOT allowed AND state='revoked' AND remote_group IS NULL
                ),
                booking AS (
                    INSERT INTO store_reservations(id,user_id,gym_id,device_id,starts_at,ends_at,opens_at,timezone,cutoff_minutes)
                    SELECT booking_id,account_id,gym_id,device_id,opens,ends,opens,timezone,5 FROM sample
                    RETURNING id,user_id,gym_id,device_id,starts_at,ends_at
                ),
                grant_job AS (
                    INSERT INTO door_access_grants(id,user_id,gym_id,device_id,reservation_id,allowed,expires_at,face_state,card_state)
                    SELECT id,user_id,gym_id,device_id,id,true,ends_at,'queued','queued' FROM booking
                    RETURNING id
                )
                SELECT json_build_object('worker_available',(SELECT available FROM worker),
                    'eligible_pilot',(SELECT count(*) FROM sample), 'reservation_queued',EXISTS(SELECT 1 FROM grant_job),
                    'opens_beijing',(SELECT starts_at AT TIME ZONE 'Asia/Shanghai' FROM booking),
                    'ends_beijing',(SELECT ends_at AT TIME ZONE 'Asia/Shanghai' FROM booking));
            """
        sql += "\nCOMMIT;\n"
    replies = output("docker", "exec", "-i", postgres, "sh", "-c",
        'exec psql -qXAt -v ON_ERROR_STOP=1 -v "pilot_account=$1" -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
        "door-pilot", pilot_account, input=sql.encode()).decode().splitlines()
    rows = [json.loads(line) for line in replies if line.startswith("{")]
    if len(rows) != 1:
        raise RuntimeError("Expected one scoped pilot status record.")
    print(json.dumps(rows[0]))


def pilot_hardware_receipt(project, pilot_account):
    import re
    import urllib.error
    from datetime import datetime, timedelta, timezone
    from pathlib import Path
    from time import sleep

    postgres = container(project, "postgres")
    server = container(project, "fitbest-server")
    sql = """
        SELECT json_build_object('person',m.remote_person,'serial',d.serial,'plan',g.reservation_plan_id,
            'booking_id',b.id,'booking_state',b.state,'cancelled',b.cancelled_at IS NOT NULL,
            'photo_path','/api/v1/door-access/photo/' || m.face_id::text,
            'card',(SELECT c.card_no FROM door_access_requests c WHERE c.id=m.card_id AND c.user_id=u.id AND c.org_id=s.org_id),
            'door',d.serial || '-' || (SELECT min(p.door_no)::text FROM door_access_points p
                                      WHERE p.device_id=d.id AND p.enabled HAVING count(*)=1),
            'issue_batch',(SELECT a.reference FROM door_access_activity a WHERE a.target=g.id::text
                AND a.user_id=g.user_id AND a.category='delivery' AND a.outcome='syncing'
                ORDER BY a.created_at DESC LIMIT 1),
            'revoke_batch',(SELECT a.reference FROM door_access_activity a WHERE a.target=g.id::text
                AND a.user_id=g.user_id AND a.category='delivery' AND a.outcome='revoking' AND a.reference IS NOT NULL
                ORDER BY a.created_at DESC LIMIT 1),
            'end_query',to_char(LEAST(now(),b.ends_at+interval '4 minutes') AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD HH24:MI:SS'),
            'entered',b.entered_at IS NOT NULL,'door_state',g.state,
            'plan_registered',EXISTS(SELECT 1 FROM store_reservation_vendor_plans p WHERE p.team=d.auth_team_no AND p.plan_id=g.reservation_plan_id))
        FROM store_reservations b JOIN users u ON u.id=b.user_id JOIN gyms s ON s.id=b.gym_id
        JOIN door_access_devices d ON d.id=b.device_id AND d.gym_id=s.id AND d.org_id=s.org_id
        JOIN door_access_members m ON m.user_id=u.id AND m.org_id=s.org_id AND m.remote_team=d.auth_team_no
        JOIN door_access_grants g ON g.reservation_id=b.id
        WHERE lower(trim(u.nickname))=lower(:'pilot_account') AND s.name='厦门' AND d.name='厦门运动馆'
          AND b.starts_at='2026-12-02 20:24:00+08'::timestamptz AND b.ends_at='2026-12-02 20:36:00+08'::timestamptz
          AND NOT EXISTS(SELECT 1 FROM store_reservation_rules r WHERE r.gym_id=s.id AND r.enabled);
    """
    rows = output("docker", "exec", "-i", postgres, "sh", "-c",
        'exec psql -qXAt -v ON_ERROR_STOP=1 -v "pilot_account=$1" -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
        "door-pilot", pilot_account, input=sql.encode()).decode().splitlines()
    if len(rows) != 1:
        raise RuntimeError("Could not match exactly one closed rehearsal for hardware evidence.")
    row = json.loads(rows[0])
    if not row["door"] or not row["person"]:
        raise RuntimeError("The exact door point or person was unavailable.")
    print(json.dumps({key: row[key] for key in ("entered", "booking_state", "cancelled", "door_state", "plan_registered")}))
    cancel_path = "/me/store-reservations/" + row["booking_id"] + "/cancel"
    cancel_calls = []
    logs_readable = 0
    for path in Path("/var/log/nginx").glob("*access*.log"):
        try:
            with path.open("rb") as log:
                logs_readable += 1
                log.seek(max(0, path.stat().st_size - 8 * 1024 * 1024))
                for line in log:
                    if cancel_path.encode() not in line:
                        continue
                    match = re.search(rb'\[([^\]]+)\] "POST (\S+) HTTP/[0-9.]+" (\d{3}) ', line)
                    if not match or not match[2].split(b"?", 1)[0].endswith(cancel_path.encode()):
                        continue
                    try:
                        local = datetime.strptime(match[1].decode(), "%d/%b/%Y:%H:%M:%S %z").astimezone(timezone(timedelta(hours=8)))
                    except ValueError:
                        continue
                    cancel_calls.append({"time_beijing": local.isoformat(), "http_status": int(match[3])})
        except OSError:
            continue
    print(json.dumps({"readable_http_logs": logs_readable, "pilot_cancel_calls": cancel_calls[-12:]}))
    request = vendor_client(application_credentials(server, postgres))

    def read(path, fields, method="GET"):
        try:
            return request(path, fields, method)
        except (urllib.error.URLError, TimeoutError):
            return {}
        finally:
            sleep(1)

    device = read("/device/v1/info", {"deviceSerial": row["serial"]})
    data = device.get("data")
    print(json.dumps({"device_status_code": device.get("code"),
                      "online": data.get("status")==1 if isinstance(data, dict) else None}))
    for kind in ("issue_batch", "revoke_batch"):
        if not row[kind]:
            continue
        batch = read("/issue/v1/issuedJob/batchDetailPage", {"batchNo": row[kind], "page": 1, "size": 50}, "POST")
        batch_rows = batch.get("data")
        batch_rows = batch_rows if isinstance(batch_rows, list) else []
        matches = [{"type": item.get("dataType"), "operation": item.get("operateType"), "status": item.get("sendStatus")}
                   for item in batch_rows if item.get("personNo")==row["person"]
                   and item.get("deviceSerial") in (row["serial"], row["door"])]
        print(json.dumps({"receipt_for": kind, "vendor_code": batch.get("code"),
                          "returned_count": len(batch_rows), "matches": matches,
                          "batch_row_shape": [{"type": item.get("dataType"), "operation": item.get("operateType"),
                            "status": item.get("sendStatus"), "has_person": bool(item.get("personNo")),
                            "device_exact": item.get("deviceSerial") in (row["serial"], row["door"])}
                            for item in batch_rows[:5]]}))
    permissions = read("/issue/v1/personDevice/page", {"personNos": [row["person"]],
                       "deviceSerials": [row["serial"], row["door"]], "page": 1, "size": 20}, "POST")
    current = permissions.get("data")
    current = current if isinstance(current, list) else []
    summary = []
    for item in current:
        if item.get("personNo")!=row["person"] or item.get("deviceSerial") not in (row["serial"], row["door"]):
            continue
        face = item.get("faceVO") or {}
        card = item.get("cardVO") or {}
        doors = [door for door in (item.get("doorVOList") or []) if door.get("resourceSerial")==row["door"]]
        summary.append({**{key: (item.get(key) or {}).get("infoStatus") for key in ("userVO", "faceVO", "cardVO")},
                        "face_photo_path_matches": bool(row["photo_path"]) and row["photo_path"]+"?" in str(face.get("dataTypeDetail")),
                        "card_detail_type": type(card.get("dataTypeDetail")).__name__,
                        "card_exact_match": bool(row["card"]) and str(card.get("dataTypeDetail"))==str(row["card"]),
                        "exact_door_count": len(doors),
                        "door_field_names": sorted(doors[0]) if len(doors)==1 else [],
                        "door_plan_matches": len(doors)==1 and bool(row["plan"])
                            and str(row["plan"]) in [str(plan) for plan in (doors[0].get("timePlanIds") or [])],
                        "exact_door_delivery": {key: doors[0].get(key) for key in ("infoStatus","isSending","isSupport","isValid","waitIssue")
                                                if type(doors[0].get(key)) in (int,bool)} if len(doors)==1 else None,
                        "face_sending": face.get("isSending") if type(face.get("isSending")) in (bool,int) else None,
                        "card_sending": card.get("isSending") if type(card.get("isSending")) in (bool,int) else None})
    print(json.dumps({"permission_readback_code": permissions.get("code"), "exact_target_credential_status": summary}))
    events = read("/issue/v1/event/person/page", {"deviceSerial": row["door"], "personNos": [row["person"]],
                  "startDate": "2026-12-02 20:15:00", "endDate": row["end_query"], "accessTypes": [2, 4],
                  "page": 1, "size": 20}, "POST")
    observed = []
    for event in (events.get("data") or []):
        if event.get("personNo") != row["person"] or event.get("deviceSerial") not in (row["serial"], row["door"]):
            continue
        time = str(event.get("gmtCreate", ""))[:19]
        observed.append({"method": event.get("accessType"), "result": event.get("authResult"),
                         "time": time if re.match(r"^2026-12-02[ T]\d{2}:\d{2}:\d{2}$", time) else None})
    print(json.dumps({"event_query_code": events.get("code"), "matched_events": observed}))


def pilot_plan_diagnosis(project, pilot_account, operation):
    import re
    from time import sleep
    from uuid import UUID
    repair = operation == "pilot_plan_repair"

    postgres = container(project, "postgres")
    server = container(project, "fitbest-server")
    sql = """
        SELECT json_build_object('team',d.auth_team_no,
            'opens',to_char(b.opens_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD"T"HH24:MI'),
            'ends',to_char(b.ends_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD"T"HH24:MI'),
            'has_card',m.remote_card_key IS NOT NULL,'has_face',m.remote_face_key IS NOT NULL,
            'grant',g.id,'plan',g.reservation_plan_id,'person',m.remote_person,
            'door',d.serial || '-' || (SELECT min(p.door_no)::text FROM door_access_points p
                                      WHERE p.device_id=d.id AND p.enabled HAVING count(*)=1),
            'can_prepare',b.state='confirmed' AND b.opens_at>now()+interval '2 minutes'
                AND g.allowed AND g.remote_group IS NULL AND g.batch_no IS NULL
                AND g.state='failed' AND g.failure='海康接口错误 400014',
            'can_remove',b.state='cancelled' AND b.entered_at IS NULL AND NOT g.allowed AND g.state='revoked'
                AND g.reservation_plan_id IS NULL AND g.remote_group IS NULL AND g.batch_no IS NULL)
        FROM store_reservations b JOIN users u ON u.id=b.user_id JOIN gyms s ON s.id=b.gym_id
        JOIN door_access_devices d ON d.id=b.device_id AND d.gym_id=s.id AND d.org_id=s.org_id
        JOIN door_access_members m ON m.user_id=u.id AND m.org_id=s.org_id AND m.remote_team=d.auth_team_no
        JOIN door_access_grants g ON g.reservation_id=b.id
        WHERE lower(trim(u.nickname))=lower(:'pilot_account') AND s.name='厦门' AND d.name='厦门运动馆'
          AND b.starts_at='2026-12-02 20:24:00+08'::timestamptz AND b.ends_at='2026-12-02 20:36:00+08'::timestamptz
          AND NOT EXISTS(SELECT 1 FROM store_reservation_rules r WHERE r.gym_id=s.id AND r.enabled)
    """
    rows = output("docker", "exec", "-i", postgres, "sh", "-c",
        'exec psql -qXAt -v ON_ERROR_STOP=1 -v "pilot_account=$1" -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
        "door-pilot", pilot_account, input=sql.encode()).decode().splitlines()
    if len(rows) != 1:
        raise RuntimeError("Could not match the one closed-store rehearsal.")
    row = json.loads(rows[0])
    name = "FB-R-" + UUID(bytes=hashlib.md5("|".join(row[key] for key in ("team", "opens", "ends")).encode()).digest(), version=3).hex[:20]
    print(json.dumps({"team_face_registered": row["has_face"], "team_card_registered": row["has_card"]}))
    application = application_credentials(server, postgres)
    vendor_request = vendor_client(application)

    def request(*args, **kwargs):
        if operation in {"pilot_plan_cleanup", "pilot_plan_diagnosis", "pilot_resume_verified_group"}:
            sleep(2)
        return vendor_request(*args, **kwargs)

    def matches_window(holiday):
        if not isinstance(holiday, dict):
            return False
        days = holiday.get("holidayList") or []
        if not isinstance(days, list) or len(days) != 1 or not isinstance(days[0], dict):
            return False
        day = days[0]
        periods = day.get("periodList") or []
        return (day.get("holidayStartDate") == row["opens"][:10] == row["ends"][:10] == day.get("holidayEndDate")
            and isinstance(periods, list) and len(periods) == 1 and isinstance(periods[0], dict)
            and periods[0].get("startTime") in (row["opens"][11:], row["opens"][11:]+":00")
            and periods[0].get("endTime") in (row["ends"][11:], row["ends"][11:]+":00"))

    if operation == "pilot_resume_verified_group":
        if not str(row["plan"]).isdigit() or not row["door"] or not row["has_face"] or not row["has_card"]:
            raise RuntimeError("The exact pilot permissions are not ready for reconciliation.")
        plan = request("/time/v1/plan/detail", {"id": row["plan"], "showDetail": "true"})
        details = plan.get("data") or {}
        weekdays = details.get("timePlanWorkdayVOList")
        if (plan.get("code") != 0 or details.get("timePlanName") != name or details.get("isDefault") != 0
            or not isinstance(weekdays, list) or len(weekdays) != 7
            or any(day.get("periodList") != [] for day in weekdays) or not matches_window(details.get("timePlanHolidayGroupVO"))):
            raise RuntimeError("The vendor time plan does not match the exact closed rehearsal.")
        groups = request("/issue/v1/authorityConfig/page", {"page": 1, "size": 50, "appNo": application["appNo"]})
        data = groups.get("data")
        matched = [group for group in data if group.get("configName") == "FB" + row["grant"].replace("-", "")[:16]
                   and group.get("configDesc") == "Fitbest " + row["grant"]] if isinstance(data, list) else []
        if groups.get("code") != 0 or len(matched) != 1 or not str(matched[0].get("id")).isdigit():
            raise RuntimeError("No unique existing permission group matched the exact pilot.")
        group_id = str(matched[0]["id"])
        reply = request("/issue/v1/authorityConfig/detail", {"id": group_id})
        group = reply.get("data") or {}
        people = group.get("personResponseVOList") or []
        devices = group.get("deviceResponseVOList") or []
        if (reply.get("code") != 0 or str(group.get("timePlanId")) != str(row["plan"])
            or len(people) != 1 or row["person"] not in (people[0].get("personNo"), people[0].get("subjectNo"))
            or len(devices) != 1 or devices[0].get("deviceSerial") != row["door"]):
            raise RuntimeError("The existing group does not match the pilot person, door and plan.")
        resume = """
            WITH worker AS MATERIALIZED (SELECT pg_try_advisory_xact_lock(1161943120) AS available),
            resumed AS (
                UPDATE door_access_grants g SET remote_group=:'group_id', next_attempt=now()
                FROM store_reservations b
                WHERE (SELECT available FROM worker) AND g.id=:'grant_id'::uuid AND g.reservation_id=b.id
                  AND g.user_id=b.user_id AND g.gym_id=b.gym_id AND g.device_id=b.device_id
                  AND g.allowed AND g.state='failed' AND g.failure='海康接口错误 400029'
                  AND (g.remote_group IS NULL OR g.remote_group=:'group_id')
                  AND g.batch_no IS NULL AND g.reservation_plan_id=:'plan_id'
                  AND (g.attempted_at IS NULL OR g.attempted_at<now()-interval '30 seconds')
                  AND g.next_attempt>now()+interval '5 seconds'
                  AND b.state='confirmed' AND b.entered_at IS NULL
                  AND b.opens_at='2026-12-02 20:24:00+08'::timestamptz AND b.ends_at='2026-12-02 20:36:00+08'::timestamptz
                  AND b.opens_at>now()+interval '1 minute'
                  AND NOT EXISTS(SELECT 1 FROM store_reservation_rules r WHERE r.gym_id=b.gym_id AND r.enabled)
                RETURNING g.id
            )
            SELECT json_build_object('worker_available',(SELECT available FROM worker),
                'verified_vendor_group',true,'normal_worker_resumed',EXISTS(SELECT 1 FROM resumed));
        """
        result = output("docker", "exec", "-i", postgres, "sh", "-c",
            'exec psql -qXAt -v ON_ERROR_STOP=1 -v "grant_id=$1" -v "group_id=$2" -v "plan_id=$3" -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
            "door-pilot", str(UUID(row["grant"])), group_id, str(row["plan"]), input=resume.encode()).decode().strip()
        print(json.dumps(json.loads(result)))
        return

    resources = []
    for path, key in (("/time/v1/plan/list", "timePlanName"), ("/time/v1/plan/holiday/group/list", "holidayGroupName")):
        reply = request(path, {})
        data = reply.get("data")
        current = [d for d in data if d.get(key) == name] if isinstance(data, list) else []
        resources.append(current if reply.get("code")==0 else None)
        msg = re.sub(r"[^\u4e00-\u9fff ，。！？（）]", "", str(reply.get("msg", "")))[:120]
        print(json.dumps({"vendor_path": path, "vendor_code": reply.get("code"), "vendor_message": msg,
                          "found_only_pilot_resource": len(current)==1, "data_kind": type(data).__name__}, ensure_ascii=False))
    plans, holidays = resources
    if operation == "pilot_plan_cleanup":
        if not row["can_remove"] or plans is None or holidays is None or len(plans)>1 or len(holidays)>1:
            raise RuntimeError("Could not verify one revoked rehearsal and its uniquely named resources.")
        if holidays:
            holiday_id = holidays[0].get("id")
            holiday = request("/time/v1/plan/holiday/group/detail", {"id": holiday_id, "showDetail": "true"})
            owned = holiday.get("data") or {}
            if holiday.get("code") != 0 or not matches_window(owned) or owned.get("holidayGroupName") != name:
                raise RuntimeError("The specific holiday could not be verified as the original rehearsal resource.")
        if plans:
            plan_id = plans[0].get("id")
            if not str(plan_id).isdigit() or not holidays:
                raise RuntimeError("The original rehearsal plan could not be verified.")
            detail = request("/time/v1/plan/detail", {"id": plan_id, "showDetail": "true"})
            owned = detail.get("data") or {}
            if (detail.get("code") != 0 or owned.get("timePlanName") != name or owned.get("isDefault") != 0
                or not matches_window(owned.get("timePlanHolidayGroupVO"))):
                raise RuntimeError("The specific plan could not be verified as the original rehearsal resource.")
            removed = request("/time/v1/plan/del", {"id": int(plan_id)}, "POST")
            print(json.dumps({"pilot_plan_removed": removed.get("code")==0, "vendor_code": removed.get("code")}))
            if removed.get("code") != 0:
                return
        if holidays:
            removed = request("/time/v1/plan/holiday/group/del", {"id": int(holiday_id)}, "POST")
            print(json.dumps({"pilot_holiday_removed": removed.get("code")==0, "vendor_code": removed.get("code")}))
        return
    if not repair and plans is not None and len(plans) == 1:
        for expanded in (False, True):
            fields = {"id": plans[0].get("id")}
            if expanded:
                fields["showDetail"] = "true"
            reply = request("/time/v1/plan/detail", fields)
            data = reply.get("data")
            readback = data if isinstance(data, dict) else {}
            weekdays = readback.get("timePlanWorkdayVOList")
            group = readback.get("timePlanHolidayGroupVO")
            print(json.dumps({
                "plan_detail_code": reply.get("code"), "expanded": expanded,
                "plan_detail_data_kind": type(data).__name__, "expected_name": readback.get("timePlanName") == name,
                "default_flag": readback.get("isDefault") if type(readback.get("isDefault")) in (int, bool) else None,
                "workdays_kind": type(weekdays).__name__,
                "workday_period_counts": [len(day["periodList"]) if isinstance(day.get("periodList"), list)
                                         else type(day.get("periodList")).__name__
                                         for day in weekdays if isinstance(day, dict)] if isinstance(weekdays, list) else None,
                "holiday_group_kind": type(group).__name__,
                "holiday_days_count": len(group["holidayList"]) if isinstance(group, dict) and isinstance(group.get("holidayList"), list) else None,
                "holiday_window_matches": matches_window(group),
            }))
    if operation == "pilot_plan_diagnosis":
        groups = request("/issue/v1/authorityConfig/page", {"page": 1, "size": 50, "appNo": application["appNo"]})
        data = groups.get("data")
        matched = [g for g in data if g.get("configName") == "FB" + row["grant"].replace("-", "")[:16]
                   and g.get("configDesc") == "Fitbest " + row["grant"]] if isinstance(data, list) else []
        print(json.dumps({"group_list_code": groups.get("code"), "matching_groups_on_first_page": len(matched)}))
        if len(matched) == 1:
            reply = request("/issue/v1/authorityConfig/detail", {"id": matched[0]["id"]})
            details = reply.get("data") or {}
            people = details.get("personResponseVOList") or []
            devices = details.get("deviceResponseVOList") or []
            print(json.dumps({"group_detail_code": reply.get("code"),
                              "group_plan_matches": str(details.get("timePlanId")) == str(row["plan"]),
                              "group_person_matches": len(people) == 1 and row["person"] in (people[0].get("personNo"), people[0].get("subjectNo")),
                              "group_door_matches": len(devices) == 1 and bool(row["door"]) and devices[0].get("deviceSerial") == row["door"]}))
    if not repair or not row["can_prepare"] or not row["has_face"] or not row["has_card"]:
        return
    if plans != [] or holidays is None or len(holidays) != 1:
        return
    holiday = holidays[0]
    holiday_id = holiday["id"]
    if not str(holiday_id).isdigit():
        raise RuntimeError("The selected holiday identifier was not numeric.")

    holiday_read = request("/time/v1/plan/holiday/group/detail", {"id": holiday_id, "showDetail": "true"})
    holiday_details = holiday_read.get("data")
    print(json.dumps({"pilot_holiday_detail_code": holiday_read.get("code"),
                      "pilot_holiday_data_kind": type(holiday_details).__name__,
                      "has_expected_holiday_list": isinstance(holiday_details, dict) and "holidayList" in holiday_details}))
    if isinstance(holiday_details, list) and len(holiday_details) == 1:
        holiday_details = holiday_details[0]
    if holiday_read.get("code") != 0 or not matches_window(holiday_details):
        raise RuntimeError("The holiday resource did not match the closed rehearsal window.")
    base = {"timePlanName": name, "timePlanDesc": "Fitbest booking", "timePlanHolidayGroupId": int(holiday_id)}
    for label, fields in (("explicit_empty_weekdays", {"timePlanWorkdayDTOList":
                           [{"weekday": n, "periodList": []} for n in range(1, 8)]}),
                          ("omit_weekdays", {})):
        reply = request("/time/v1/plan/add", {**base, **fields}, "POST")
        message = re.sub(r"[^\u4e00-\u9fff ，。！？（）]", "", str(reply.get("msg", "")))[:120]
        print(json.dumps({"plan_payload": label, "vendor_code": reply.get("code"), "vendor_message": message},
                         ensure_ascii=False))
        if reply.get("code") == 0 and str(reply.get("data", "")).isdigit():
            detail = request("/time/v1/plan/detail", {"id": reply["data"]})
            data = detail.get("data") or {}
            workdays = data.get("timePlanWorkdayVOList")
            verified = (detail.get("code") == 0 and data.get("timePlanName") == name and data.get("isDefault") == 0
                and isinstance(workdays, list) and all(w.get("periodList") == [] for w in workdays)
                and matches_window(data.get("timePlanHolidayGroupVO") or {}))
            print(json.dumps({"one_time_rehearsal_plan_readback_verified": verified}))
            return
        if reply.get("code") != 400014:
            return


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
    elif operation == "vendor_device":
        device_diagnosis(sys.argv[3])
    elif operation == "vendor_receipt":
        vendor_receipt(sys.argv[3], sys.argv[4])
    elif operation == "inspect_failed_group":
        inspect_failed_group(sys.argv[3], sys.argv[4])
    elif operation == "refresh_pilot_photo":
        refresh_pilot_photo(sys.argv[3], sys.argv[4])
    elif operation == "recheck_released_pilot":
        recheck_released_pilot(sys.argv[3], sys.argv[4])
    elif operation == "issue17_member_requests":
        issue17_member_requests(sys.argv[3], sys.argv[4])
    elif operation == "issue17_member_credentials":
        issue17_member_credentials(sys.argv[3], sys.argv[4], sys.argv[5])
    elif operation == "issue17_retry_expiry":
        issue17_retry_expiry(sys.argv[3], sys.argv[4])
    elif operation == "issue17_short_pilot":
        issue17_short_pilot(sys.argv[3], sys.argv[4])
    elif operation == "issue17_pilot_events":
        issue17_pilot_events(sys.argv[3], sys.argv[4])
    elif operation == "issue17_pilot_status":
        issue17_pilot_status(sys.argv[3], sys.argv[4])
    elif operation == "issue17_verify":
        verify_issue17(sys.argv[3])
    elif operation == "pilot_readiness":
        pilot_readiness(sys.argv[3], sys.argv[4], Path(sys.argv[2]))
    elif operation == "pilot_stage_rule":
        pilot_stage_rule(sys.argv[3])
    elif operation in {"pilot_revoke_ordinary", "pilot_create_booking", "pilot_booking_status", "pilot_cancel_unready"}:
        run_reservation_pilot(sys.argv[3], sys.argv[4], operation)
    elif operation in {"pilot_plan_diagnosis", "pilot_plan_repair", "pilot_plan_cleanup", "pilot_resume_verified_group"}:
        pilot_plan_diagnosis(sys.argv[3], sys.argv[4], operation)
    elif operation == "pilot_hardware_receipt":
        pilot_hardware_receipt(sys.argv[3], sys.argv[4])
    elif operation == "retry_existing_face":
        retry_existing_face(sys.argv[3])
    elif operation in {"prepare", "verify"}:
        check(operation, json.loads(Path(sys.argv[2]).read_text(encoding="utf-8")))
    else:
        raise RuntimeError("Unsupported photo configuration operation.")
except RuntimeError as error:
    raise SystemExit(str(error)) from None
except Exception as error:
    if "operation" in globals() and operation in {"pilot_plan_diagnosis", "pilot_plan_repair"}:
        import traceback
        print(json.dumps({"pilot_probe_error_location": [str(frame.name) + ":" + str(frame.lineno)
                        for frame in traceback.extract_tb(error.__traceback__) if frame.filename == "<stdin>"]}))
    raise SystemExit(f"Photo configuration check failed ({type(error).__name__}).") from None
