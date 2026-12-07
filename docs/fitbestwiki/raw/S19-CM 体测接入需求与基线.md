# S19 · CM 体测接入需求与基线

## 2026-12-01 · 需求来源

- Issue #14 首轮要求复用 Fitbest 原生设备扫码，实现设备成员绑定和六个乐福 `/cm` 接口，处理换人补传、重复上传和删除，并提供联调核对入口。检索时 Issue 为开放状态，未发现补充评论。 [GitHub Issue #14](https://github.com/shinelincx/fitbest/issues/14)
- 用户在本次对话要求实现服务端接口，将体测数据独立结构化存储，并在用户端和后台提供查看入口。用户同时要求使用 grilling 和 domain-modeling 评审方案。此段为用户需求的来源记录。
- Issue #11 的 H5 方案提供第三方 WebView 扫码结果通知，CM 原生设备会话的交付与验收另由 Issue #14 定义。 [GitHub Issue #11](https://github.com/shinelincx/fitbest/issues/11) · [Fitbest 设备扫码接口](https://github.com/shinelincx/fitbest/blob/efb862f5080070f3043a3dc4ddc5fe4d1cba0b06/docs/device-scan-login-api.md)

## 2026-12-01 · 源码基线

- 工作区基准提交为 `efb862f5080070f3043a3dc4ddc5fe4d1cba0b06`，本地已知 `origin/main` 为 `35abb9e43dfaca66dd143d6b4148f8281b7b984c`。工作区存在进行中的其他改动，数据库迁移编号需按实施分支的实际历史选取。
- 扫码 `start` 可验证台账中器械处于启用状态，扫码申请只保存显示名。领取成功签发常规用户会话。设备 SN 和会话的可信关联尚需建立。 [DeviceLoginService.java](https://github.com/shinelincx/fitbest/blob/efb862f5080070f3043a3dc4ddc5fe4d1cba0b06/fitbest-server/src/main/java/com/ifitbest/server/module/auth/DeviceLoginService.java)
- 主档案当前返回 `gender`、`birthYear`、`heightCm` 等字段。手机编辑页支持出生年份，完整生日暂无来源。 [Profiles.java](https://github.com/shinelincx/fitbest/blob/efb862f5080070f3043a3dc4ddc5fe4d1cba0b06/fitbest-server/src/main/java/com/ifitbest/server/common/util/Profiles.java) · [EditProfile.tsx](https://github.com/shinelincx/fitbest/blob/efb862f5080070f3043a3dc4ddc5fe4d1cba0b06/fit-best-trainer/src/pages/profile/EditProfile.tsx)
- 后台现有用户范围可按门店训练记录推导。这个规则无法表达一位用户在不同门店分别体测时的记录查看权限。 [AdminService.java](https://github.com/shinelincx/fitbest/blob/efb862f5080070f3043a3dc4ddc5fe4d1cba0b06/fitbest-server/src/main/java/com/ifitbest/server/module/admin/AdminService.java)

## 2026-12-01 · 厂商资料核对

乐福开放平台只返回入口，飞书两份指南正文未能读取。当前字段和响应契约来自 Issue #14，设备自定义请求头能力、全量 BodyFat、单位与状态样本、Android 交付版本和实际待传队列行为仍需证据。 [乐福开放平台](https://uniquehealth.lefuenergy.com/unique-open-web/#/doc/cm) · [自有平台接入指引](https://xinzhiyun.feishu.cn/docx/Ijcsd4E0zof0EOx8tA6cbE6Snwe) · [乐福 CM 接口指南](https://xinzhiyun.feishu.cn/docx/VGNgdrJCEoYVMjxxVCWc4ggYnZh)

后续从飞书页面内嵌内容核对到指南版本 2026-11-09，以及原版设备请求未定义签名、设备密钥或专用设备凭据。该指南说明设备注销后清理本机并重启。Fitbest 云端历史按已确认的归档规则保留。 [乐福 CM 接口指南](https://xinzhiyun.feishu.cn/docx/VGNgdrJCEoYVMjxxVCWc4ggYnZh)

## 2026-12-01 · 首轮用户确认

- 用户回复「全部按建议」，确认逐台设备验证、本人测量、可选完整生日与仅称重降级、删除及注销口径、本人和平台管理员查看范围。

## 2026-12-01 · 生产发布与复验

- `main` 提交 `64853de2f84c907a2a9b39a0a70f37ff37ede581` 的构建、镜像发布和生产部署均通过。部署日志在太平洋时间 19:44:40 标记目标版本已验证，任务在 19:44:43 完成。 [部署流水线](https://github.com/shinelincx/fitbest/actions/runs/46802859677) · [部署日志](https://github.com/shinelincx/fitbest/actions/runs/46802859677/job/143196776183)
- 19:45 公网健康返回 `UP`。OpenAPI 包含全部六个根路径乐福接口、成员绑定及用户端和后台查询。裸请求的双端查询各返回 401，后台兼容前缀同样返回 401。合成设备注册在缺凭据时返回业务 403，携带合成凭据但未登记时返回业务 402，未写入数据。 [健康探针](https://cloud.thinkfiter.com/actuator/health) · [线上 OpenAPI](https://cloud.thinkfiter.com/v3/api-docs)
- 用户端入口加载 `index-Cu6jdGVy.js`，后台加载 `index-CmXJmwd8.js` 和 `body-measurements-CH6N1Kqj.js`。Firefox 对手机和后台体测路由分别观察到登录跳转。 [手机入口](https://cloud.thinkfiter.com/fitbest/#/profile/body-measurements) · [后台入口](https://cloud.thinkfiter.com/fit-best/body-measurements)

## 2026-12-03 · 秤端补录需求

- Issue #18 的可见版本更新时间为 `2026-12-04T01:41:35Z`（太平洋时间 12 月 3 日），状态为开放，检索时无评论。后端提供专用 PATCH，按字段补齐本人主档案，保持绑定 UID 并返回可补项。 [GitHub Issue #18](https://github.com/shinelincx/fitbest/issues/18)
- 实施基线为 `025f93f01f2da1bb66130bd5db2f77b8cb8038df`。手机档案更新和扫码领取已使用用户行锁。既有成员绑定复用设备、会话和档案数据。 [成员绑定源码](https://github.com/shinelincx/fitbest/blob/025f93f01f2da1bb66130bd5db2f77b8cb8038df/fitbest-server/src/main/java/com/ifitbest/server/module/cm/CmMeasurements.java) · [手机档案服务源码](https://github.com/shinelincx/fitbest/blob/025f93f01f2da1bb66130bd5db2f77b8cb8038df/fitbest-server/src/main/java/com/ifitbest/server/module/user/UsersService.java)

## 2026-12-03 · 秤端补录生产结果

- `13943dc14df01379755951aaf1cdd083c7330e7a` 推送主线后，构建和测试、镜像发布、生产部署均成功。生产任务在太平洋时间 18:26:15 输出 `Production deployment verified`，18:26:16 完成。 [发布流水线](https://github.com/shinelincx/fitbest/actions/runs/47249109477) · [部署任务](https://github.com/shinelincx/fitbest/actions/runs/47249109477/job/144763816431)
- 18:26:32 从公网验证健康为 `UP`。生产 OpenAPI 含补录五个字段、设备密钥和 Bearer，以及两条路由共享的绑定响应字段。两条路由的匿名 JSON 请求均返回 HTTP 401，错误体含 `code` 与 `message`。 [健康探针](https://cloud.thinkfiter.com/actuator/health) · [生产 OpenAPI](https://cloud.thinkfiter.com/v3/api-docs)

## 2026-12-04 · 手机扫码导入报告需求

- Issue #35 的可见版本更新于 `2026-12-04T08:29:03Z`，状态开放，初次检索无评论。用户要求按 Issue 补齐后端接口。提交 `1264f7eb8630c4811da13a41d7c528e061ce16e7` 的 Java 服务已有设备上传及用户与管理端查询，设备签名和手机报告写入尚缺。 [Issue #35](https://github.com/shinelincx/fitbest/issues/35) · [持久化基线](https://github.com/shinelincx/fitbest/blob/1264f7eb8630c4811da13a41d7c528e061ce16e7/fitbest-server/src/main/resources/db/migration/V26__cm_body_measurements.sql)
- 对于待冻结的二维码格式和时效，用户回复「采用后端 v1 草案（推荐）」。具体字段、编码、签名和时效在 [[wiki/主题/API与账户#报告码签名与平台配置]] 维护。

## 2026-12-04 · 手机扫码导入后端验收

- 隔离 PostgreSQL 16 与 Redis 7 完成 27 项 CM、设备扫码和 Flyway 专项测试。V36 升级至 V37 保留既有回传来源、旧记录和删除占位。覆盖手机 Token、码签名、资料冲突、仅称重、跨账号竞争、同账号重试和后台查询。相同代码的 `mvn -B -q verify` 复跑共 132 项通过、7 项跳过。秤端与 App 真机链路待联调。 [[wiki/主题/API与账户#手机扫码导入实施与验收]]

## 2026-12-04 · 手机扫码导入生产结果

- 主线提交 `f5f034ad3dd597b4b49261abd2ce5ac138505f4f` 的首轮构建和测试、镜像发布及生产部署成功。服务端与浏览器客户端集成 137 项通过、3 项按环境条件跳过。太平洋时间 01:35:44 确认目标镜像，01:35:47 部署任务结束。 [发布流水线](https://github.com/shinelincx/fitbest/actions/runs/47303470001) · [部署任务](https://github.com/shinelincx/fitbest/actions/runs/47303470001/job/144948785433)
- 01:36:22 公网健康为 `UP`。OpenAPI 包含导入、设备公钥管理、来源筛选值 `DEVICE_UPLOAD` 和 `MOBILE_QR_IMPORT`。匿名导入返回 401 与 `LOGIN_REQUIRED`，响应含 `no-store`。匿名后台查询返回 401。01:36:35 只读任务确认服务镜像版本、V37 成功与校验值 `901856573`，并验证报告来源、公钥字段及相关约束。 [生产 OpenAPI](https://cloud.thinkfiter.com/v3/api-docs) · [只读核对任务](https://github.com/shinelincx/fitbest/actions/runs/47308080068/job/144956103844)

## 2026-12-04 · 手机扫码导入体测报告

Issue #35 在 2026-12-04 16:29（北京时间）的版本为开放、无评论。需求为 App 识别 CM 离线报告码，按本人当前会话确认，安全暂存和重试，按拟议的手机写入接口归档及处理档案差异。Issue 给出 `FB-CM-REPORT:v1.` 前缀和请求响应草案，签名载荷的编码与数据字段仍待 CM 秤端和 FitBest 服务端冻结。用户授权实现 App。 [Issue #35](https://github.com/shinelincx/fitbest/issues/35)

同日远端主线已记录 `f5f034ad3dd597b4b49261abd2ce5ac138505f4f` 的服务端上线。重新读取生产 OpenAPI，确认 `POST /api/v1/me/body-measurements/import` 存在，报告码上限 2800 字符，支持两种保存方式以及 `409` 结构化冲突。App 对照固定版本中已冻结的编码，而非 Issue 的草案。 [生产复验记录](https://github.com/shinelincx/fitbest/commit/07d6af6933) · [生产 OpenAPI](https://cloud.thinkfiter.com/v3/api-docs)

用户补充秤端报告页照片，页面标明「FitBest 联调预览 · 当前扫码暂不能保存」。本地识别到 v1 前缀、四段编码，末段解码后为 71 字节。照片内容、报告载荷和签名未归档。

正式秤端码联调前，用户要求在 App 加一个临时悬浮按钮，用虚拟数据查看扫码后的流程。

用户反馈演示的「确认保存完整报告」点击后未看到反馈，并询问已登录和未登录时的归档账号展示方式。

用户明确反馈场景为已经出现档案差异，再点击保存仍没有可见进展。

用户确认演示测试通过，请求移除演示，后续使用正式扫码功能。

## 2026-12-04 · Issue 35 的三端协议更新

北京时间 18:47 的 Issue #35 正文列出三端差异，检索时仍开放且无评论。CM 联调包已使用四段 P-256 与 zlib 载荷，Issue 要求确定与现有三段 Ed25519 的兼容策略，并约定秤注册时的公钥回执、测量上传回包的 `reportId` 及已绑定报告的查看码。有效期起算与正式联调样例仍待双方确认。 [Issue #35](https://github.com/shinelincx/fitbest/issues/35)

用户授权补齐 App 能独立实现的部分。再次核对时 Issue 正文与远端主线未变化。

## 2026-12-06 · Issue 35 服务端协议扩展需求

GitHub Issue #35 更新于 2026-12-06 18:32（太平洋时间）。要求三端对齐 Ed25519 v1，服务端区分普通注册与公钥回执、原设备上传幂等返回报告 ID、保存测量当地日期，并对导入失败提供可按请求编号定位的内部原因。真机曾提示报告暂不可导入，该次 HTTP 回包、请求编号与公钥状态待核对。 [Issue #35](https://github.com/shinelincx/fitbest/issues/35)

## 2026-12-06 · Issue 35 生产历史故障核对

太平洋时间 22:44:50，对 12 月 4 日起可读的 11 份访问日志核对手机报告导入路由。唯一匹配是 12 月 4 日 01:36:20 的 HTTP 401，与首版发布时的匿名验证相符。正在运行的旧服务容器从 12 月 6 日 22:16:21 启动，未记录导入请求。数据库只读统计显示，已注册且未停用的 CM 设备共 1 台，持有报告公钥的为 0 台，旧的报告公钥撤销审计为 0 条。日志证据无法恢复那次真机回包或对应 SN。 [生产只读诊断](https://github.com/shinelincx/fitbest/actions/runs/47766171801/job/146451745504)

## 2026-12-06 · Issue 35 服务端扩展生产发布

太平洋时间 22:59:29，生产流水线确认运行提交 `c8a8588360dadbb6e4f8b2062d24d10535888e99`。首轮后台浏览器用例超时，整条流水线重跑通过，其中浏览器验收 39 项通过，服务端与浏览器集成 159 项中 156 项通过、3 项跳过。23:00:08，公网健康为 `UP`，OpenAPI 显示公钥回执、UUID 报告 ID 和当地日期。合成未登记设备返回 HTTP 200、业务 402，匿名导入返回 HTTP 401 `LOGIN_REQUIRED`。23:01:15，只读核对确认在用镜像提交、公钥证明使用的生产 HTTPS origin、V42 成功记录、校验值 `-256215406`、两列及撤销约束。已注册启用的 CM 设备仍为 1 台，已登记报告公钥为 0 台。 [构建与测试日志](https://github.com/shinelincx/fitbest/actions/runs/47765464176/job/146451276631) · [生产部署日志](https://github.com/shinelincx/fitbest/actions/runs/47765464176/job/146455391455) · [生产迁移与配置只读核对](https://github.com/shinelincx/fitbest/actions/runs/47768404374/job/146458795724)
2026-12-07 查阅 [Issue 35](https://github.com/shinelincx/fitbest/issues/35) 正文第 2.4 节及三端验收清单，对照 App Home、BodyReportImport 源码。
