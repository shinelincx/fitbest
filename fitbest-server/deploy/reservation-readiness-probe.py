import json
import subprocess
import sys
from datetime import datetime, timezone


def output(*args, **options):
    return subprocess.check_output(args, stderr=subprocess.PIPE, universal_newlines=True, **options).strip()


def service(project, name):
    result = output("docker", "ps", "-q", "--filter", f"label=com.docker.compose.project={project}",
                    "--filter", f"label=com.docker.compose.service={name}").split()
    if len(result) != 1:
        raise RuntimeError("Expected one active container")
    return result[0]


import base64
def application_credentials(server, postgres):
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    entries = json.loads(output("docker", "inspect", "--format", "{{json .Config.Env}}", server))
    runtime = dict(line.split("=", 1) for line in entries if "=" in line)
    sql = "SELECT encode(credentials,'hex') FROM door_access_application WHERE id=1 AND enabled"
    sealed = bytes.fromhex(output(
        "docker", "exec", postgres, "sh", "-c",
        'exec psql -XAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$1"',
        "door-photo", sql,
    ).strip())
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


def ownership(project, account):
    postgres = service(project, "postgres")
    runner = 'exec psql -qXAt -v ON_ERROR_STOP=1 -v "account=$1" -v "person=$2" -v "job=$3" -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
    def query(sql, person="-", job="-"):
        result = output("docker","exec","-i",postgres,"sh","-c",runner,"ownership-probe",account,person,job,
                        input="BEGIN READ ONLY;\n" + sql + "\nROLLBACK;")
        return json.loads(result)
    subject = query("""
        SELECT json_build_object('user',u.id,'phone',i.identifier,'team',t.auth_team_no,
           'department',t.department_no,'org',s.org_id)
        FROM users u JOIN user_identities i ON i.user_id=u.id AND i.type='phone' AND i.verified_at IS NOT NULL
        JOIN store_reservations b ON b.user_id=u.id JOIN gyms s ON s.id=b.gym_id
        JOIN door_access_teams t ON t.org_id=s.org_id AND t.enabled
        WHERE lower(trim(u.nickname))=lower(:'account') AND u.status='active'
        ORDER BY b.created_at DESC LIMIT 1;
    """)
    app = application_credentials(service(project,"fitbest-server"),postgres)
    read = vendor_client(app)
    vendor = read("/team/v1/person/page", {"departNo": subject["department"], "phone": subject["phone"], "page": 1, "size": 20})
    people = vendor.get("data")
    print(json.dumps({"vendor_code":vendor.get("code"),"matches":len(people) if isinstance(people,list) else None,
                     "more_results":vendor.get("count",0)>20},ensure_ascii=False))
    if vendor.get("code") != 0 or not isinstance(people,list):
        return
    for person in people[:5]:
        person_no = str(person.get("personNo",""))
        job = str(person.get("jobNumber",""))
        details = query("""
            WITH latest AS (
                SELECT s.org_id,t.auth_team_no FROM users u JOIN store_reservations b ON b.user_id=u.id
                JOIN gyms s ON s.id=b.gym_id JOIN door_access_teams t ON t.org_id=s.org_id
                WHERE u.status='active' AND lower(trim(u.nickname))=lower(:'account')
                ORDER BY b.created_at DESC LIMIT 1
            ), mapped AS (
                SELECT u.id,u.status,m.face_id,m.card_id,m.remote_face_id,m.remote_card_id
                FROM latest l JOIN door_access_members m ON m.remote_team=l.auth_team_no AND m.remote_person=:'person'
                JOIN users u ON u.id=m.user_id
            ), job_owner AS (
                SELECT id,status FROM users WHERE replace(id::text,'-','')=:'job'
            )
            SELECT json_build_object('job_owners', (SELECT json_agg(status) FROM job_owner),
                'mapped_users',(SELECT json_agg(status) FROM mapped),
                'same_job_as_mapping', EXISTS(SELECT 1 FROM job_owner j JOIN mapped m ON m.id=j.id),
                'mapped_has_credentials', EXISTS(SELECT 1 FROM mapped WHERE face_id IS NOT NULL OR card_id IS NOT NULL
                    OR remote_face_id IS NOT NULL OR remote_card_id IS NOT NULL),
                'mapped_live_grants', (SELECT count(*) FROM door_access_grants g JOIN mapped m ON m.id=g.user_id
                    JOIN gyms s ON s.id=g.gym_id JOIN latest l ON l.org_id=s.org_id
                    WHERE g.allowed OR g.effective_allowed OR g.state='revoking'));
        """, person_no, job)
        creds = read("/team/v1/person/listIdentifications", {"personNo":person_no})
        print(json.dumps({"phone_exact":person.get("phone")==subject["phone"],
            "phone_field_present":bool(person.get("phone")),"vendor_job_matches_current":job==subject["user"].replace("-",""),
            "vendor_credential_code":creds.get("code"),
            "vendor_credentials":len(creds["data"]) if isinstance(creds.get("data"),list) else None,**details},
            ensure_ascii=False))


