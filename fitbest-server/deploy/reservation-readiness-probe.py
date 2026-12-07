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


project, account = sys.argv[1:]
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
