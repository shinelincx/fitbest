---
type: topic
updated: 2026-12-29
sources:
  - "[[raw/S01-系统设计方案]]"
  - "[[raw/S02-服务端与契约]]"
  - "[[raw/S03-客户端实现]]"
  - "[[raw/S04-训练同步实现与测试]]"
  - "[[raw/S06-构建与部署]]"
  - "[[raw/S08-Fitbest 用户端功能测试依据]]"
  - "[[raw/S19-CM 体测接入需求与基线]]"
---

# API 与账户

## CM 秤端补录个人档案

**2026-12-03 · 实施前确认。** Issue #18 要求用户在秤屏确认后补齐本人 FitBest 个人主档案的性别、完整生日或身高。计划新增 `PATCH /api/v1/integrations/lefu-cm/member-profile`，沿用设备密钥、已领取的 CM 扫码会话和有效的设备成员绑定。补录复用手机修改档案时使用的用户行锁。提交相同值可重试，有不同已有值时整笔冲突。仅实际缺失的字段可补录，只有出生年时可以补同年的完整生日。沿用现有 `missingFields`，新增 `fillableFields` 并复用原 `cmUid`。 [GitHub Issue #18](https://github.com/shinelincx/fitbest/issues/18) · [[wiki/来源/S19 摘要]]

**实施口径。** 业务日沿用 `Asia/Shanghai`，按完整日期算 10–99 周岁。身高范围 90–220 cm，沿用个人档案最多一位有效小数的精度。返回最新主档案，秤端复验后继续原测量会话。旧档案保留，补录部分字段或资料仍无法通过秤端校验时可沿用仅保存体重流程。现有数据库已具备所需字段。 [业务时间工具](../../../../fitbest-server/src/main/java/com/ifitbest/server/common/util/Times.java) · [手机档案更新](../../../../fitbest-server/src/main/java/com/ifitbest/server/module/user/UsersService.java)

**验收范围。** 用隔离 PostgreSQL 和 Redis 运行完整扫码、绑定、补录、手机档案读回、并发写入和重试。

### 秤端补录接口联调