project, account, *operations = sys.argv[1:]
if operations in (["plan-probe"], ["prepare-confirmed-slots"]):
    import hashlib
    import time
    from uuid import UUID

    prepare = operations == ["prepare-confirmed-slots"]
    if prepare and account.lower() != "shine888":
        raise RuntimeError("Account is outside the approved repair")
    postgres = service(project,"postgres")
    sql = """
        BEGIN READ ONLY;
        SELECT json_agg(json_build_object('team',t.auth_team_no,'opens',to_char(b.opens_at AT TIME ZONE b.timezone,'YYYY-MM-DD"T"HH24:MI'),
            'ends',to_char(b.ends_at AT TIME ZONE b.timezone,'YYYY-MM-DD"T"HH24:MI'),
            'prepare', b.timezone='Asia/Shanghai' AND b.opens_at>now()+interval '5 minutes' AND b.entered_at IS NULL
                AND g.state='failed' AND g.allowed AND g.failure='海康接口错误 400029'
                AND g.batch_no IS NULL AND g.remote_group IS NULL AND g.reservation_plan_id IS NULL
                AND g.next_attempt>now()+interval '90 seconds' AND m.remote_person IS NOT NULL
                AND m.face_id IS NOT NULL AND m.face_id=m.remote_face_id AND m.remote_face_key IS NOT NULL))
        FROM store_reservations b JOIN users u ON u.id=b.user_id JOIN gyms s ON s.id=b.gym_id
        JOIN door_access_teams t ON t.org_id=s.org_id AND t.enabled
        JOIN door_access_grants g ON g.reservation_id=b.id
        JOIN door_access_members m ON m.org_id=s.org_id AND m.user_id=u.id AND m.remote_team=t.auth_team_no
        WHERE lower(trim(u.nickname))=lower(:'account') AND u.status='active' AND s.name='厦门'
           AND b.starts_at IN ('2026-12-07 12:00:00+08','2026-12-07 14:00:00+08') AND b.state='confirmed';
        ROLLBACK;
    """
    target = json.loads(output("docker","exec","-i",postgres,"sh","-c",
        'exec psql -qXAt -v ON_ERROR_STOP=1 -v "account=$1" -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
        "plan-probe",account,input=sql))
    read = vendor_client(application_credentials(service(project,"fitbest-server"),postgres))
    def request(path, body, method="GET"):
        time.sleep(3)
        return read(path,body,method)

    names = {}
    for slot in target or []:
        seed="|".join(slot[k] for k in ("team","opens","ends")).encode()
        names[slot["opens"]]="FB-R-"+UUID(bytes=hashlib.md5(seed).digest(),version=3).hex[:20]
    resources = {}
    for kind, path, field in (("plan","/time/v1/plan/list","timePlanName"),
                              ("holiday","/time/v1/plan/holiday/group/list","holidayGroupName")):
        response=request(path,{})
        rows=response.get("data")
        resources[kind]={slot:[row for row in rows if row.get(field)==name] for slot,name in names.items()} if response.get("code")==0 and isinstance(rows,list) else None
        counts={slot:len(matches) for slot,matches in resources[kind].items()} if resources[kind] is not None else None
        print(json.dumps({"resource":kind,"code":response.get("code"),"target_matches":counts}))
    if prepare:
        if any(value is None for value in resources.values()) or not target:
            raise RuntimeError("Plan and holiday inventories must both be readable")
        prepared=[]
        for slot in sorted(target,key=lambda row: row["opens"]):
            starts,ends=slot["opens"],slot["ends"]
            if not slot["prepare"] or starts[:10]!=ends[:10] or resources["plan"][starts]:
                continue
            holidays=resources["holiday"][starts]
            if len(holidays)!=1 or not str(holidays[0].get("id","")).isdigit():
                raise RuntimeError("Expected exactly one matching holiday")
            holiday_id=str(holidays[0]["id"])
            def matches_window(record):
                days=record.get("holidayList") if isinstance(record,dict) else None
                if not isinstance(days,list) or len(days)!=1:
                    return False
                day=days[0]
                periods=day.get("periodList")
                return (day.get("holidayStartDate")==day.get("holidayEndDate")==starts[:10]
                    and isinstance(periods,list) and len(periods)==1
                    and periods[0].get("startTime") in (starts[11:],starts[11:]+":00")
                    and periods[0].get("endTime") in (ends[11:],ends[11:]+":00"))

            holiday=request("/time/v1/plan/holiday/group/detail",{"id":holiday_id,"showDetail":"true"})
            details=holiday.get("data")
            if isinstance(details,list) and len(details)==1:
                details=details[0]
            if holiday.get("code")!=0 or not matches_window(details) or details.get("holidayGroupName")!=names[starts]:
                raise RuntimeError("Holiday did not match the exact original reservation window")
            reply=request("/time/v1/plan/add",{
                "timePlanName":names[starts],"timePlanDesc":"Fitbest booking","timePlanHolidayGroupId":int(holiday_id),
                "timePlanWorkdayDTOList":[{"weekday":day,"periodList":[]} for day in range(1,8)]},"POST")
            plan_id=str(reply.get("data",""))
            print(json.dumps({"slot":starts,"plan_add_code":reply.get("code")}))
            if reply.get("code")!=0 or not plan_id.isdigit():
                continue
            proof=request("/time/v1/plan/detail",{"id":plan_id,"showDetail":"true"})
            actual=proof.get("data")
            weekdays=actual.get("timePlanWorkdayVOList") if isinstance(actual,dict) else None
            if (proof.get("code")!=0 or not isinstance(weekdays,list) or len(weekdays)!=7
                    or any(day.get("periodList")!=[] for day in weekdays) or actual.get("isDefault")!=0
                    or actual.get("timePlanName")!=names[starts] or not matches_window(actual.get("timePlanHolidayGroupVO"))):
                raise RuntimeError("Created plan did not yet yield exact-window proof")
            prepared.append(starts)
            print(json.dumps({"slot":starts,"plan_exact_readback":True}))
        for index,starts in enumerate(prepared):
            retry = """
                WITH resumed AS (
                    UPDATE door_access_grants g SET next_attempt=LEAST(g.next_attempt,now()+make_interval(secs=>:'delay'::int))
                    FROM store_reservations b JOIN users u ON u.id=b.user_id JOIN gyms s ON s.id=b.gym_id
                    WHERE g.reservation_id=b.id AND lower(trim(u.nickname))=lower(:'account') AND u.status='active'
                      AND s.name='厦门' AND b.timezone='Asia/Shanghai' AND b.opens_at=:'opens'::timestamp AT TIME ZONE b.timezone
                      AND b.starts_at IN ('2026-12-07 12:00:00+08','2026-12-07 14:00:00+08')
                      AND b.opens_at>now()+interval '3 minutes' AND b.state='confirmed' AND b.entered_at IS NULL
                      AND g.allowed AND g.state='failed' AND g.failure='海康接口错误 400029'
                    RETURNING 1
                ) SELECT count(*) FROM resumed;
            """
            response=output("docker","exec","-i",postgres,"sh","-c",
                'exec psql -qXAt -v ON_ERROR_STOP=1 -v "account=$1" -v "opens=$2" -v "delay=$3" -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
                "slot-retry",account,starts,str(30+index*100),input=retry)
            print(json.dumps({"slot":starts,"worker_retry_queued":int(response)}))
    raise SystemExit
