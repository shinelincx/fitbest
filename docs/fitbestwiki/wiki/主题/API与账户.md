---
type: topic
updated: 2026-11-30
sources:
  - "[[raw/S01-系统设计方案]]"
  - "[[raw/S02-服务端与契约]]"
  - "[[raw/S03-客户端实现]]"
  - "[[raw/S04-训练同步实现与测试]]"
  - "[[raw/S06-构建与部署]]"
  - "[[raw/S08-Fitbest 用户端功能测试依据]]"
---

# API 与账户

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

## 敏感操作与账号恢复

- `POST /me/security/code` 向当前账号已验证的手机号或邮箱发放一次性身份验证码。绑定或更换手机号时同时校验已有渠道与新号码。邮箱解绑需要已验证渠道，且受最后一种登录方式保护。密码账号使用原密码修改密码或确认注销，无密码账号注销时用已验证渠道确认。[[wiki/主题/用户端三模块评审与优化#实施记录]]
- 已登录账号通过 `POST /me/identities/email` 绑定邮箱，只提交新邮箱及发送到该邮箱的 `bind` 验证码。`PUT /me/password` 首次设密只提交新密码，已有密码时仍须提交原密码。两个端点都校验当前账号会话。此规则更新了三模块评审中的首次设置流程。[[wiki/主题/用户端功能测试用例#账号首次设置与端侧资料输入调整]]
- `PUT /me/identities/phone` 更换手机号，保留原账号和所属训练数据。找回流程在短信或邮箱登录请求传 `existingOnly: true`，验证码正确且联系方式已绑定账号时才登录。`PUT /me/password/recovery` 验证已有渠道并重设密码，撤销旧刷新会话。此前签发的访问令牌依自身有效期到期，当前浏览器会立即退出并要求重新登录。[[wiki/主题/用户端三模块评审与优化#实施后的业务口径]]
- 注销后账号停用，访问凭证与刷新凭证失效。云端训练记录保留，账号无法继续读取。本机记录、备份和分享按原存储位置处理。会话自然失效时保留本机记录归属和待同步队列，重新登录后按账号补传。[[wiki/主题/用户端三模块评审与优化#实施记录]]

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
