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
if operations == ["reconcile-authorized-groups"]:
    import hashlib
    import time
    from uuid import UUID

    if account.lower() != "shine888":
        raise RuntimeError("Account is outside the approved repair")
    postgres=service(project,"postgres")
    app=application_credentials(service(project,"fitbest-server"),postgres)
    if not app.get("appNo"):
        raise RuntimeError("Missing application number")
    vendor=vendor_client(app)

    def request(path, params, method="GET"):
        time.sleep(2)
        reply=vendor(path,params,method)
        if reply.get("code")!=0:
            print(json.dumps({"provider_step":path,"code":reply.get("code")}))
            raise RuntimeError("Vendor temporarily refused the operation")
        return reply

    select = """
        SELECT COALESCE((SELECT json_build_object('id',g.id,'plan',g.reservation_plan_id,'person',m.remote_person,
          'team',d.auth_team_no,'door',d.serial || '-' || points.door_no,
          'opens',to_char(b.opens_at AT TIME ZONE b.timezone,'YYYY-MM-DD"T"HH24:MI'),
          'ends',to_char(b.ends_at AT TIME ZONE b.timezone,'YYYY-MM-DD"T"HH24:MI'))
        FROM store_reservations b JOIN users u ON u.id=b.user_id JOIN gyms s ON s.id=b.gym_id
        JOIN door_access_grants g ON g.reservation_id=b.id
        JOIN door_access_devices d ON d.id=b.device_id AND d.gym_id=s.id AND d.org_id=s.org_id AND d.enabled AND d.managed
        JOIN door_access_teams t ON t.org_id=s.org_id AND t.auth_team_no=d.auth_team_no AND t.enabled
        JOIN door_access_members m ON m.org_id=s.org_id AND m.user_id=u.id AND m.remote_team=d.auth_team_no
        JOIN LATERAL (SELECT min(p.door_no) AS door_no FROM door_access_points p WHERE p.device_id=d.id AND p.enabled
                      HAVING count(*)=1) points ON true
        WHERE lower(trim(u.nickname))=lower(:'account') AND u.status='active' AND s.name='厦门'
          AND b.starts_at=:'start_at'::timestamptz AND b.timezone='Asia/Shanghai'
          AND b.opens_at>now()+interval '3 minutes' AND b.state='confirmed' AND b.entered_at IS NULL
          AND g.allowed AND g.state='failed' AND g.failure='海康接口错误 400029'
          AND g.reservation_plan_id IS NOT NULL AND g.remote_group IS NULL AND g.batch_no IS NULL
          AND m.remote_person IS NOT NULL AND m.face_id=m.remote_face_id AND m.remote_face_key IS NOT NULL
        FOR UPDATE OF b,g,m SKIP LOCKED), 'null'::json);
    """
    for index,hour in enumerate((12,14)):
        session=subprocess.Popen(("docker","exec","-i",postgres,"sh","-c",
            'exec psql -qXAt -v ON_ERROR_STOP=1 -v "account=$1" -v "start_at=$2" -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
            "group-recovery",account,"2026-12-07 {}:00:00+08".format(hour)),
            universal_newlines=True,stdin=subprocess.PIPE,stdout=subprocess.PIPE)
        try:
            def send(statement):
                session.stdin.write(statement+"\n")
                session.stdin.flush()

            send("BEGIN; SET LOCAL idle_in_transaction_session_timeout='60s'; "
                 "SELECT pg_try_advisory_xact_lock(1161943120);")
            if session.stdout.readline().strip()!="t":
                print(json.dumps({"slot_hour":hour,"worker_busy":True}))
                continue
            send(select)
            row=json.loads(session.stdout.readline())
            if not row:
                print(json.dumps({"slot_hour":hour,"already_progressed_or_unavailable":True}))
                continue
            day=row["opens"][:10]
            seed="|".join(row[k] for k in ("team","opens","ends")).encode()
            plan_name="FB-R-"+UUID(bytes=hashlib.md5(seed).digest(),version=3).hex[:20]
            plan=request("/time/v1/plan/detail",{"id":row["plan"],"showDetail":"true"}).get("data") or {}
            weekdays=plan.get("timePlanWorkdayVOList")
            dates=(plan.get("timePlanHolidayGroupVO") or {}).get("holidayList")
            action=dates[0] if isinstance(dates,list) and len(dates)==1 else {}
            periods=action.get("periodList")
            if (plan.get("timePlanName")!=plan_name or plan.get("isDefault")!=0 or not isinstance(weekdays,list)
                or len(weekdays)!=7 or any(item.get("periodList")!=[] for item in weekdays)
                or day!=row["ends"][:10] or action.get("holidayStartDate")!=day or action.get("holidayEndDate")!=day
                or not isinstance(periods,list) or len(periods)!=1
                or periods[0].get("startTime") not in (row["opens"][11:],row["opens"][11:]+":00")
                or periods[0].get("endTime") not in (row["ends"][11:],row["ends"][11:]+":00")):
                raise RuntimeError("The saved plan did not exactly match the reservation")
            name="FB"+row["id"].replace("-","")[:16]
            description="Fitbest "+row["id"]
            matches=[]
            for page in range(1,6):
                reply=request("/issue/v1/authorityConfig/page",{"page":page,"size":50,"appNo":app["appNo"]})
                groups=reply.get("data")
                if not isinstance(groups,list):
                    raise RuntimeError("Unexpected vendor group response")
                matches.extend(group for group in groups if group.get("configName")==name and group.get("configDesc")==description)
                if len(groups)<50 or page*50>=reply.get("count",float("inf")):
                    break
            else:
                raise RuntimeError("Too many existing groups to establish a safe unique inventory")
            if len(matches)>1:
                raise RuntimeError("Multiple groups matched the exact reservation")
            group_id=str(matches[0]["id"]) if matches else str(request("/issue/v1/authorityConfig/add",{
                "configName":name,"configDesc":description,"selectSubjectType":1,"timePlanId":int(row["plan"]),
                "persons":[{"type":1,"id":row["person"]}],"devices":[{"type":1,"id":row["door"]}]
            },"POST").get("data"))
            if not group_id.isdigit():
                raise RuntimeError("Vendor group ID was not numeric")
            group=request("/issue/v1/authorityConfig/detail",{"id":group_id}).get("data") or {}
            people=group.get("personResponseVOList") or []
            devices=group.get("deviceResponseVOList") or []
            if (str(group.get("timePlanId"))!=str(row["plan"]) or len(people)!=1
                or row["person"] not in (people[0].get("personNo"),people[0].get("subjectNo"))
                or len(devices)!=1 or devices[0].get("deviceSerial")!=row["door"]
                or group.get("configName")!=name):
                raise RuntimeError("Vendor did not confirm the exact person, entry door and plan")
            grant=str(UUID(row["id"]))
            delay=25+index*100
            send("WITH changed AS (UPDATE door_access_grants SET remote_group='{}',next_attempt=now()+"
                 "make_interval(secs=>{}) WHERE id='{}'::uuid AND allowed AND remote_group IS NULL "
                 "RETURNING 1) SELECT count(*) FROM changed;".format(group_id,delay,grant))
            updated=session.stdout.readline().strip()
            if updated!="1":
                raise RuntimeError("The transaction did not attach the verified group")
            send("COMMIT; SELECT 1;")
            if session.stdout.readline().strip()!="1":
                raise RuntimeError("Could not confirm the local commit")
            print(json.dumps({"slot_hour":hour,"verified_group_attached":True,"normal_worker_resumed":True}))
        except RuntimeError as error:
            print(json.dumps({"slot_hour":hour,"result":str(error)}))
        finally:
            session.stdin.close()
            session.wait(timeout=8)
    raise SystemExit