秤端完成扫码领取和 [[wiki/主题/API与账户#CM 体测接口联调|成员绑定]] 后，依据 `fillableFields` 展示补录项。用户确认「保存到 FitBest 并继续体测」后，向 `PATCH /api/v1/integrations/lefu-cm/member-profile` 发送请求。使用本次扫码领取的 access token 和已注册设备的密钥。下面为合成请求，示例仅补生日和身高。 [服务端路由](../../../../fitbest-server/src/main/java/com/ifitbest/server/module/cm/CmRecordsController.java)

```http
PATCH /api/v1/integrations/lefu-cm/member-profile
Authorization: Bearer <本次扫码领取的 access token>
X-Fitbest-CM-Key: <已登记设备密钥>
Content-Type: application/json

{
  "deviceSn": "CM-QA-001",
  "scanId": "fedcba9876543210fedcba9876543210",
  "birthDate": "1996-06-15",
  "heightCm": 174.5
}
```

| 字段 | 约定 |
| --- | --- |
| `deviceSn` | 必填字符串，与扫码会话绑定的设备 SN 一致。 |
| `scanId` | 必填字符串，32 位小写十六进制，与扫码会话一致。 |
| `sex` | 可选整数，`0` 女，`1` 男。 |
| `birthDate` | 可选字符串，有效的 `YYYY-MM-DD`。使用上海业务日按完整年月日计算周岁，支持 10–99 岁（含边界）。保存时同步出生年。 |
| `heightCm` | 可选 JSON 数值，90–220 cm（含边界），去掉末尾零后最多一位小数。 |

三个补录字段至少提供一个。省略的字段跳过。显式 `null`、空字符串、未知字段、错误类型和重复键返回参数错误。写入的用户和设备成员由服务端定位。 [请求校验和冲突规则](../../../../fitbest-server/src/main/java/com/ifitbest/server/module/cm/CmProfilePatch.java)

成功为 HTTP 200，响应头包含 `Cache-Control: no-store`。裸 JSON 示例中的 `sex` 为用户原有档案值。成员绑定和补录响应使用相同结构。

```json
{
  "fitbestUserId": "c05a602a-bcae-4c92-8b29-772ae2ca61b2",
  "cmUid": "be901fca-035b-4ba1-9af1-d57207443e04",
  "nickname": "联调示例用户",
  "sex": 1,
  "birthDate": "1996-06-15",
  "heightCm": 174.5,
  "avatarUrl": null,
  "missingFields": [],
  "fillableFields": []
}
```

`missingFields` 继续反映绑定响应中缺失的测量资料。`fillableFields` 只列出主档案中的空项。已选择 `gender=other` 时，`sex` 仍可出现在 `missingFields`，秤端略过该补录项。手机端已有超出 CM 范围的数值时保留原值，并由秤端决定能否进行完整体测。调用成功后，检查返回的本人、原 `cmUid` 与测量必需字段。仍有缺项或资料超出秤端范围时，可到手机核对或选择仅保存体重。 [共享绑定响应](../../../../fitbest-server/src/main/java/com/ifitbest/server/module/cm/CmMeasurements.java)

| HTTP | 响应与秤端处理 |
| --- | --- |
| 400 | 参数不合规，显示 `message` 并保留表单。非 JSON 请求类型返回 415。 |
| 401 | access token、用户或会话不可用，重新扫码。停用设备同时撤销会话时，已撤销的会话返回 401。 |
| 402 | 设备未登记或尚未完成注册，按既有注册流程处理。 |
| 403 | 缺少 CM 会话、密钥错误、设备停用、设备和扫码会话不匹配或设备成员未绑定，核对设备或重新授权。 |
| 409 | 已有不同值或完整生日与已有出生年冲突，本次整笔未写入。重新请求 `member-binding` 取得最新值。 |

错误体使用 `{"code":409,"message":"heightCm 已填写，请在手机端核对"}` 的格式。秤端在请求超时后可使用同一有效会话提交相同内容。二维码出码时的有效期仅用于领取，领取后由 access token 和扫码会话有效期决定是否可保存。业务处理日志可凭响应的 `X-Request-Id` 查询状态码。

### 秤端补录实施与验收

**2026-12-03 · 本地实施通过。** 服务端复用设备和扫码会话校验，按设备、用户、会话顺序加锁。设备成员专属校验要求已有有效绑定。补录和手机编辑使用同一用户行锁，共用主档案数据结构，沿用现有数据库结构。兼容 Issue #14 的旧绑定字段。 [服务端实现](../../../../fitbest-server/src/main/java/com/ifitbest/server/module/cm/CmMeasurements.java) · [扫码授权允许列表](../../../../fitbest-server/src/main/java/com/ifitbest/server/common/auth/UserAuthInterceptor.java)

**接口测试通过。** 在 PostgreSQL 16 与 Redis 7 上通过 7 项 CM 体测测试和 8 项原有设备扫码测试。验证三类单缺项、多缺项部分更新、手机档案读取、原 `cmUid` 上报完整体测、年龄与身高边界、坏输入、旧出生年和旧档案保护、设备与会话授权、过期和撤销、手机先持锁写入，以及冲突整笔回滚。以丢弃首次成功响应模拟客户端失去响应，确认同值重试成功且档案更新时间不变。 [CM 体测集成测试](../../../../fitbest-server/src/test/java/com/ifitbest/server/module/cm/CmPostgresTest.java) · [设备扫码集成测试](../../../../fitbest-server/src/test/java/com/ifitbest/server/module/auth/DeviceLoginPostgresTest.java)

**服务端回归通过。** `mvn -B -q verify` 共 118 项通过，7 项按配套环境条件跳过，涉及真实 OSS、MQTT、浏览器队列和静态站点。首次运行中训练同步未连接到本机 Redis，预约通知的一条时间戳断言失败。基线独立复查该时间戳断言通过，配置 `REDIS_URL` 后全量复跑零失败。

**本机联调环境。** 基础地址为 `http://127.0.0.1:18018`，使用独立本地数据库与缓存。健康检查 `UP`，验证 OpenAPI 包含补录请求、设备密钥和扫码 Bearer、共享绑定响应及 `fillableFields`。匿名 PATCH 返回原生 HTTP 401。 [本机 OpenAPI](http://127.0.0.1:18018/v3/api-docs)

**待验收。** 实际秤屏测量准备页与真机网络超时重试待现场联调。本地验收已覆盖相关后端响应和同一 UID 上报。

### 秤端补录生产发布

**2026-12-03 · 已授权发布。** 用户要求推送并部署 Issue #18。沿用 `main` 的 GitHub Actions 流程完成构建、镜像发布和生产部署。发布前远端主线为 `025f93f0`，该提交上次流水线停在 Java 环境准备，生产仍运行前一次成功交付的版本。已从公网核对健康 `UP`、已发布成员绑定和待发布补录路由。部署后核对部署版本、健康、两个接口的 OpenAPI 和匿名授权拦截。 [前一次生产部署](https://github.com/shinelincx/fitbest/actions/runs/47245091984) · [主线环境准备中断](https://github.com/shinelincx/fitbest/actions/runs/47247016007) · [[wiki/主题/构建发布与部署#CI 与发布]]

**已部署并通过公网复验。** 太平洋时间 2026-12-03 18:26:15，流水线确认生产服务和 Web 镜像已切换到 `13943dc1`，其中包含主线已有的 HYROX 提交 `025f93f0`。18:26:32，生产健康为 `UP`。在线 OpenAPI 列出补录 PATCH、必需设备密钥和用户 Bearer，以及成员绑定和档案补录共有的 `cmUid`、`missingFields` 与 `fillableFields`。匿名访问两条路由均收到原生 HTTP 401。真实设备扫码写入、秤屏继续体测和现场网络超时重试待真机联调。 [生产部署任务](https://github.com/shinelincx/fitbest/actions/runs/47249109477/job/144763816431) · [生产 OpenAPI](https://cloud.thinkfiter.com/v3/api-docs) · [[raw/S19-CM 体测接入需求与基线#2026-12-03 · 秤端补录生产结果]]

## CM 手机扫码导入体测报告

当前三端契约及服务端发布进度见 [[wiki/主题/API与账户#Issue 35 服务端协议扩展]]。

**2026-12-04 · 后端实施范围。** Issue #35 的写入入口为 `POST /api/v1/me/body-measurements/import`。用户在手机确认后，将秤上访客或普通本地用户的签名报告导入当前账号。共用历史和详情。平台后台可区分报告来源并为已登记设备管理公钥。沿用 `(deviceSn, infoId)` 防重与删除占位，已绑定 FitBest 成员的体测走原设备上传流程。完成签名校验后，按测量时档案和当地日期核对当前资料。冲突由手机提示用户重测、修改档案或确认仅保存体重。 [Issue #35](https://github.com/shinelincx/fitbest/issues/35) · [[wiki/来源/S19 摘要]] · [体测归档 ADR](../../../adr/0006-preserve-cm-measurement-history.md)

**v1 后端方案已确认。** 用户选择采用后端草案。使用 Ed25519 签名，二维码编码为带版本头的无填充 base64url 载荷和签名。签名覆盖设备 SN、`infoId`、签名密钥 ID、来源、时间、测量快照和指标。复用手机 access token，设备公钥通过平台后台配置。签名有效期上限 7 天，测量当地日以验签后的 `measurementLocalDate` 为准，首版身高曾按四舍五入，当前约定见 [[wiki/主题/API与账户#Issue 35 服务端协议扩展]]。旧版未验签报告码的支持范围另行确认，App 离线暂存、秤端固件和现场扫码属于客户端联调。 [Ed25519 规范](https://www.rfc-editor.org/rfc/rfc8032.html)

**验证计划。** 用隔离 PostgreSQL、Redis、合成 Ed25519 设备和手机账号覆盖验签、生命周期、权限、指纹和跨账号并发去重、档案冲突、仅称重、后台来源查询及旧表升迁。

### 手机扫码导入 v1 接口联调

下列为首版调试用例。当前规范与共享夹具位于版本化目录。 [CM 报告协议 v1](../../../../docs/protocols/cm-report/v1/README.md)

手机完成预览并取得用户确认后，以普通手机 access token 调用 `POST /api/v1/me/body-measurements/import`。内容类型为 `application/json`，请求体示例如下。`requestId` 为本次操作生成的 UUID，同次网络重试复用。报告去重沿用设备 SN 和原 `infoId`。

```json
{
  "qrPayload": "FB-CM-REPORT:v1.<base64url JSON>.<base64url signature>",
  "saveMode": "SAVE_FULL",
  "requestId": "364d69e6-25ee-4d7a-a3cc-de373919bbf4"
}
```

手机可提交 `SAVE_FULL` 或经用户确认后的 `SAVE_WEIGHT_ONLY`。首次保存成功返回 HTTP 200，如 `{"reportId":"796285ac-a200-4b40-89ca-65efa1b9f13f","resultType":"composition","alreadyImported":false}`。同一用户凭仍有效的签名报告重试时，返回已保存的 `reportId`、实际结果和 `alreadyImported:true`。响应使用 `Cache-Control: private, no-store`。保存结果可用现有本人列表与详情读取。保存完整报告时保留测量时传给 CM 算法的快照。仅体重归档的数据为体重、测量时间和记录归属。

| HTTP | `code` | 处理 |
| --- | --- | --- |
| 400 | `INVALID_REPORT_PAYLOAD` | 格式、版本、时间或字段校验失败。重新扫码或核对设备。 |
| 401 | `LOGIN_REQUIRED` | 手机会话失效，登录后重试。 |
| 403 | `REPORT_UNAVAILABLE` | 签名、公钥、设备状态、会话类型或报告来源不符合要求。 |
| 409 | `PROFILE_REVIEW_REQUIRED` | 核对差异，重测、修正档案后重试，或确认仅保存体重。 |
| 409 | `REPORT_ALREADY_CLAIMED` / `REPORT_CONTENT_CONFLICT` | 归属已确定或原测量内容不同。 |
| 410 | `REPORT_CODE_EXPIRED` / `REPORT_DELETED` | 凭证过期时重新出码，已删除的报告保持删除状态。 |
| 422 | `REPORT_DATA_INCOMPLETE` | 完整报告所需的测量快照或体成分数据不足。重新测量或确认仅保存体重。 |

错误体包含 `code` 和 `message`。档案冲突另含 `conflicts[]`，如 `{"field":"heightCm","measurementValue":165,"profileValue":175,"reason":"VALUE_MISMATCH"}`。缺少可对应资料时，`reason` 为 `PROFILE_MISSING`，`profileValue` 为 `null`。字段名为 `sex`、`ageAtMeasurement`、`heightCm`。周岁用 FitBest 完整生日和载荷中的测量当地日期计算，身高按四舍五入与秤端整数厘米比较。导入结束后手机主档案由原编辑接口管理。 [导入 API](../../../../fitbest-server/src/main/java/com/ifitbest/server/module/cm/CmReportImportController.java)

### 报告码签名与平台配置

秤端应签名精确的 ASCII 字符串 `FB-CM-REPORT:v1.<base64url(UTF-8 JSON)>`，随后拼接英文句点与 base64url 编码的 Ed25519 签名，两个 base64url 段均省略填充。二维码最多 2800 个 ASCII 字符。原始 JSON 可用任意键顺序，签名对应本次编码后的原字节。禁止重复键和未知字段。 [Ed25519 规范](https://www.rfc-editor.org/rfc/rfc8032.html)

| 载荷字段 | v1 约定 |
| --- | --- |
| `kind`、`version` | `"CM_REPORT"` 和整数 `1`。 |
| `deviceSn`、`infoId`、`keyId` | 已注册设备 SN、保存时分配的原测量 ID，以及当前设备公钥编号。`keyId` 最长 32 位，允许字母、数字、下划线、短横线。 |
| `sourceRole` | 支持 `GUEST` 或 `LOCAL_PROFILE`。标记 `FITBEST_MEMBER` 的报告走设备回传。 |
| `resultType` | `composition` 或 `weight_only`。 |
| `measuredAt`、`issuedAt`、`expiresAt` | Unix 毫秒整数，满足测量时间不晚于出码时间，出码早于过期。单码最长有效 7 天，出码时间最多可比服务端当前时间快 5 分钟。 |
| `measurementLocalDate` | 秤端测量当地的 `YYYY-MM-DD`。服务端校验日期对应测量时刻的 UTC−12 至 UTC+14 范围。 |
| `weightKg` | 大于 0、最多 500 kg 的 JSON 数值。 |
| `sex`、`ageAtMeasurement`、`heightCm` | 完整体测的算法快照，分别为整数 0 女／1 男、10–99 周岁、90–220 cm。仅称重可省略。 |
| `metrics` | 指标对象，字段沿用现有 CM 详情映射。完整报告至少需要大于 0 的 `fat`。 |

指标用 `fat`、`bodyFatKg`、`muscleKg`、`skeletalMuscleKg`、`musclePercentage`、`waterKg`、`waterPercentage`、`waterICWKg`、`waterECWKg`、`proteinKg`、`proteinPercentage`、`mineralKg`、`boneKg`、`loseFatWeightKg`、`vfPercentage`、`visceralFat`、`bmr`、`bodyScore`、`bodyAge`、`bmi`、`heartRate`。分段前缀 `bodyFatKg`、`bodyFatRate`、`muscleKg`、`muscleRate` 可拼接 `LeftArm`、`RightArm`、`LeftLeg`、`RightLeg`、`Trunk`。质量上限 500 kg，一般百分比上限 100，分段比例上限 1000，心率为 1–300 次/分钟的整数，身体年龄上限 150，基础代谢上限 15000，BMI、身体评分和内脏脂肪等级上限 200。其余指标数值为非负。 [指标映射](../../../../fitbest-server/src/main/java/com/ifitbest/server/module/cm/CmBodyData.java)

平台管理员用后台 Bearer 调用 `PUT /api/v1/admin/cm-devices/{deviceSn}/report-signing-key`，发送 `{"keyId":"qa-1","publicKey":"<base64url 无填充的 X.509 SPKI 公钥>"}`。每台设备使用独立的密钥对和当前有效的公钥编号。同一公钥已配置给另一台设备时返回 409。轮换公钥后旧签名失效，设备停用或调用同路径的 `DELETE` 会撤销公钥。配置、轮换或撤销成功均返回 204。后台 `GET /api/v1/admin/body-measurements?source=MOBILE_QR_IMPORT` 可查手机导入记录，设备回传来源为 `DEVICE_UPLOAD`，后台详情返回同一来源值。 [平台 API](../../../../fitbest-server/src/main/java/com/ifitbest/server/module/cm/CmRecordsController.java)

下方 Node.js 样例每次生成一份适用于隔离测试设备的公钥和有效报告码。将输出的 `signingKey` 用于配置公钥，按 `profile` 准备测试账号，再以手机 Bearer 提交 `request`。扫码验收可用 `request.qrPayload` 绘制二维码。

```javascript
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto'

const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const now = Date.now()
const measuredAt = now - 60_000
const measurementLocalDate = new Date(measuredAt + 8 * 3_600_000).toISOString().slice(0, 10)
const birthDate = `${Number(measurementLocalDate.slice(0, 4)) - 30}-01-01`
const keyId = 'qa-1'
const payload = {
  kind: 'CM_REPORT',
  version: 1,
  deviceSn: 'CM-QR-QA-001',
  infoId: randomUUID(),
  keyId,
  sourceRole: 'GUEST',
  resultType: 'composition',
  measuredAt,
  measurementLocalDate,
  issuedAt: now,
  expiresAt: now + 3_600_000,
  sex: 1,
  heightCm: 175,
  ageAtMeasurement: 30,
  weightKg: 68.4,
  metrics: { fat: 18.2, bmi: 22.3, muscleKg: 52.5 },
}
const signed = `FB-CM-REPORT:v1.${Buffer.from(JSON.stringify(payload)).toString('base64url')}`
const signature = sign(null, Buffer.from(signed, 'ascii'), privateKey).toString('base64url')
console.log(JSON.stringify({
  signingKey: { keyId, publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64url') },
  profile: { birthDate, gender: 'male', heightCm: 175 },
  request: { qrPayload: `${signed}.${signature}`, saveMode: 'SAVE_FULL', requestId: randomUUID() },
}, null, 2))
```

### 手机扫码导入实施与验收

**2026-12-04 · 后端已实施。** Flyway V37 增加报告来源和原始测量指纹，并为 CM 设备配置验签公钥。旧设备上报及旧删除占位继续使用原防重键。新导入按手机账号归属，手机写入、设备回传、删除和公钥变更经同一设备行锁串行。原测量指纹参与判断同键冲突，重新出码时间、过期时间和签名密钥编号不参与指纹计算，以支持同一原测量重新签发。 [归档实现](../../../../fitbest-server/src/main/java/com/ifitbest/server/module/cm/CmReportImports.java) · [V37 迁移](../../../../fitbest-server/src/main/resources/db/migration/V37__cm_mobile_report_import.sql)

**专项测试通过。** 隔离 PostgreSQL 16 与 Redis 7 上，CM 体测 11 项、设备扫码 8 项、Flyway 8 项共 27 项通过。覆盖 OpenAPI、同账号重试、跨账号并发、内容冲突、撤销与过期、绑定来源拒绝、篡改拦截、测量当地日和跨生日、身高整厘米规则、档案差异、仅称重归档字段、后台来源过滤及旧数据与删除占位迁移。文档中的 Node.js 生成器实测生成 629 字符的签名码。 [CM 体测集成测试](../../../../fitbest-server/src/test/java/com/ifitbest/server/module/cm/CmPostgresTest.java) · [迁移测试](../../../../fitbest-server/src/test/java/com/ifitbest/server/config/FlywayBaselinePostgresTest.java)

**服务端回归通过。** 首次全量运行的预约通知时间戳断言失败，记录时刻落在 JVM 时间窗口外。复测时读取 PostgreSQL 与 JVM 时钟，观察到约 0.65 秒差异。相同版本全量复跑通过，`mvn -B -q verify` 共 132 项通过、7 项按环境条件跳过，完成打包。 [[raw/S19-CM 体测接入需求与基线#2026-12-04 · 手机扫码导入后端验收]]

**联调待办。** 后端 OpenAPI 和合成测试码已准备。秤端断网出码、实体扫码、App 离线队列及账号切换确认待真机联调。

**2026-12-04 · 已授权生产发布。** 用户要求推送并部署 Issue #35。发布前远端主线为 `8cadc568`，包含前序会员端 1.0.4 更新。重放本次后端改动，沿用 `main` 的 GitHub Actions 流程。公网健康为 `UP`，手机扫码导入路由尚待发布。部署后核对运行镜像、生产 V37、OpenAPI、来源筛选与匿名请求的授权拦截。 [前序主线流水线](https://github.com/shinelincx/fitbest/actions/runs/47301304894) · [[wiki/主题/构建发布与部署#CI 与发布]]

**生产发布和复验通过。** 太平洋时间 2026-12-04 01:35:44，生产任务确认 `f5f034ad` 生效。01:36:22，公网健康为 `UP`，OpenAPI 已列出手机导入、公钥配置与撤销及两种后台来源筛选值。匿名导入返回 HTTP 401 与 `LOGIN_REQUIRED`，匿名后台查询返回 HTTP 401。01:36:35，PostgreSQL 只读核对 V37 成功，校验值 `901856573`，公钥与来源字段和四个数据库约束均已生效。真机链路待联调。 [生产部署任务](https://github.com/shinelincx/fitbest/actions/runs/47303470001/job/144948785433) · [生产 OpenAPI](https://cloud.thinkfiter.com/v3/api-docs) · [生产迁移只读核对](https://github.com/shinelincx/fitbest/actions/runs/47308080068/job/144956103844) · [[raw/S19-CM 体测接入需求与基线#2026-12-04 · 手机扫码导入生产结果]]

## CM 体测接入与记录查看

**2026-12-01 · 首轮规则已确认。** 交付范围包含 Issue #14 的服务端设备成员绑定与六个乐福 `/cm` 接口、体测独立结构化存储、本人历史与详情及后台核对入口。用户提出的「独立表单」按独立数据库表和记录查看页处理。设备 Android 端按 Issue 分工接入，实际交付手机 App 和 CM 体测仪共同参与真机验收。 [GitHub Issue #14](https://github.com/shinelincx/fitbest/issues/14) · [[wiki/来源/S19 摘要]]

### 手机扫码导入体测报告

**实施范围。** Issue #35 要求访客或秤端本地用户用手机把离线报告导入当前 FitBest 本人账号。复用首页扫码、账号登录、编辑档案和体测详情。新增报告码的识别、待导入确认、原码的安卓安全暂存，以及约定的写入请求与失败交互。按当前登录账号明确确认后提交，网络重试复用该操作编号。保留一码待处理，其他扫码类型沿用现有分流。 [[raw/S19-CM 体测接入需求与基线#2026-12-04 · 手机扫码导入体测报告]]

**线上契约。** 本地工作树尚未同步服务端提交 `f5f034ad`。线上 OpenAPI 已提供手机报告写入和差异错误结构，使用 `FB-CM-REPORT:v1.` 的无填充 base64url JSON 和 Ed25519 签名。App 在确认当前账号后本地显示测量日期、体重和可用的基础指标，原码原样提交，服务端负责验签与归属。安卓报告草稿保存在设备安全存储，网页只在当前页面会话内保留。扫码数据不进入 URL 或日志。本轮用合成数据核对客户端流转，不向生产写入报告。 [固定版本协议](https://github.com/shinelincx/fitbest/blob/f5f034ad3dd597b4b49261abd2ce5ac138505f4f/docs/fitbestwiki/wiki/%E4%B8%BB%E9%A2%98/API%E4%B8%8E%E8%B4%A6%E6%88%B7.md#%E6%8A%A5%E5%91%8A%E7%A0%81%E7%AD%BE%E5%90%8D%E4%B8%8E%E5%B9%B3%E5%8F%B0%E9%85%8D%E7%BD%AE) · [线上 OpenAPI](https://cloud.thinkfiter.com/v3/api-docs)

**App 实现与验收。** 首页识别新版报告码，展示指标和归档账号。账号切换时，用户确认报告归属后才展示预览，联网后主动确认保存。暂存一份待处理报告。相同账号和保存方式的网络重试保留 `requestId`；修改保存方式或确认归属变化时使用新的操作编号。成功按接口的 `reportId` 进入原详情页。Chromium 用合成扫码结果及隔离 API 验证预览、断网暂存、换号确认、503 重试、409 档案差异、仅体重二次确认、保存后跳转和 404 保留草稿。类型检查、模拟原生安全存储以及安卓签名调试包构建通过。 [确认页实现](../../../../fit-best-trainer/src/pages/profile/BodyReportImport.tsx)

**安卓真机复验通过。** 2026-12-04 无线 ADB 重新连接后覆盖安装 1.0.4（1004）并启动，用时 7.8 秒。用合成扫码结果和隔离接口在真机验证安全暂存写入、离线不提交、联网后仍需确认、同次重试、档案差异、仅保存体重二次确认、成功跳转和移除本次草稿。实体相机扫描、重启恢复及秤端生产签名码仍待实机联调。 [确认页实现](../../../../fit-best-trainer/src/pages/profile/BodyReportImport.tsx)

**真机提示排查。** 首页出现「此体测报告码无法导入，请核对秤端报告」时，扫码已经读到符合报告码前缀和版本识别的内容。`readCmReportPreview()` 无法解析其预览数据，流程在暂存和提交前返回。编码、签名段格式、允许的来源和必要字段共用该提示。已经在秤端登录 FitBest 的成员报告走设备回传。该截图无法区分实际不匹配的字段，待以报告码复现并仅核对校验项。 [首页扫码判断](../../../../fit-best-trainer/src/pages/Home.tsx) · [预览解析规则](../../../../fit-best-trainer/src/api/cmReportPreview.ts)

**秤端样码核对。** 用户随后提供秤端照片，屏幕明确标记「联调预览」。用 ZXing-C++ 本地识别后确认该码含 v1 头及三段后续数据，末段解码为 71 字节。正式 v1 为版本头、JSON 载荷和签名共三段，Ed25519 签名解码固定为 64 字节。该码在 App 检查外层结构时即被拦截。正式出码需由秤端按已冻结格式签发，并配置与后台设备一致的签名公钥。 [[raw/S19-CM 体测接入需求与基线#2026-12-04 · 手机扫码导入体测报告]]

**临时验收方案。** 本次安卓测试包通过显式构建开关开启首页「扫码演示」悬浮按钮。使用虚拟报告和演示账号复用导入确认及体测详情布局，可体验完整报告和档案差异后仅存体重。演示流程以独立路由和内存状态运行，跳过真实暂存、登录和归档调用。常规构建默认关闭。 [[raw/S19-CM 体测接入需求与基线#2026-12-04 · 手机扫码导入体测报告]]

**演示包安装与验收。** `VITE_CM_REPORT_DEMO=true` 的安卓 1.0.4（1004）覆盖安装并启动，耗时 74.1 秒。真机核对首页入口、68.4 kg 虚拟数据、完整报告确认及详情、176 cm 对 170 cm 的演示档案差异和仅称重二次确认。两条演示路径均未触发真实体测写入或草稿访问。随后用合成扫码结果及隔离接口复验实际导入页面。 [确认页](../../../../fit-best-trainer/src/pages/profile/BodyReportImport.tsx) · [详情页](../../../../fit-best-trainer/src/pages/profile/BodyMeasurements.tsx)

**保存反馈与登录状态调整。** 真机实点默认演示时可进入详情；模拟档案差异会留在确认页，旧版错误位于页面顶部，滚动后容易错过。将保存反馈和差异详情放到操作按钮旁并聚焦，在演示成功时提示完成。演示补充已登录与未登录两种状态。已登录显示「保存到当前账号」及昵称或脱敏联系方式，未登录显示「去登录」，模拟登录后再确认保存。演示使用虚拟账号，无真实登录及归档操作。 [[raw/S19-CM 体测接入需求与基线#2026-12-04 · 手机扫码导入体测报告]]

**触控复验通过。** 安卓演示包覆盖安装至启动用时 71.1 秒。用真机触控事件验证「模拟未登录 → 去登录 → 保存到当前账号」、完整报告打开详情、档案差异在触控后无遮挡可见、仅保存体重的二次确认。验收拦截并核对演示期间没有访问真实草稿或发起体测写入，原导入路径通过隔离接口复验。 [确认页](../../../../fit-best-trainer/src/pages/profile/BodyReportImport.tsx)

**档案差异后的操作。** 用户确认问题发生在已显示差异后。旧版仍保留完整保存按钮，模拟差异开关开启时重复点击只会得到相同差异。调整为差异出现后提供修正资料及仅保存体重。演示提供模拟修正后保存完整报告，真实流程进入个人资料编辑后再重新确认。选择仅保存体重后，把二次确认自动滚到可见区域。继续遵守服务端对完整报告的档案校验。 [[raw/S19-CM 体测接入需求与基线#2026-12-04 · 手机扫码导入体测报告]]

**差异后的保存通过真机复验。** 覆盖安装安卓演示包并启动耗时 72.2 秒。通过触控核对档案差异后，原完整保存按钮收起，点击仅保存体重后确认区自动可见，确认可进入仅称重详情。另验证模拟修正后保存可进入完整报告详情。原导入路径在隔离接口下确认 `409` 后改为提供个人资料编辑和仅称重，且重试和原请求编号沿用原有规则。本轮未归档真实体测数据。 [确认页](../../../../fit-best-trainer/src/pages/profile/BodyReportImport.tsx)

**正式功能交付范围。** 用户确认演示通过，移除测试入口、路由、场景和虚拟数据。保留首页正式扫码、报告预览、账号确认、安全暂存、档案校验及详情。安卓使用常规配置重新安装，核对原扫码入口和差异后的保存路径。 [[raw/S19-CM 体测接入需求与基线#2026-12-04 · 手机扫码导入体测报告]]

**常规构建安装与回归通过。** 覆盖安装安卓 1.0.4（1004）至启动用时 72.0 秒。核对 APK 不含临时体测演示资源，真机首页只显示正式扫码，旧演示路径不再进入演示。原导入流程使用合成码与隔离接口通过离线暂存、失败重试、档案差异、资料编辑入口、仅称重二次确认和详情跳转。正式秤端签名样码实测仍待联调。 [首页扫码](../../../../fit-best-trainer/src/pages/Home.tsx) · [正式确认页](../../../../fit-best-trainer/src/pages/profile/BodyReportImport.tsx)

**18:47 Issue 协议更新核对。** 秤端联调包的四段 P-256、zlib 压缩 JSON 与现有三段 Ed25519 接口不兼容。远端主线 `6ad43f52` 的验签仍使用 Ed25519，`/cm/register` 尚无报告公钥生效回执，`/cm/bodyData` 成功回包仍为 `data: null`。生产 OpenAPI 可查现有手机导入入口。正式报文需由秤端和后端对齐签名算法、结构、有效期及样例。 [[raw/S19-CM 体测接入需求与基线#2026-12-04 · Issue 35 的三端协议更新]] · [主线报告解析](https://github.com/shinelincx/fitbest/blob/6ad43f525dee8eb63d036910a68f42a05f4db9d7/fitbest-server/src/main/java/com/ifitbest/server/module/cm/CmSignedReport.java) · [主线秤端接口](https://github.com/shinelincx/fitbest/blob/6ad43f525dee8eb63d036910a68f42a05f4db9d7/fitbest-server/src/main/java/com/ifitbest/server/module/cm/CmDeviceController.java) · [生产 OpenAPI](https://cloud.thinkfiter.com/v3/api-docs)

**App 差额。** 本地 App 已实现导入确认、原码提交、稳定重试、暂存、档案差异、仅体重和详情跳转。仍需新增绑定账号的 `fitbest.cm-report-view` 查看码分流，经版本、UUID 和 `audience` 核对后进入已有本人详情。导入预览解析与长度及解码上限按最终协议和样例对齐，提交保持原码且调用 App 配置的域名。现有草稿支持成功和主动放弃时清理，尚缺保存期限及过期自动清理，退出登录与关闭 App 的处理需在兼顾重登恢复后明确。此次只核对代码和契约。 [首页扫码](../../../../fit-best-trainer/src/pages/Home.tsx) · [预览解析](../../../../fit-best-trainer/src/api/cmReportPreview.ts) · [草稿](../../../../fit-best-trainer/src/utils/cmReportDraft.ts)

**App 可独立实施的范围。** 新增查看码分流，校验 v1、报告 UUID 与 App 的 HTTPS API 环境，沿用本人详情、登录返跳和后端访问控制。对已有 Ed25519 导入码以签名载荷内的 `expiresAt` 清理草稿，主动退出登录清理本人或未认领的草稿。关闭 App 和会话到期仍可恢复有效草稿。识别四段 P-256 后给出待支持的提示，压缩预览和实际归档待双方统一报文并提供样例。 [[raw/S19-CM 体测接入需求与基线#2026-12-04 · Issue 35 的三端协议更新]]

**已实现。** 首页识别报告查看码，在当前账号下通过既有详情接口读取报告。未登录时先登录再返回同一详情，扫码内容仅提供报告 ID，网络请求使用 App 配置的 API 环境。过期导入码提示重新出码，草稿读取、前台到期和服务端 410 均触发清理。扫码暂存沿用服务端的 5 分钟未来签发容差与 7 天签名有效期上限，避免设备时间异常导致草稿长期保留。主动退出登录清理本账号或尚未认领的草稿。四段 P-256 码提示暂不能导入。 [首页扫码](../../../../fit-best-trainer/src/pages/Home.tsx) · [体测报告草稿](../../../../fit-best-trainer/src/utils/cmReportDraft.ts) · [服务端时效校验](https://github.com/shinelincx/fitbest/blob/6ad43f525dee8eb63d036910a68f42a05f4db9d7/fitbest-server/src/main/java/com/ifitbest/server/module/cm/CmReportImports.java)

**验证。** 安卓 1.0.4（1004）构建、覆盖安装和启动通过，最后一轮用时 80.9 秒。真机使用合成码核对本人详情请求，拦截错环境、错版本、错报告 ID、四段 P-256、过期和超前签发的报告码，并确认过期安全草稿被清理。合成导入回归通过离线禁用、重试复用编号、档案差异、仅称重确认和草稿清理。隔离浏览器验证未登录扫描后，模拟登录返回同一报告详情。模拟安全存储验证退出时按草稿归属清理。真实秤出码、跨账号访问和生产归档仍待三端联调。 [Issue #35](https://github.com/shinelincx/fitbest/issues/35)

**存储与归属。** Spring Boot 复用既有设备扫码流程，分别验证登记设备、扫码会话及上传的设备成员绑定。成员绑定和体测记录归于独立表。设备、成员、归属用户、测量时间、测量时档案、核心指标和删除状态使用明确类型，五部位、阻抗与兼容扩展字段以 PostgreSQL JSONB 保留。可选字段允许缺失，百分数按协议点值存储。后台详情按原精度展示设备 JSON 文本，避免浏览器把 int64 阻抗编码舍入。以 `(accountId, infoId)` 约束记录唯一性。同内容重放返回成功，业务内容冲突返回 `409`，迟到补传依照体测上报携带的稳定成员 UID 归档。 [[raw/S19-CM 体测接入需求与基线#2026-12-01 · 需求来源]] · [[wiki/主题/训练数据与离线同步#删除与恢复]] · [体测归档 ADR](../../../adr/0006-preserve-cm-measurement-history.md)

### CM 体测首轮待确认

| 决策 | 首轮建议 |
| --- | --- |
| 设备身份和注册 | 运营预登记设备并逐台发放凭据，注册、扫码出码、绑定及 `/cm` 请求核验同一设备。优先使用 HTTPS 上的 Fitbest 专用认证头，固件仅支持配置域名时，由按设备验证身份的受控网关接入。SN 用于定位设备。 |
| 测量主体 | 首版支持扫码用户本人，同一用户在同一台设备重复测量复用 UID。离线上报根据设备和测量 UID 归档。显式传入不支持的家属成员或未绑定 UID 时返回业务错误。 |
| 体成分资料 | 在手机个人资料中新增可选完整生日，兼容已有 `birthYear`。生日、协议支持的性别或合法身高缺失时，返回 `missingFields` 并允许仅称重。旧账号的出生年保留供现有客户端使用。 |
| 记录与绑定的生命周期 | 删除设备成员时停用设备成员镜像，已归档历史按原用户保留。设备注销时停止接入并保留云端历史，恢复需运营重新启用。显式删除体测时从用户端隐藏记录，后台可查看删除状态，保留防重键防止补传恢复。分别验证手机扫码会话退出、设备成员删除和设备注销。 |
| 查看权限 | 手机端仅本人可查。首版后台独立入口仅平台管理员可查，运营需下放时按测量归属门店和组织授权。后台核对页可看到已删除记录的标识及状态。 |

### CM 体测首轮确认

用户回复「全部按建议」，确认以上五项。联调方案由平台管理员逐台预登记并领取凭据，支持直连请求头与可信设备网关两种传递方式。网关以及生产设备配置属于环境联调项。 [[raw/S19-CM 体测接入需求与基线#2026-12-01 · 首轮用户确认]]

### CM 体测接口联调

Java 本地默认地址为 `http://127.0.0.1:8080`，Fitbest API 路径以 `/api/v1` 起始。生产 Fitbest API 基础地址为 `https://cloud.thinkfiter.com/api/v1`，CM 配置的 `Server Domain` 使用同主机根地址或已授权的设备网关根地址。`/cm` 位于根路径。生产域名和入口已完成公网验证。 [设备扫码登录 API](../../../device-scan-login-api.md) · [本地服务配置](../../../../fitbest-server/src/main/resources/application.yml)

1. 平台管理员以后台 Bearer 调用 `POST /api/v1/admin/cm-devices`，请求 `{"deviceSn":"CM-QA-001","name":"测试体测仪"}`。服务返回 `deviceSn` 与本次 `deviceKey`，仅存密钥摘要。对同一 SN 再请求会换发凭据并撤销旧设备会话，秤端需重新注册。可用 `DELETE /api/v1/admin/cm-devices/{deviceSn}` 停用。通过团队约定的安全渠道交付设备凭据与测试账号。
2. CM 调用注册成功后，使用 `serialNo` 和 `X-Fitbest-CM-Key` 申请二维码。手机已登录用户按现有流程预览并主动确认。CM 轮询和取消同时携带扫码申请的 `deviceSecret` 和设备认证头。二维码只展示 `qrPayload`。受控网关先验证设备身份，再按该设备 SN 覆写注入专用认证头。
3. CM 领取 `signed_in` 后，用本次 Bearer、设备认证头和 `{"deviceSn":"CM-QA-001","scanId":"…"}` 调用 `POST /api/v1/integrations/lefu-cm/member-binding`。响应含 `fitbestUserId`、稳定的 `cmUid`、`nickname`、`sex`、`birthDate`、`heightCm`、`avatarUrl` 和 `missingFields`。完整资料时 `missingFields` 为空。资料只有出生年或性别为保密时，返回对应缺项。省略 `memberId` 或传 JSON `null` 表示本人。设备会话可读取 `GET /api/v1/me`、绑定成员、调用 [[wiki/主题/API与账户#秤端补录接口联调|Issue #18 的成员档案补录接口]]及退出。续期走原有 `POST /api/v1/auth/refresh`。退出携带本次设备最新 refresh token。
4. CM 保留测量时取得的 `cmUid`，连同 `infoId` 写入设备待传队列。用户在 Fitbest「我的」→「体测记录」查看历史和详情，可在「编辑资料」补完整生日。后台「体测记录」支持按 `userId`、`deviceSn` 或 `infoId` 查询归属、入库和删除状态。

下例使用合成 SN、昵称和样本。`CM_KEY` 通过安全渠道取得，`CM_UID` 使用成员绑定响应值，`BASE` 设置为本地或联调 CM 根地址。

~~~bash
cm() {
  curl -sS -H "accountId: CM-QA-001" -H "X-Fitbest-CM-Key: $CM_KEY" \
    -H 'Content-Type: application/json' "$@"
}

cm "$BASE/cm/register" -d '{"accountId":"CM-QA-001"}'
cm "$BASE/cm/user/upsert" -d "{\"accountId\":\"CM-QA-001\",\"uid\":\"$CM_UID\",\"userName\":\"测试用户\",\"userType\":1,\"userMode\":2}"
cm "$BASE/cm/bodyData" -d "{\"accountId\":\"CM-QA-001\",\"uid\":\"$CM_UID\",\"infoId\":\"qa-weight\",\"weightKg\":68.4}"
REPORT="{\"accountId\":\"CM-QA-001\",\"uid\":\"$CM_UID\",\"infoId\":\"qa-composition\",\"timestamp\":1796083200000,\"weightKg\":68.4,\"fat\":18.2,\"muscleKg\":51.1,\"heartRate\":72,\"errorType\":0}"
cm "$BASE/cm/bodyData" -d "$REPORT"
cm "$BASE/cm/bodyData" -d "$REPORT"
cm "$BASE/cm/bodyData" -d "${REPORT/68.4/69.4}"
cm -X DELETE "$BASE/cm/bodyData/qa-weight,qa-composition"
cm -X DELETE "$BASE/cm/user/$CM_UID"
cm "$BASE/cm/logOff/CM-QA-001"
~~~

标准成功响应为 HTTP 200 和 `{"code":200,"msg":"success","data":null}`，注册成功的 `data` 含设备账号和兼容字段。上例中的同值重放仍为业务 `200`，同 ID 修改体重为 `409`。未知或停用成员返回业务 `404`。未知或尚未完成注册的设备返回 `402`，错误凭据、停用设备和范围不一致返回 `403`。非法 JSON 或数据返回 `400`，不支持的内容类型返回 HTTP `415`。删除防重标记也覆盖先收到删除、后收到原始上传的场景。用户端无法查看删除记录，平台管理员仍可核对此状态。设备注销返回 `Cache-Control: no-store`。 [设备接口实现](../../../../fitbest-server/src/main/java/com/ifitbest/server/module/cm/CmDeviceController.java) · [查询接口实现](../../../../fitbest-server/src/main/java/com/ifitbest/server/module/cm/CmRecordsController.java)

用户查询使用 `GET /api/v1/me/body-measurements` 及 `GET /api/v1/me/body-measurements/{id}`。后台查询使用 `GET /api/v1/admin/body-measurements` 及 `GET /api/v1/admin/body-measurements/{id}`。列表支持 `page` 和 `pageSize`，后台另有精确筛选 `userId`、`deviceSn` 和 `infoId`。详情路径的 `id` 为 Fitbest 体测记录 ID。

### CM 体测验收草案

- 在隔离数据库验证两名同昵称用户的轮流测量、扫码过期取消、常规用户凭证与自报 SN 被拒、跨设备越权、设备退出及过期扫码的迟到请求。
- 验证完整体成分、仅称重、完整体成分缺心率和厂商失败状态样本，同一条记录在数据库、本人列表详情和后台按设备及 `infoId` 命中。验证大于 JavaScript 安全整数上限的 int64 字段精度。
- 验证响应丢失后的补传、并发重复、同 ID 指标冲突、换人后离线补传、批量删除和设备注销。使用实际交付手机 App、CM 及测试设备接入方式核对。实际版本、厂商样本和真机接入方式待确认。 [[raw/S19-CM 体测接入需求与基线#2026-12-01 · 厂商资料核对]]

### CM 体测实施与本地验收

**2026-12-01 · 本地已实施。** Flyway V26 新增设备、设备成员和体测记录三张表，并扩展扫码、设备会话和出生日期字段。手机端入口位于「我的」中的「体测记录」，后台使用独立菜单和详情抽屉。出生日期按日历日期保存，保存完整日期时同步出生年。只修改旧出生年且与旧日期不一致时，清除旧完整日期。用户端记录和详情按账号校验，后台 API、路由和菜单按平台管理员校验。显式删除体测时清除指标和设备报告，保留归属、时间、状态和防重键。 [V26 迁移](../../../../fitbest-server/src/main/resources/db/migration/V26__cm_body_measurements.sql) · [手机体测界面](../../../../fit-best-trainer/src/pages/profile/BodyMeasurements.tsx) · [后台体测界面](../../../../fit-best-admin/src/pages/body-measurements/index.tsx)

**服务端验收通过。** 隔离 PostgreSQL 16 与 Redis 7 上，2 项 CM 体测集成测试和 8 项原有设备扫码测试通过。覆盖两名同昵称用户、完整生日和缺档案、换人后的旧记录补传、并发重放、同 ID 冲突、跨设备范围、超 JavaScript 安全整数的阻抗数值、仅称重、未完成及缺心率、手动批量删除、先删除后补传、注销保留历史和独立会话退出。最终回归还确认显式删除会清除指标和设备报告。 [CM 体测集成测试](../../../../fitbest-server/src/test/java/com/ifitbest/server/module/cm/CmPostgresTest.java) · [原有设备扫码回归](../../../../fitbest-server/src/test/java/com/ifitbest/server/module/auth/DeviceLoginPostgresTest.java)

**界面验收通过。** 使用 Firefox 和实际本地 API，从手机补录生日并保存，模拟设备扫码绑定后上报体测。390 px 手机界面显示体测列表、详情和左臂指标。后台在桌面和 390 px 宽度可按设备和记录 ID 查询并打开同一报告。其他用户直达记录被拒，只读管理员直达后台页面被拒。服务端删除后，手机详情显示记录不可用，后台显示已删除。训练端 104 项测试、后台 25 项 Firefox 回归，以及训练端 Web/PWA、原生前端和后台构建通过。

**待联调。** 体测分类按上报有效指标及状态区分，真实失败状态、完整字段、单位及大整数样本仍需用乐福固件核对。本地验收阶段待验证实际交付 Android App 的扫码确认、CM 断网队列及网关配置。生产发布情况见下节。 [[raw/S19-CM 体测接入需求与基线#2026-12-01 · 厂商资料核对]]

### CM 体测生产发布

**2026-12-01 · 已授权发布。** 发布前公网健康为 `UP`，最近一次生产部署成功的代码为 `5a75d632`，远端 `main` 为后续文档提交 `35abb9e4`。从远端主线创建隔离工作树，移植 Issue #14 的服务、V26 迁移、双端入口和文档。保留生产主线已有代码与迁移历史。验收覆盖从现有迁移升级、镜像发布、生产健康、公开页面、新版 OpenAPI 和未授权访问拦截。实际设备登记及报告上报留待真机联调。 [发布前生产流水线](https://github.com/shinelincx/fitbest/actions/runs/46646225330) · [[wiki/主题/构建发布与部署#CI 与发布]]

**发布前验证通过。** 在 PostgreSQL 16 上从生产主线的 V20.8 升级至 V26，确认旧账号出生年保留且新增完整生日字段为空。体测、设备扫码和 Flyway 基线共 16 项测试通过，用户端 Web/PWA 与后台构建通过。

**生产发布与复验通过。** 2026-12-01 19:44:43（太平洋时间），`main` 提交 `64853de2` 的构建、镜像发布和生产部署均成功，部署日志确认服务端与 Web 已切换到同一版本。19:45 公网健康为 `UP`，OpenAPI 列出六个乐福接口、成员绑定和双端列表接口。匿名双端查询返回 HTTP 401，乐福注册对缺设备凭据返回业务 403，对合成未登记设备返回业务 402，证实生产体测登记表可查询。手机与后台入口及新资源返回 HTTP 200，Firefox 验证两个体测直达链接都会引导未登录访客登录。生产现场设备、实际交付版 Android App、登录后的真实体测数据和受信网关待联调。 [生产部署任务](https://github.com/shinelincx/fitbest/actions/runs/46802859677/job/143196776183) · [[raw/S19-CM 体测接入需求与基线#2026-12-01 · 生产发布与复验]]

## API 前缀

Java Controller 使用 `/api/v1`，分享落地页由 `/s/{code}` 提供。发布脚本将 Web 客户端的 `VITE_API_BASE` 与管理端的 `VITE_API_BASE_URL` 设为同源 `/api/v1`。客户端源码仍有 `/fit-best/api/v1` 的回退值，实际命中的路径取决于构建环境和部署入口。旧前缀的网关处理见 [[wiki/主题/设计与实现差异#待核实|待核实]]。[[raw/S01-系统设计方案|设计路由]] · [[raw/S02-服务端与契约|Java Controller]] · [[raw/S06-构建与部署|构建 API 配置]]

## 接口职责

| 职责 | Java 入口 |
| --- | --- |
| 用户注册、登录、刷新、退出 | `/api/v1/auth/*` 对应 `AuthController`。源码包含短信、邮箱、密码及微信入口。 |
| 管理账户 | `POST /api/v1/admin/auth/login` 与 `GET /api/v1/admin/me` 对应 `AdminAuthController`。 |
| 器械和扫码 | `GET /api/v1/machines`、`POST /api/v1/scan/resolve`。 |
| 赛事与用户报名 | `/api/v1/events`、`/api/v1/events/{id}/registration`、`/api/v1/me/registrations`。 |
| AI 教练 | `/api/v1/coach/chat`、`/api/v1/coach/plan/generate`、`/api/v1/coach/context`。 |
| 分享 | 创建走 `POST /api/v1/share`，短链落地走 `GET /s/{code}`。 |

`GlobalExceptionHandler` 将其处理的业务和校验失败转换为 HTTP 状态与 `{ code, message }`。核对单个接口时，从对应 Controller、异常处理和测试确认响应。[[raw/S02-服务端与契约|服务端源码]]

主训练端与赛事端各有客户端实现。赛事端通过账户范围内的数据键隔离本地记录和待传队列。训练相关 CRUD 见 [[wiki/主题/训练数据与离线同步|训练数据与离线同步]]。[[raw/S03-客户端实现|客户端账户代码]] · [[raw/S04-训练同步实现与测试|同步源码]]

管理账号的创建、停启用、密码重置及组织权限的扩展建议见 [[wiki/主题/后台基础维护与官网运营#P0 管理账号与组织权限|后台基础维护与官网运营]]。

## 资料与目标

登录账号的 `PATCH /me` 支持 `clear` 数组，可清除 `avatar`、`gender`、`birthYear`、`heightCm` 和 `weightKg`。省略的值沿用此前数据。`PATCH /me/goals` 可只传一个目标，0 关闭对应目标。出生年份和目标使用整数，身高和体重最多一位小数。资料表单与目标表单独立提交。[[wiki/主题/用户端三模块评审与优化#实施后的业务口径]]

### 用户资料、身体摘要与本周目标的存储

用户、会员档案及发卡结算的完整关联见[[wiki/主题/用户与会员数据表]]。

**V39 的读写规则。** 两个编辑入口合并为「编辑资料」。`GET /me` 读取 `users` 已有档案及当前身高和体重，`GET /me/body-summary` 同样从 `users` 读取当前身体指标。新接口 `GET /admin/users/body-and-fitness` 按配置的菜单权限提供身体与健身资料。V39 移除 `member_body_summaries`，已在隔离库核对迁移和留存。生产版本 `6bdfeaeb` 已部署并通过公网复验。删除历史报告后，账号当前值保留。[[wiki/主题/会员管理#Issue 37 实施、验证与发布]]

以下表格及示例记录 V38.36.6 基线，文献链接保留旧实现的证据。升级后体测及当前资料的适用规则见[[wiki/主题/会员管理#资料合并实施方案与验收]]。

云端登录账号以 `users.id` 关联个人资料、周目标和有归属的体测报告。`GET /me` 把资料与周目标合成一份账号响应。下列接口相对于 `/api/v1`。[[raw/S02-服务端与契约#2026-12-06 · 用户资料与周目标的存储核对]]

| 用户端入口 | PostgreSQL 存储 | 读写规则 |
| --- | --- | --- |
| 我的 → 编辑资料 | `users`，主键 `id`。相关列为 `nickname`、`avatar`、`gender`、`birth_date`、`birth_year`、`height_cm`、`weight_kg`、`weight_entered_at` | `GET /me` 读取账号，`PATCH /me` 保存改动字段。填写完整生日也更新出生年。保存自填体重时记录填写时间，清除时一并清除时间。 |
| 身体与健身资料 → 编辑健身资料 | 同一行 `users`。共用 `birth_date`、`height_cm`、`weight_kg`，另有 `sport_preferences`（文本数组）、`habit_sessions`（每周运动次数）、`habit_minutes`（每次运动分钟数）及 `fitness_setup`（注册引导状态） | 与「编辑资料」共用 `PATCH /me`。任一入口保存的重合字段由另一入口读取。运动习惯和周目标分别保存。 |
| 我的 → 身体与健身资料的摘要及体测历史 | `member_body_summaries` 是查询视图，读取 `users` 和 `cm_body_measurements`。后者按报告存储 `user_id`、`measured_at`、`received_at`、`deleted_at`、`result_type`、体重、体脂率和原始设备数据。肌肉量列 `muscle_kg` 由 `device_data` 生成并存储 | `GET /me/body-summary` 查询当前值，`GET /me/body-measurements` 查询历史。 |
| 我的 → 本周目标 | `user_goals`，主键 `user_id` 关联 `users.id`。保存 `weekly_sessions`、`weekly_minutes`、`updated_at` | `PATCH /me/goals` 按字段更新。每个账号一条当前目标记录，目标可用于每一周，填 0 关闭对应目标。进度由客户端按设备当地周一 00:00 起汇总训练记录。 |

摘要身高直接取账号身高，体测报告的身高用于历史。CM 秤端另有账号补录接口，可在账号相应字段缺失时补录性别、生日和身高。`weight_kg` 在账号表记录自填体重，摘要在有效体测和自填值间按时间选取，旧自填无时间时先用有测量时间的报告。体脂率和肌肉量各取自己的最新有效记录。缺项沿用仍有效的上一条值，删除报告后按剩余记录重新计算。例如先自填 70 kg，再测得 69 kg，编辑资料显示 70 kg，身体摘要显示 69 kg。[[raw/S02-服务端与契约#2026-12-06 · 用户资料与周目标的存储核对]] · [[wiki/主题/API与账户#CM 秤端补录个人档案]]

例如在健身资料填「平常每周运动 3 次、每次 45 分钟」，仍可单独设定「每周目标 4 次、累计 180 分钟」。当前完成次数和分钟数由有氧、力量及赛事等可用训练记录计算。力量历史使用设备本地数据，离线时其他来源也可回退到本机可用记录。游客资料走本地存储。[[wiki/主题/训练数据与离线同步#Fitbest 汇总]] · [[raw/S02-服务端与契约#2026-12-06 · 用户资料与周目标的存储核对]]

## 敏感操作与账号恢复

- `POST /me/security/code` 向当前账号已验证的手机号或邮箱发放一次性身份验证码。绑定或更换手机号时同时校验已有渠道与新号码。邮箱解绑需要已验证渠道，且受最后一种登录方式保护。密码账号使用原密码修改密码或确认注销，无密码账号注销时用已验证渠道确认。[[wiki/主题/用户端三模块评审与优化#实施记录]]
- 已登录账号通过 `POST /me/identities/email` 绑定邮箱，只提交新邮箱及发送到该邮箱的 `bind` 验证码。`PUT /me/password` 首次设密只提交新密码，已有密码时仍须提交原密码。两个端点都校验当前账号会话。此规则更新了三模块评审中的首次设置流程。[[wiki/主题/用户端功能测试用例#账号首次设置与端侧资料输入调整]]
- `PUT /me/identities/phone` 更换手机号，保留原账号和所属训练数据。找回流程在短信或邮箱登录请求传 `existingOnly: true`，验证码正确且联系方式已绑定账号时才登录。`PUT /me/password/recovery` 验证已有渠道并重设密码，撤销旧刷新会话。此前签发的访问令牌依自身有效期到期，当前浏览器会立即退出并要求重新登录。[[wiki/主题/用户端三模块评审与优化#实施后的业务口径]]
- 注销后账号停用，访问凭证与刷新凭证失效。云端训练记录保留，账号无法继续读取。本机记录、备份和分享按原存储位置处理。会话自然失效时保留本机记录归属和待同步队列，重新登录后按账号补传。[[wiki/主题/用户端三模块评审与优化#实施记录]]

### 注销后手机号重新注册

**2026-12-03 · 已确认实施范围。** 用户反馈注销后原手机号无法重新注册，并确认重新注册的账号从零开始，旧账号历史沿用现有规则隔离。原有注销停用旧账号并撤销会话，手机号仍关联旧账号并受唯一索引约束。在注销事务中释放手机号，并用迁移释放此前已经注销的账号所占的手机号。沿用同一套验证码注册流程生成全新账号 ID。训练、体测等记录继续按账号 ID 隔离。 [注销实现基线](https://github.com/shinelincx/fitbest/blob/4f33a5f946f1f477a839b012d62e906c7aa3bd15/fitbest-server/src/main/java/com/ifitbest/server/module/user/UsersService.java) · [[raw/S08-Fitbest 用户端功能测试依据#2026-12-03 · 注销后手机号重新注册需求]]

**验收计划。** 覆盖密码注册和验证码首次注册、原会话失效、新账号初始档案和记录、活跃账号手机号仍唯一，以及从既有数据库升级后已注销手机号可重新注册。

**实现。** `DELETE /api/v1/me` 在原有身份验证成功后，同一事务内停用账号、撤销会话并解除手机身份绑定。Flyway V36 释放此前状态为 `deleted` 的账号占用的手机号。保留活跃账号的手机号和账号数据归属。新用户按正常短信验证码流程注册并获得新 ID，旧训练记录继续归属原账号。 [注销服务](../../../../fitbest-server/src/main/java/com/ifitbest/server/module/user/UsersService.java) · [V36 迁移](../../../../fitbest-server/src/main/resources/db/migration/V36__release_deleted_account_phone_identities.sql)

**本地验收通过。** PostgreSQL 16 和 Redis 7 上，短信和密码注册修复前均返回 401，修复后均返回全新账号 ID。新账号的身高和出生年为空，训练目标为默认值，训练列表为空。原账号 access token 和 refresh token 均被拒绝，旧训练仍归原账号。V35 升级至 V36 后，已注销账号的手机号释放，原邮箱、活跃账号的手机号及训练记录仍可在数据库核对。首次复验中的测试重复发码触发限频，调整用例后 `mvn -B -q verify` 通过 127 项，7 项按配套环境条件跳过。 [注册与数据隔离测试](../../../../fitbest-server/src/test/java/com/ifitbest/server/module/TrainingSyncPostgresTest.java) · [V35 升级测试](../../../../fitbest-server/src/test/java/com/ifitbest/server/config/FlywayBaselinePostgresTest.java)

**2026-12-03 · 已授权生产发布。** 用户要求推送并部署手机号重新注册修复。发布前远端 `main` 为 `4f33a5f9`，V36 与主线迁移编号相容。公网健康为 `UP`，既有短信登录、密码注册和账号注销路由均存在。沿用主线 CI/CD，同一分支的前序器械资产部署完成后由流水线继续处理本次发布。发布后核对生产版本、迁移和接口可用性。 [前序主线流水线](https://github.com/shinelincx/fitbest/actions/runs/47281887102) · [[wiki/主题/构建发布与部署#CI 与发布]]

**生产发布和复验通过。** 太平洋时间 2026-12-03 23:22:28，部署任务确认 `2af147c3` 生效。首次 CI 的管理端语言标签用例超时，同提交重跑后全部校验和部署通过。23:22:55 公网健康为 `UP`，OpenAPI 中账号接口可用。匿名注销返回 401，两种注册入口的非法参数请求均返回 400。23:23:09 在生产 PostgreSQL 只读核对 V36 为成功，校验值 `1091964928`，已注销账号的手机号绑定为零。注册端到端使用隔离环境的合成验证码。 [生产部署任务](https://github.com/shinelincx/fitbest/actions/runs/47283109374/job/144884754680) · [生产迁移只读核对](https://github.com/shinelincx/fitbest/actions/runs/47288731588/job/144891680891) · [[raw/S08-Fitbest 用户端功能测试依据#2026-12-03 · 手机号重新注册生产结果]]

## 安卓 WebView 登录 H5 草案

2026-11-30 提出先交付自有 HTTPS 登录 H5，再由安卓应用嵌入，样式后续调整。安全评估建议首版仅接自有账号入口，WebView 只加载明确允许的 HTTPS 来源，正常校验证书，禁用通用原生桥接。登录仅服务 H5 时，会话由服务端通过 Secure、HttpOnly Cookie 管理并配套 CSRF 防护。当前 Web 代码使用令牌与本地存储，需要单独核对新入口的会话方案。若宿主也需要登录态，待确认后设计一次性短时授权码交换。第三方 OAuth 使用系统浏览器或 Custom Tabs。草案尚未实现，待确认登录态是否需要回到原生及发布域名。[Android WebView 安全指引](https://developer.android.com/privacy-and-security/risks/insecure-webview-native-bridges) · [RFC 8252](https://www.rfc-editor.org/rfc/rfc8252.html)

**首版联调入口。** 复用已部署的 [FitBest 手机站登录页](https://cloud.thinkfiter.com/fitbest/#/login)，2026-11-30 核对站点 HTTPS 返回 200，源码使用 HashRouter 和现有登录路由。用于 WebView 页面内登录，不包含宿主会话交接。真实账号在目标安卓 WebView 内的登录待验收。

## 线上接口文档

[FitBest Swagger UI](https://cloud.thinkfiter.com/swagger-ui/index.html#/) 是线上接口文档入口。2026-11-30 验证页面返回 HTTP 200。需要导入接口定义时可参考设备扫码登录契约中记录的 [OpenAPI JSON](https://cloud.thinkfiter.com/v3/api-docs)。

## 第三方设备扫码登录 H5

2026-11-30 实施范围为新增独立设备出码页，复用 A1 已有扫码协议。服务端在现有站点部署同源页面，第三方用设备序列号打开页面。首版会话留在页面内，第三方原生会话交接另行确定。验收检查序列号验证、出码、有效期、取消、授权领取和退出。

已新增独立页面 `rowing-console-simulator/device-login.html` 并接入静态站点构建清单。预定地址为 `/console/device-login.html?device=FB-TM-001`。线上同源器械查询返回 200，浏览器使用模拟 API 验证缺序列号、出码、取消、轮询领取、昵称展示和退出。全站本地构建在 HYROX 缺少 TypeScript 依赖处停止，设备扫码模块已单独打包验证。公网新页面和第三方 WebView 尚未上线验收。

**范围更新。** 第三方通用 H5 无需序列号或器械资料，使用 `deviceName` 出码。部署地址改为 `/console/device-login.html`。本机预览用线上 API 验证出码返回 200、二维码显示和取消操作，全程未请求器械资料。真实扫码领取仍待目标端联调。

**更正接入方向。** 用户确认第三方需要的是手机侧 H5，用户先登录 FitBest，再扫描第三方设备屏幕上的登录码并确认授权。此前独立出码页方案已撤回。新增 Web 路由 `/#/login/scan`，复用手机号、邮箱等现有登录和设备扫码授权，登录后回到扫码入口，不查询器械资料。生产构建成功，本机浏览器加载登录页通过。目标 WebView 相机、真实账号登录和设备领取待验收。

**本机验证码联调限制。** 本机预览来源 `http://127.0.0.1:4177` 经代理请求生产短信接口，返回 403 `Invalid CORS request`。用同一空请求体、生产站来源复核返回 400，已进入接口处理。未发送真实验证码。生产同源发布后复测，或由服务端在联调环境配置明确的本机来源白名单。

### 服务端上线交付

Issue #11 后续确认由独立 H5 自动出码，FitBest 手机端扫码并确认。独立页通过同源 `/api/v1` 领取并核对会话，Android 宿主只接收 `fitbest.login.succeeded` 及用户 ID、昵称。当前发布和验收以 [[wiki/主题/第三方安卓扫码登录H5接入文档#Issue 11 服务端交付|Issue 11 服务端交付]] 为准。以下为此前手机侧扫码页方案记录。 [Issue #11](https://github.com/shinelincx/fitbest/issues/11)

**早期设计。** 手机侧 H5 只有一个入口，未登录时展示登录表单，已登录时展示扫码按钮。相机和授权确认是弹层。H5 扫描第三方设备屏幕已有的登录码，验码并确认授权。独立出码页后来在 Issue #11 中恢复为正式方案。

**安卓宿主回调。** 在打开 H5 之前注册 `FitBestLogin` 消息监听，只接收部署 HTTPS 来源的主框架消息。H5 调用 `window.FitBestLogin.postMessage(JSON.stringify(payload))`。字段如下，回调用于界面和流程通知。第三方若需登录会话，仍由出码端通过 `poll` 领取。

| `type` | 回调字段 | 触发时机 |
| --- | --- | --- |
| `fitbest.login.succeeded` | `version: 1`、`user: { id, nickname }` | H5 已建立或恢复登录态 |
| `fitbest.device-login.authorized` | `version: 1`、`user: { id, nickname }`、`scanId` | 手机确认授权且服务端返回成功 |

**早期方案拟交付范围。**

- 发布包含 `/login/scan` 的 FitBest 手机 Web 构建，提供第三方 Android WebView 可打开的正式 HTTPS URL。建议 `https://cloud.thinkfiter.com/fitbest/#/login/scan`，以实际部署返回为准。
- 保证页面与既有验证码、登录、设备登录 `inspect`、`confirm` 接口同源可用，设备侧保持既有 `start`、`poll` 及取消契约。当前交付未要求新增接口。避免上线后继续使用本地预览来源，否则验证码请求可能被生产 CORS 拒绝。[设备扫码登录接口](../../../device-scan-login-api.md)
- 回传正式链接和联调结果。验收至少覆盖直达和刷新、实际收码登录、WebView 相机权限、扫码预览和授权、宿主收到两条回调、出码端轮询领取会话，以及过期二维码的提示。

**当时状态。** 手机侧 H5 和回调代码完成本地构建及路由检查，尚未进行真实验证码和安卓宿主验收。

## FB-TM-001 模拟训练闭环与挑战管理

### Issue 12 生产发布与验收

**已发布并通过生产复验 · 2026-11-30。** FB-TM-001 已使用提交 `fcb3eac` 对应的服务和 Web 资源。生产从 V20.2 增量迁移到 V20.3，兼容正常训练保存，未发布的 V21 和 V22 保留原顺序。使用生产 HTTPS 地址及隔离账号验收，运动数据由模拟器产生。 [Issue #12](https://github.com/shinelincx/fitbest/issues/12) · [生产发布](https://github.com/shinelincx/fitbest/actions/runs/46412948676)

- **媒体。** 正式 OSS 上验证三类内容与封面上传、预览、发布、A1 播放和下架。分段提示、实景速率联动、课程独立播放和空目录中的独立训练入口均通过。
- **训练与挑战。** 训练结果为 60 秒、100 米。回执丢失后重传得到原记录 ID，手机与后台各只查到同一条。距离计入 100 米，次数计入 1 次。删除撤分后重放返回 HTTP 410。公开团、私人团及团长操作通过。
- **收尾。** 恢复生产配置，关闭模拟验收写入，删除隔离训练账号，停用临时运营账号，清理测试条目与 7 个 OSS 测试对象。生产验收只用模拟器和浏览器。 [正式 OSS 与端到端验收](https://github.com/shinelincx/fitbest/actions/runs/46415690754) · [[raw/S06-构建与部署#2026-11-30 · Issue 12 生产部署及复验]]


### Issue 12 验收数据隔离补强

**实施前记录 · 2026-11-30。** 生产主流程已通过。对照 Issue #12 的复核发现，普通备份可丢失验收标记，删除后恢复可能将该条记录计为普通训练。个人纪录与连续训练仍读取含验收数据的记录集合。门店查询按普通训练用户确定范围，导致只有验收记录的账号漏查。后台行的分钟和公里显示还会抹去短训练的小数。拟沿用单机训练公开接口、手机历史与后台验收筛选，保护删除时的验收标记，普通备份和指标排除验收记录，后台按记录所属门店授权并以秒、米对账。保留普通训练备份恢复及统计口径。旧版在标记入库前已删除的键没有原训练类别，尚不能从删除键自身识别。 [Issue #12](https://github.com/shinelincx/fitbest/issues/12)

**已实现。** V20.4 为删除键增加验收标记，单条删除和批量清空均保护验收训练的客户端编号与服务端记录编号。普通备份解析排除标记数据，个人纪录、周报和连续训练复用普通统计集合。手机、后台筛选及验收 CSV 使用精确秒数和米数。门店及机构查询按验收记录所属门店校验。PostgreSQL 与 Redis 隔离测试已复现旧版恢复返回 200 和门店漏查，修复后验证两种编号恢复均返回 410、所属门店可查、其他门店不可查；手机备份回归和两个 Web 端的 TypeScript 检查通过。 [Issue #12](https://github.com/shinelincx/fitbest/issues/12)

**生产补强已通过。** 2026-11-30（太平洋时间）发布提交 29d7d27 和 V20.4。新版使用正式 OSS 及两个隔离训练账号复验三类媒体发布下架、60 秒及 100 米的单条记录、挑战计分、补传去重和删除后的备份恢复拒绝。验收写入已关闭，临时账号和样片已清理，生产服务状态为 UP。Windows 本地 Firefox 的既有器械门店表单测试在基线及修复后单独重跑均可复现失败，发布 CI 的 17 项后台浏览器测试通过。 [[raw/S06-构建与部署#2026-11-30 · Issue 12 数据隔离补强生产复验]] · [验收运行](https://github.com/shinelincx/fitbest/actions/runs/46426102401)

### 体测完整生日（待服务端支持）
现有个人资料仅支持出生年份。已请求服务端支持按 YYYY-MM-DD 保存、回显完整生日，并在 CM 绑定响应中返回同一日期；历史账号缺少月日时保留缺项。接口与真机联调待验收。[服务端工单 #16](https://github.com/shinelincx/fitbest/issues/16) · [CM 接入 #14](https://github.com/shinelincx/fitbest/issues/14)

2026-12-02 复核：远端 main 已支持个人资料完整生日编辑与保存，CM 绑定从用户档案读取生日。生产 OpenAPI 的 UpdateMeBody 和 CM Binding 均有 birthDate。此前仅支持年份的判断适用于旧本地版本。真机保存后重新扫码待验。[线上契约](https://cloud.thinkfiter.com/v3/api-docs)

### 体测记录展示
列表突出测量时间、体重与体脂率，详情分组展示测量指标。连续测量值统一保留一位小数，仅调整客户端显示。
已实现列表摘要与详情指标网格，心率和年龄显示整数。原生构建及真机覆盖安装通过，账号真实报告的视觉效果待核对。
新版设计将卡片内的指标网格改为自然换行的指标组，体重作为主读数，身高、年龄与性别作为辅助资料。
更新后的原生包已构建并覆盖安装；真实报告排版待现场核对。
本轮将结果标签统一放到日期右侧，区分颜色。手机详情限制每行指标数并扩大组间留白。
已验证 Android 构建、真机安装和启动。真实测量记录页面尚未目测。
本轮依据参考图，详情每个指标独立成卡，依次展示标题、数值和图标。
已完成双列指标卡、脂肪分析和基础指标分组。Android 构建、安装和启动通过，真实报告视觉验收待测。
指标图标按具体测量含义分配；同类指标在不同肢段保持一致。
按最新反馈，图标与标题在左上方同行展示，数值和单位位于右下方。
列表日期使用较大粗体，时间使用小号常规字重和次级色，沿用用户语言和本地时区。
日期与时间样式调整已通过 Android 构建。覆盖安装时无线 ADB 离线，重连超时，此版待真机验收。
按最新反馈撤回左侧图标方案，恢复上方标题、其下读数、右下图标；保留指标图标映射与列表时间样式。
恢复布局的 Android 包构建通过，已覆盖安装到真机。
详情顶部复用列表的日期和时间层级，测量类型靠右；身高、年龄、性别以次级底色分组，上方标签、下方数值，资料为空时隐藏分组。
Android 构建、覆盖安装及冷启动已通过，真实报告顶部视觉效果待现场确认。

### 编辑资料页布局
将头像与昵称放在首张卡片，性别、生日与身体数据放在第二张卡片。保留原生日期选择、校验和保存流程。
Android 构建、APK 资源检查、真机安装与启动通过。编辑页外观及实际保存尚未在真机复测。
根据反馈重做为头像编辑区与逐行内联编辑；减少背景色块，用分隔线和右对齐数值保持阅读顺序。
列表版已构建并覆盖安装至安卓真机，应用冷启动成功；实际资料编辑页外观待确认。
调整资料表单：增大头像与头部昵称，去除移除头像入口。资料行默认显示当前值，点按后才显示对应编辑控件，统一行高。
点按编辑版已通过 Android 构建、包内资源检查、真机覆盖安装与冷启动；尚未实际修改并保存账号资料。
个人中心把体测记录与门店门禁并列移入身份卡片底栏，分隔线区分资料和功能，两种账号展示分支共用入口，沿用原门禁平台限制。
Android 构建与 APK 资源核验通过，已安装并启动。
个人卡片底栏两项入口增大至最小 64px 高，图标 22px，标签 16px 半粗体。
放大版已通过 Android 构建及包内资源检查，真机覆盖安装、启动成功。
调整底栏：每个入口独立浅色圆角触控区，高度至少 72px；图标恢复 17px，文字恢复 14px 中等字重。
容器调整版已构建、核验包内资源并安装启动。
个人信息卡片的门禁入口改名为「门禁信息」，沿用原路由。

## 扫码授权设备名称

客户端仅在展示时去掉设备名末尾以间隔点分隔的 32 位十六进制标识，保留可读名称。授权仍使用原扫码会话。
验收：名称带标识和带正常间隔点的样例已核对；安卓包构建、覆盖安装及冷启动成功，真实扫码授权仍待现场核验。

### 体测记录详情入口
2026-12-04 需求：每条可点击的体测记录在右侧增加向下箭头指引，复用整卡详情链接。
补充需求：详情顶部摘要与下方指标字号落差过大；提高摘要读数权重、收小指标卡读数并统一单位层级。
安卓真机验收：列表 4 条记录均显示向下箭头，点击首条进入详情。顶部身高、年龄、性别实际字号 20px，下方指标读数 19px，页面无横向溢出。
修订：详情导航使用向右箭头；结果类型置于时间上方，头部资料增加留白，下方读数只比最初版本略小。
真机复验：4 条列表记录均有向右箭头，首条标签位于时间上方。详情头部资料为 23px，指标由上一版 19px 调为 28px（最初 30px），无横向溢出。

### 编辑资料打开时的数据来源
当前 EditProfile 从 AuthContext.user 初始化各字段；有本地会话缓存时，进入编辑页本身不重新读取服务端资料。2026-12-04 安卓真机从个人中心点击编辑，本次切页观测到 GET /me 请求数为 0。
修订方案：云端编辑入口等最新资料返回再初始化表单，失败可重试；游客使用本地资料。居中放大头像、增加行距，并修复字段收起后保存读取空节点导致的异常。
实施与真机：云端资料请求成功再显示可编辑字段，刷新失败可重试。104px 头像水平居中，字段行高至少 64px，移除橙色聚焦框。修复字段收起后读取空 input.validity 中断保存。安卓实测 GET /me 200 → 使用相同数值的不同小数格式提交 PATCH /me 200 → 返回个人中心 → 再进 GET /me 200；输入无框阴影，头像中心偏差 0px。
编辑交互修订：行内编辑改为主题弹窗，输入项单独输入、性别及生日单独选择。确认编辑草稿，取消丢弃本次弹窗修改，最终保存统一提交。
本轮编辑页面仅显示「生日」，移除独立出生年份行。生日弹窗选择年、月、日。Android debug 构建成功，安装时无线 ADB 离线，重连超时，本轮真机待验收。
修订：头像区域去除重复昵称，年月选择也使用应用内面板；复核弹窗确认到页面保存完整路径。
安卓真机已验证：头像下方无昵称文本，生日弹窗提供 127 个年份和 12 个月份，原生 select 数量为零。未改动点击保存显示「资料没有修改」。以等值身高改变小数格式，确认字段再保存，实际 PATCH /me 返回 200 并回到个人中心。

### 我的页面菜单样式

2026-12-04 用户要求本周目标、动作库与训练记录对齐门店服务和设置菜单。统一为左侧圆形图标、中间标题及说明、右侧箭头的整行入口。已设定的本周目标仍可在菜单下方查看进度。

安卓真机核对了三项入口与门店储物柜和设置的行样式，分别进入目标设置、动作库和训练记录。

### 返回我的页面时恢复滚动位置

2026-12-04 用户反馈子页面返回「我的」会回到页首。共用布局原先在路径变化时统一重置滚动。方案在离开「我的」时按账号保存内部滚动位置，返回时恢复，覆盖历史返回、显式跳转及同源动作库返回。其余页面继续按原有方式处理。内容异步加载时等可滚动高度足够后恢复。

TypeScript 检查和 8 项既有布局测试通过。安卓真机验证设置、储物柜的页头返回，本周目标的显式返回与动作库跨文档返回。储物柜从 330px 恢复至 330px，动作库跨文档回到距离原位 2px 内，进入设置时从页首开始。ADB 注入系统返回键未触发该页面导航，系统返回手势未验收。
需求更新：资料保存成功留在编辑页，以保存响应更新表单基线并提示已保存。
生日年/月分别用上下三角反映自身展开状态。云端真机核对 GET /me 200，体重及身高与页面一致；PATCH /me 200 后仍在编辑页且出现已保存提示。

## Issue 35 服务端协议扩展

**2026-12-06 · 实施前范围。** 普通设备注册保留原请求与回包。可选公钥登记以设备认证和绑定部署 HTTPS origin 的 Ed25519 持有证明为依据，登记状态独立于扫码登录。已登录成员的设备上传按原归属写入并返回稳定的报告 UUID。手机导入继续验签和隔离用户，保存签名当地日期，按整数截取正数身高，并以请求编号关联日志。规范和合成样例集中于版本化协议目录。 [[raw/S19-CM 体测接入需求与基线#2026-12-06 · Issue 35 服务端协议扩展需求]]

**验收及待核实。** 验证旧调用兼容、重复上传、跨账号访问、删除占位、密钥冲突、撤销和恢复、当地日期与身高截取，再发布生产。先前真机失败缺少原请求定位信息，三端真机联调由拟交付客户端和测试秤共同完成。 [[raw/S19-CM 体测接入需求与基线#2026-12-06 · Issue 35 服务端协议扩展需求]]

**服务端实现。** V42 为设备保存报告公钥撤销时间，为报告保存测量当地日期，并保留历史已配置的公钥别名和删除占位。迁移用已有停用时间初始化已停用设备的撤销状态。首版独立撤销操作仅清除公钥，启用设备上此前的独立撤销无法由数据库追溯。如旧导入记录缺少当地日期，同一用户提交原签名内容成功重试时可补齐。 [CM 报告协议 v1](../../../../docs/protocols/cm-report/v1/README.md) · [合成测试夹具](../../../../docs/protocols/cm-report/v1/vectors.json) · [V42 迁移](../../../../fitbest-server/src/main/resources/db/migration/V42__cm_report_protocol_v1.sql)

**本地验收通过。** PostgreSQL 和 Redis 隔离环境运行 Maven `verify`，158 项中 151 项通过、7 项按环境条件跳过。CM、扫码登录、协议夹具和 Flyway 升级合计 38 项全部通过。覆盖同一公钥并发登记、签名部署错误、持续撤销与管理员恢复、三种密钥状态下的普通扫码登录、稳定报告 UUID、跨账号隔离、删除占位、当地日期、跨生日年龄及 `174.5 → 174`。合成测试日志确认请求编号能关联内部验签拒绝原因，响应仍返回统一业务码。 [服务端发布提交](https://github.com/shinelincx/fitbest/commit/c8a8588360dadbb6e4f8b2062d24d10535888e99)

**历史故障复核。** 在生产保留的访问日志中找到首版的 HTTP 401 匿名探测，未找到可对应此前真机问题的请求。发布前 1 台已注册启用设备的报告公钥字段为空。本地已复验该状态在导入时返回 HTTP 403 `REPORT_UNAVAILABLE`，内部原因为 `KEY_NOT_ENROLLED`。此前真机的确切返回码和设备归属仍无直接证据。 [[raw/S19-CM 体测接入需求与基线#2026-12-06 · Issue 35 生产历史故障核对]] · [生产只读诊断](https://github.com/shinelincx/fitbest/actions/runs/47766171801/job/146451745504)

**已发布生产。** 太平洋时间 22:59:29 切换到 `c8a85883`。23:00:08 公网健康、注册及上报响应契约、已签名当地日期字段和鉴权拒绝行为复验通过。23:01:15 验证 V42 迁移、运行镜像和生产 HTTPS origin。生产已具备秤端自动公钥登记能力，复验时 1 台已注册启用设备尚未登记公钥。正式秤端取得 `ACTIVE` 回执、实体扫码、离线草稿恢复与查看码直达留待三端联合验收。 [[raw/S19-CM 体测接入需求与基线#2026-12-06 · Issue 35 服务端扩展生产发布]] · [生产部署日志](https://github.com/shinelincx/fitbest/actions/runs/47765464176/job/146455391455) · [生产迁移与配置只读核对](https://github.com/shinelincx/fitbest/actions/runs/47768404374/job/146458795724) · [生产 OpenAPI](https://cloud.thinkfiter.com/v3/api-docs)
### Issue 35 体测报告 App 缺口
2026-12-07 只读核对 App 源码。当前单槽草稿会使新扫码打开旧报告。按 draftId 改为多条草稿，补独立列表、单槽迁移、最近扫码控制页面、按条更新与账号环境隔离。当前已有扫码分流、档案冲突展示、两种保存方式和成功详情跳转。待补失败请求编号复制、暂存失败预览和三端真机回归。[[raw/S19-CM 体测接入需求与基线]]

实施范围已确认。以草稿 ID 定位和更新，原生安全存储、网页内存，暂存失败时保留会话预览。使用现有提交协议，验收重点为连扫、旧草稿和账号隔离。

实施完成。本次扫码使用草稿 ID 定位，支持多草稿、旧单条迁移、按条保存与移除、账号与环境隔离及暂存失败时的会话预览。导入错误支持复制请求编号。两个定向测试文件共 5 项通过，安卓调试包已安装启动并打开待导入列表。真实签名码导入、秤端查看码及三端正式验收待联调。

#### 待导入报告提示位置
用户要求将提示移至「我的」。计划放在个人资料卡下方，有可处理草稿时显示，首页扫一扫仍打开本次报告。

已移至「我的」个人资料卡下方，待导入列表返回「我的」。类型检查及 5 项定向测试通过。安卓安装成功并核对列表返回。使用真实有草稿数据检查提示样式待联调。

布局修订：待导入提示放在体测记录卡片正下方，使用轻量单行链接，取代独立菜单项。

「有报告待导入」已放在体测记录快捷卡正下方，有有效草稿时显示。类型检查通过，本次样式待真机复验。

单行提示版已安装并运行至真机「我的」页面。当前账号没有待导入草稿，有草稿时的显示仍待复验。

用户修订：提示位于卡片外，采用原首页的单行描边样式。

卡片外单行提示版已安装。当前账号暂无待导入草稿，提示显示待复验。

位置更正：待导入提示紧接顶部个人资料卡，位于健身资料之前。

位置修复已随安卓 1.0.5 安装。代码顺序已核对，待用真实草稿进行可见状态验收。

## 微信小程序快捷登录

2026-12-28（生产时区）排查计划。用户确认入口为微信小程序。当前服务端仅支持 OAuth，拟按 client 区分 wx.login 与原有 App、网页请求，沿用绑定手机号流程，隔离错误信息。待核实小程序请求、有效密钥和真实授权结果。[[raw/S02-服务端与契约]]


**代码已修复，生产登录待验。** POST /api/v1/auth/wechat/login 传 wx.login 的 code 和 client=miniprogram（兼容 miniapp、mini）。缺省 client 时，微信小程序来源 https://servicewechat.com/ 选择小程序协议，其余保留 app 默认行为。来源只用于路由，身份仍由微信验证。首次登录沿用手机号绑定。小程序优先成对读取 WECHAT_MINI_APP_ID 和 WECHAT_MINI_APP_SECRET，两项均空才复用 WECHAT_APP_ID 和 WECHAT_APP_SECRET。App 和网站仍用 OAuth。[[raw/S02-服务端与契约#微信小程序快捷登录]]

初测 4 项中 3 项失败，修复后 6 项微信测试和 9 项认证相关测试均通过。生产凭据比对通过，但微信返回 40125。须核对小程序后台对应的有效密钥。未取得小程序源码及真实授权码，未验证真机登录。[[raw/S02-服务端与契约#微信小程序快捷登录]]

## Apple 与 Google 原生快捷登录

2026-12-29 实施草案。按 [Issue 39](https://github.com/shinelincx/fitbest/issues/39) 第一阶段，仅接新版数据库，复用会话、资料和运动记录。优先使用平台验签后的提供方与 sub，防止客户端伪造身份。采用限流的一次性挑战，Apple 仅两个包，Google 仅环境指定的 Web 受众。新主体自动开户，遇新版同邮箱时返回短期票据，需原账号登录后确认，不自动合并。按主体事务锁防并发重复建号。待确认真机 nonce 传递、Google 配置、Apple 授权撤销与发布环境。[[raw/S02-服务端与契约]]

补充草案：纯平台账号没有密码或已验证联系方式，现有 DELETE /me 无法确认本人。增加仅限此类账号的独立注销挑战，验证同一主体后复用原注销事务。已设置密码或绑定联系方式的用户继续使用原路径。平台授权撤销仍需单独联调。

### 原生登录联调契约

本地实现，尚未发布。路径以 /api/v1/auth 为前缀，下面的 provider 分别替换为 apple 或 google。两个包同库，以提供方和验签通过的 sub 唯一定位用户，不把邮箱当作登录凭据，不读旧库。平台邮箱仅用于发现与现有邮箱账号的冲突，不自动添加邮箱登录方式。[[raw/S02-服务端与契约]]

1. 用户接受协议后 POST /{provider}/challenge，传空对象。返回 `{"challengeId":"<UUID>","nonce":"<随机字符串>","expiresIn":300}`。每 IP 每平台每分钟最多 30 次，含注销挑战。将 nonce 原样传入 SDK，令牌的 nonce 必须与返回值完全相等。取消不请求登录，重试或超时重新取挑战。不可使用缺少 nonce 的旧 SDK 凭据。
2. POST /apple/login 传 `{"challengeId":"<UUID>","identityToken":"<Apple ID token>","device":"trainer-ios"}`。POST /google/login 传 `{"challengeId":"<UUID>","idToken":"<Google ID token>","device":"trainer-android"}`。可省略 device。平台公钥、签名、签发方、受众、时效、主体及 nonce 校验通过后原子消费挑战。成功结构 `{"accessToken":"<脱敏>","refreshToken":"<脱敏>","user":{"id":"<UUID>","appleBound":true,"googleBound":false}}`，其余资料同已有登录。刷新和退出仍使用 /refresh、/logout。
3. 同邮箱冲突返回 HTTP 409，如 `{"code":409,"message":"APPLE_ACCOUNT_CONFLICT","bindTicket":"<UUID>","expiresIn":300}`。先使用新版原账号登录，可用已绑定手机号或邮箱验证码（existingOnly=true）、已有密码等。用户明确确认后携带该账号 Bearer 会话 POST /{provider}/bind，传 `{"bindTicket":"<UUID>"}`。返回用户资料。票据绑定平台和原账号，仅可用一次，不允许覆盖同类型绑定。即使后续 Apple 不再提供邮箱，待关联主体仍需完成核验。存在多条大小写冲突邮箱且无法唯一定位时不出票，据此转人工处理。
4. 有密码或手机号、邮箱的账号按原 DELETE /api/v1/me 核验。纯平台账号携带 Bearer 请求 POST /{provider}/deletion-challenge，重新授权，再携带同一账号 Bearer 请求 DELETE /{provider}/account，请求体与该平台登录一致。仅注销新版 FitBest 账号并撤销本地会话，保留原记录归属。普通登录挑战不能用于注销。未实现 Apple 平台授权码兑换、授权撤销。

错误响应 code 为 HTTP 状态，message 的业务标识前缀为 APPLE_ 或 GOOGLE_。401 TOKEN_INVALID、CHALLENGE_INVALID、TICKET_INVALID 或 ACCOUNT_INACTIVE，409 ACCOUNT_CONFLICT，429 RATE_LIMITED，503 LOGIN_UNAVAILABLE。参数校验 400、原会话失效和已有注销规则沿用项目错误响应。OpenAPI 在 /v3/api-docs。[[raw/S02-服务端与契约]]

部署需要 PostgreSQL V49、Redis、可访问两家官方公钥端点。Google 在各环境通过部署配置设置 GOOGLE_WEB_CLIENT_ID（Web 应用受众），空值停用 Google。Apple 固定 com.fitbest.www 与 com.testnow.www，不按客户端请求扩大范围；共享临时包标识不能区分同标识的其他应用。原生端核对实际签名、Apple 权限与主 App ID 分组、两包各自的 Google iOS 客户端及 Android Play 签名。首次验签无需提交私钥、Client Secret 或授权码。后续 Apple 撤销联调另需安排 Team ID、Key ID 与签名私钥的安全托管，禁止写入公开仓库和工单。[[raw/S02-服务端与契约]]

### 原生登录本地验收

2026-12-29 UTC，Maven 选定 5 组，49 项通过、4 项依赖完整客户端或 Web 构建跳过。原生登录 5 项覆盖 OpenAPI 十条路径、双包同主体、Google 并发建号、签名和声明错误、重放、邮箱冲突及再次缺邮箱、跨平台及重复票据、刷新、退出、纯平台注销与停用拒绝。设备登录 8 项含主动制造会话写入失败的回滚测试。邮箱 3 项、微信 6 项、训练同步与账号 27 项通过。尚未验证真实平台公钥访问、App SDK 回传、用户取消、真实分发包、跨包运动历史和外部授权撤销。未发布，无可用测试服务器日期。[[raw/S02-服务端与契约]]

### 原生登录生产发布

2026-12-29 用户授权发布 #39。计划以 main 手动触发 CI/CD，沿用当前主机配置，执行 V49 迁移并核对健康、OpenAPI、挑战及拒绝无效凭据。保留数据库密码保护，不替换凭据，不创建生产测试会员。Google Web 受众配置状态待线上核验。[[raw/S02-服务端与契约]]

**已发布，Google 未启用。** 2026-12-29 03:49 UTC，生产流水线与公网健康通过，十条路径已出现在 OpenAPI。Apple 挑战和拒绝无效令牌通过。Google 挑战返回 503 GOOGLE_LOGIN_UNAVAILABLE，按当前实现需配置 GOOGLE_WEB_CLIENT_ID 并重新部署。两端真实授权和 Apple 平台撤销未验。前文“尚未发布”仅描述开发时状态。[[raw/S02-服务端与契约#原生登录发布观测 2026-12-29]]

### Google 登录配置同步

2026-12-29 发布计划。用户已将 GOOGLE_WEB_CLIENT_ID 写入 GitHub Actions 的 FITBEST_PRODUCTION_ENV。上次发布沿用主机配置，未引入新增键。为避免整份替换影响数据库密码及主机专用配置，增加手动发布选项，仅将经过格式校验的 Google Web 受众同步至新版本，其余沿用当前主机值。保留原有密码检查、镜像校验与健康检查，禁止输出配置值。待验线上挑战与错误令牌拒绝。[[raw/S02-服务端与契约]]

**已生效，取代 03:49 的 Google 未启用结论。** 2026-12-29 04:29 UTC，手动发布 sync_google_client=true 从 FITBEST_PRODUCTION_ENV 提取单个受众，保留主机其余配置。配置提取样例通过；本地镜像下载测试首次受代理干扰，排除本地回环代理后部署保护测试 5 项通过。CI 三阶段成功。Google 挑战由 503 恢复为 300 秒有效，Apple 回归通过，均拒绝无效凭据。未用真实 Google 账号验证受众与 App 签名包匹配。[[raw/S02-服务端与契约#Google 受众同步 2026-12-29]]
