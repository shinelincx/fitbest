# FitBest CM 报告协议 v1

本目录维护秤端、App 和服务端共用的版本契约。[Issue #35](https://github.com/shinelincx/fitbest/issues/35) · [合成测试夹具](vectors.json)

## 设备注册和公钥回执

`POST /cm/register` 使用 JSON UTF-8，携带 `accountId` 和 `X-Fitbest-CM-Key` 请求头，body 的 `accountId` 须等于已登记设备 SN。普通注册只发 `{"accountId":"<SN>"}`，成功回包数据包含 `accountId`、`userName="main"`、`userType=0`、`userMode=2`。普通扫码登录可立即使用。

秤后台另发一次注册请求，增加 `reportSigning` 对象。四个字段为整数 `qrVersion=1`、`keyId`、`publicKey`、`proof`。公钥为 Ed25519 的 X.509 SPKI DER，按无填充 Base64URL 编码。对 DER 做 SHA-256，取前 16 字节并以 32 位小写十六进制编码为 `keyId`。用同一私钥对下列 ASCII 原文签名，签名固定 64 字节，按无填充 Base64URL 编码为 `proof`。

```text
FB-CM-KEY:v1.<originB64>.<accountIdB64>.<keyId>
```

前两段分别是规范 HTTPS origin 和 SN 的 UTF-8 无填充 Base64URL。origin 由部署配置 `PUBLIC_BASE_URL` 提取，主机名小写，缺省或 443 端口省略，无路径和尾斜杠。生产 origin 为 `https://cloud.thinkfiter.com`。秤按 origin、SN、keyId 记录 `ACTIVE` 回执。每台设备和部署使用独立报告密钥，导入码 v1 通过对应部署的设备公钥验证归属。

认证及普通注册成功时外层 `code=200`。报告登记结果位于 `data.reportSigning`，普通注册省略该对象。已识别版本回传 `qrVersion`，`ACTIVE` 回传已核验的 `keyId`。设备鉴权失败及整台设备停用沿用既有设备业务码。

| 状态 | 含义 |
| --- | --- |
| `ACTIVE` | 公钥已生效。同一公钥和有效证明可重试。 |
| `KEY_CONFLICT` | 本设备已有另一公钥，或该公钥已归入其他设备。 |
| `REVOKED` | 当前设备的报告能力已被撤销，由平台管理员恢复或换钥。 |
| `INVALID_KEY` | 公钥格式、规范编码或指纹错误。 |
| `INVALID_PROOF` | 持有证明格式、签名、设备或部署 origin 不符。 |
| `UNSUPPORTED_QR_VERSION` | 缺少可识别的版本或该版本尚未支持。 |

平台管理员沿用 `PUT/DELETE /api/v1/admin/cm-devices/{deviceSn}/report-signing-key`。已配置的旧公钥编号继续可用，同一公钥也可使用规范指纹。撤销持续到管理员重新配置，保留普通注册和设备上传能力。

## 导入码与指标

整码为 `FB-CM-REPORT:v1.<payload>.<signature>`，最多 2800 个 ASCII 字符。`payload` 是未压缩 UTF-8 JSON 的无填充 Base64URL。签名覆盖版本头、其后一个点及载荷段的原始 ASCII 字节。签名为 64 字节 Ed25519，编码后恰好 86 字符。客户端保留扫描得到的原始文本。旧乐福微信查看码沿其原有入口处理，未知版本和四段 P-256 预览码会被 v1 导入拒绝。

| 字段 | 类型与约束 |
| --- | --- |
| `kind`、`version` | 字符串 `CM_REPORT` 和整数 `1`。 |
| `deviceSn`、`infoId`、`keyId` | 设备 SN 最长 100 字符，测量 ID 最长 120 字符。设备和测量 ID 不含控制字符、斜杠或逗号，两端无空白。重新出码沿用同一 `infoId`。使用登记回执的公钥 ID。 |
| `sourceRole`、`resultType` | 秤对 `GUEST` 或 `LOCAL_PROFILE` 的完整体测出 `composition` 导入码。已登录成员使用设备回传。服务端兼容既有 v1 的 `weight_only` 载荷。 |
| `measuredAt`、`measurementLocalDate` | 原测量 Unix 毫秒整数，范围 1 至 253402300799999。测量当地日期为实际日历日期 `YYYY-MM-DD`，须在该测量时刻的 UTC-12 到 UTC+14 日期范围内。 |
| `issuedAt`、`expiresAt` | Unix 毫秒整数，同上范围。`measuredAt ≤ issuedAt < expiresAt`，有效期至多 7 天。服务端容许签发时间最多超前 5 分钟。 |
| `sex`、`ageAtMeasurement`、`heightCm` | 完整报告必填。档案快照使用整数，性别 0 女、1 男，周岁 10–99，身高 90–220 cm。 |
| `weightKg`、`metrics` | 体重单位 kg，范围 `(0,500]`。完整报告需要 `metrics.fat > 0`。指标缺项省略，JSON 字段须唯一，使用下表白名单。 |

| 指标 | 单位 | 允许范围 |
| --- | --- | --- |
| `bmi`、`visceralFat`、`bodyScore` | 无量纲 | 0–200 |
| `fat`、`musclePercentage`、`waterPercentage`、`proteinPercentage`、`vfPercentage` | % | 0–100 |
| `bodyFatKg`、`muscleKg`、`skeletalMuscleKg`、`waterKg`、`waterICWKg`、`waterECWKg`、`proteinKg`、`mineralKg`、`boneKg`、`loseFatWeightKg` | kg | 0–500 |
| `bmr` | kcal | 0–15000 |
| `bodyAge` | 岁 | 0–150 |
| `heartRate` | 次/分钟 | 1–300，整数 |
| `bodyFatKg{分段}`、`muscleKg{分段}` | kg | 0–500 |
| `bodyFatRate{分段}`、`muscleRate{分段}` | % | 0–1000，沿用 v1 允许边界 |

分段为 `LeftArm`、`RightArm`、`LeftLeg`、`RightLeg`、`Trunk`。范围包含端点，`fat` 作完整报告资格判断时须为正数。

## App 导入、查看和错误

App 使用手机登录 Bearer 调用 `POST /api/v1/me/body-measurements/import`，提交原始 `qrPayload`、`saveMode` 及 UUID `requestId`。网络重试保持相同请求编号。有效编号随处理结果从 `X-Request-Id` 回传。成功返回 `reportId`、`resultType`、`alreadyImported`，同账号、同一测量和原内容重试返回原报告和实际归档类型。签发时间、有效期和公钥 ID 可按原测量重新签发。归属由手机登录会话确定。

`SAVE_FULL` 检查实际快照、当前档案性别、测量当地日的周岁及正数身高的整数厘米部分，`174.5 → 174`。`SAVE_WEIGHT_ONLY` 归档原测量时间、当地日期和体重。两种模式均只归档报告。列表和详情沿用 `GET /api/v1/me/body-measurements[/{id}]`，导入当地日期从列表行或详情的 `summary.measurementLocalDate` 读取，历史记录或设备上报缺少该数据时为 null。

| HTTP | 错误码 | 处理 |
| --- | --- | --- |
| 400 | `INVALID_REPORT_PAYLOAD` | 核对格式、版本、时间，必要时重新出码。 |
| 401 | `LOGIN_REQUIRED` | 手机重新登录并核对账号。 |
| 403 | `REPORT_UNAVAILABLE` | 确认秤端报告状态，可向支持人员提供请求编号。具体原因仅在内部日志。 |
| 409 | `PROFILE_REVIEW_REQUIRED` | `conflicts[]` 返回字段、测量值、档案值、原因。字段为 `sex`、`ageAtMeasurement`、`heightCm`，原因为 `PROFILE_MISSING`、`VALUE_MISMATCH`。 |
| 409 | `REPORT_ALREADY_CLAIMED`、`REPORT_CONTENT_CONFLICT` | 分别提示已归属、内容冲突。 |
| 410 | `REPORT_CODE_EXPIRED`、`REPORT_DELETED` | 分别提示重新出码、记录已删除。 |
| 422 | `REPORT_DATA_INCOMPLETE` | 选择仅保存实测体重或重测。 |

已登录秤端用户走 `POST /cm/bodyData`，归属由 `(deviceSn, cmUid)` 的原绑定确定。初次写入和相同内容重试都返回 `{"code":200,"msg":"success","data":{"reportId":"<UUID>"}}`。同键不同内容业务码为 409，记录或占位已删除为 410，沿用 HTTP 200 的设备业务响应。收到 ID 后，秤可显示下列查看码，App 校验 origin 后使用当前账号读取本人报告。

```json
{"type":"fitbest.cm-report-view","version":1,"audience":"https://cloud.thinkfiter.com","reportId":"00000000-0000-4000-8000-000000000035"}
```

## 合成夹具

`vectors.json` 同时提供签名字节、完整登记和同步回包、跨时区生日档案、满指标导入码、查看码及版本拒绝样例。二维码时间固定，进行验签和日期测试时使用其中的 `asOf`，接入真实服务端时按当前时间生成新的测试签名。所有标识和测量数据均为合成数据。