if operations == ["resume-plan-ready"]:
    if account.lower() != "shine888":
        raise RuntimeError("Account is outside the approved repair")
    sql = """
        WITH resumed AS (
            UPDATE door_access_grants g SET next_attempt=LEAST(g.next_attempt,now()+v.delay)
            FROM (VALUES ('2026-12-07 12:00:00+08'::timestamptz,interval '50 seconds'),
                         ('2026-12-07 14:00:00+08'::timestamptz,interval '3 minutes')) v(start_at,delay),
                 store_reservations b JOIN users u ON u.id=b.user_id JOIN gyms s ON s.id=b.gym_id
                 JOIN door_access_members m ON m.user_id=u.id AND m.org_id=s.org_id
            WHERE g.reservation_id=b.id AND b.starts_at=v.start_at AND lower(trim(u.nickname))=lower(:'account')
              AND u.status='active' AND s.name='厦门' AND b.state='confirmed' AND b.entered_at IS NULL
              AND b.ends_at>now() AND g.allowed AND g.state='failed' AND g.failure='海康接口错误 400029'
              AND g.reservation_plan_id IS NOT NULL AND g.batch_no IS NULL
              AND m.remote_person IS NOT NULL AND m.face_id=m.remote_face_id AND m.remote_face_key IS NOT NULL
            RETURNING b.starts_at AT TIME ZONE b.timezone AS slot,g.remote_group IS NOT NULL AS group_present,
                      g.next_attempt AT TIME ZONE b.timezone AS scheduled
        ) SELECT COALESCE(json_agg(resumed),'[]') FROM resumed;
    """
    response = output("docker","exec","-i",service(project,"postgres"),"sh","-c",
        'exec psql -qXAt -v ON_ERROR_STOP=1 -v "account=$1" -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
        "reservation-retry",account,input=sql)
    print(json.dumps({"resumed_verified_plan_rows":json.loads(response)}))
    raise SystemExit