if operations == ["ownership"]:
    ownership(project, account)
    raise SystemExit
revision = output("docker", "inspect", "--format", '{{index .Config.Labels "org.opencontainers.image.revision"}}',
                  service(project, "fitbest-server"))
sql = """
BEGIN READ ONLY;
WITH target AS (
    SELECT id FROM users WHERE lower(trim(nickname))=lower(:'account') AND status='active'
), bookings AS (
    SELECT b.*, s.name AS gym, s.org_id, d.enabled AS device_enabled, d.managed AS device_managed
    FROM store_reservations b JOIN target u ON b.user_id=u.id
    JOIN gyms s ON s.id=b.gym_id JOIN door_access_devices d ON d.id=b.device_id
    WHERE b.starts_at >= now()-interval '14 days'
    ORDER BY (to_char(b.starts_at AT TIME ZONE b.timezone,'HH24:MI')='10:00') DESC, b.created_at DESC
    LIMIT 12
)
SELECT json_build_object('matches',(SELECT count(*) FROM target), 'bookings', COALESCE(json_agg(json_build_object(
    'gym',b.gym,'timezone',b.timezone,'starts_local',b.starts_at AT TIME ZONE b.timezone,
    'ends_local',b.ends_at AT TIME ZONE b.timezone,'created_local',b.created_at AT TIME ZONE b.timezone,
    'entered',b.entered_at IS NOT NULL,'booking',b.state,'in_window',now()>=b.opens_at AND now()<b.ends_at,
    'future',now()<b.opens_at,'door_state',g.state,'allowed',g.allowed,'effective_allowed',g.effective_allowed,
    'face_state',g.face_state,'card_state',g.card_state,'has_face',m.face_id IS NOT NULL,'has_card',m.card_id IS NOT NULL,
    'has_remote_person',m.remote_person IS NOT NULL,
    'verified_phone',EXISTS(SELECT 1 FROM user_identities i WHERE i.user_id=b.user_id AND i.type='phone' AND i.verified_at IS NOT NULL),
    'remote_face_current',m.face_id IS NOT NULL AND m.face_id=m.remote_face_id,
    'remote_card_current',m.card_id IS NOT NULL AND m.card_id=m.remote_card_id,
    'batch',g.batch_no IS NOT NULL,'group',g.remote_group IS NOT NULL,'plan',g.reservation_plan_id IS NOT NULL,
    'attempts',g.attempts,'last_request',g.attempted_at AT TIME ZONE b.timezone,
    'next_attempt',g.next_attempt AT TIME ZONE b.timezone,'notified',b.notified_at AT TIME ZONE b.timezone,
    'failure',COALESCE(substring(g.failure FROM '海康接口错误 ([0-9]{4,9})'),
        CASE WHEN g.failure IN ('海康尚未准备好可用预约凭证','部分凭证未获设备确认','海康无待下发任务，尚无对应设备确认',
            '设备尚未确认撤销','海康团队映射已变更，需先处理历史授权','门店设备映射已变更，需先处理历史授权',
            '门禁账号映射不存在','请选择已配置且启用的门禁设备','用户尚未绑定已验证手机号','海康已存在该手机号，需核对人员归属',
            '海康人员与账号的已验证手机号不匹配','该人员已有海康凭证，需先核对现有授权及迁移范围',
            '海康人员查询格式异常','海康凭证查询格式异常','待下发的人脸原图已清理，请重新采集',
            '海康人员已绑定其他人脸，需先核对归属','海康凭证尚未返回可核对的记录',
            '未配置门禁照片的 HTTPS 站点','无法签发门禁照片访问凭据','门禁照片加解密失败',
            '海康接口连接或加解密失败','海康访问凭证格式异常','海康返回的标识无效','海康返回的凭证或配置编号无效',
            '请在海康应用配置中填写海康应用编号（appNo）','请先校验并启用内部自建应用所属的海康团队','海康应用配置未完成')
             THEN g.failure WHEN g.failure IS NOT NULL THEN 'other' END),
    'device_enabled',b.device_enabled,'device_managed',b.device_managed,
    'app_enabled',a.enabled,'team_enabled',t.enabled,'device_check_app_current',c.app_revision=a.revision,
    'notification_titles',(SELECT json_agg(n.title ORDER BY n.created_at) FROM notifications n
      WHERE n.user_id=b.user_id AND n.type='store_reservation'
        AND n.link='/profile/store-reservations?reservation=' || b.id::text)
)), '[]'::json))
FROM bookings b LEFT JOIN door_access_grants g ON g.reservation_id=b.id
LEFT JOIN door_access_members m ON m.user_id=b.user_id AND m.org_id=b.org_id
LEFT JOIN door_access_application a ON a.id=1 LEFT JOIN door_access_teams t ON t.org_id=b.org_id
LEFT JOIN store_reservation_device_checks c ON c.device_id=b.device_id;
ROLLBACK;
"""
try:
    report = json.loads(output("docker","exec","-i",service(project,"postgres"),"sh","-c",
        'exec psql -qXAt -v ON_ERROR_STOP=1 -v "account=$1" -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
        "reservation-probe",account,input=sql))
except subprocess.CalledProcessError as error:
    print("Read-only query failed:", error.stderr[:400])
    raise SystemExit(1)
print(json.dumps({"time_utc": datetime.now(timezone.utc).isoformat(), "revision": revision, **report},ensure_ascii=False))