if operations == ["plan-probe"]:
    import hashlib
    import time
    from uuid import UUID

    postgres = service(project,"postgres")
    sql = """
        BEGIN READ ONLY;
        SELECT json_agg(json_build_object('team',t.auth_team_no,'opens',to_char(b.opens_at AT TIME ZONE b.timezone,'YYYY-MM-DD"T"HH24:MI'),
            'ends',to_char(b.ends_at AT TIME ZONE b.timezone,'YYYY-MM-DD"T"HH24:MI')))
        FROM store_reservations b JOIN users u ON u.id=b.user_id JOIN gyms s ON s.id=b.gym_id
        JOIN door_access_teams t ON t.org_id=s.org_id AND t.enabled
        WHERE lower(trim(u.nickname))=lower(:'account') AND u.status='active' AND s.name='厦门'
           AND b.starts_at IN ('2026-12-07 12:00:00+08','2026-12-07 14:00:00+08') AND b.state='confirmed';
        ROLLBACK;
    """
    target = json.loads(output("docker","exec","-i",postgres,"sh","-c",
        'exec psql -qXAt -v ON_ERROR_STOP=1 -v "account=$1" -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
        "plan-probe",account,input=sql))
    read = vendor_client(application_credentials(service(project,"fitbest-server"),postgres))
    for kind, path, field in (("plan","/time/v1/plan/list","timePlanName"),
                              ("holiday","/time/v1/plan/holiday/group/list","holidayGroupName")):
        response=read(path,{})
        rows=response.get("data")
        report={}
        for slot in target or []:
            seed="|".join(slot[k] for k in ("team","opens","ends")).encode()
            fingerprint=UUID(bytes=hashlib.md5(seed).digest(),version=3).hex[:20]
            report[slot["opens"]]=sum(row.get(field)=="FB-R-"+fingerprint for row in rows) if isinstance(rows,list) else None
        print(json.dumps({"resource":kind,"code":response.get("code"),"target_matches":report}))
        time.sleep(2)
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
