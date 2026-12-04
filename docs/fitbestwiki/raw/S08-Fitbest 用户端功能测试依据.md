# S08 · Fitbest 用户端功能测试依据

- 收录于 2026-11-18
- 仓库 `shinelincx/fitbest`
- 固定版本 `95c5ca3b472912c08e55208eb4348c87198baef3`

以下仓库文件用于核对 `/fitbest/` 手机 Web 与其 PWA 的用例预期。线上发布提交待确认。

## Web 入口、首页与部署

- [`fit-best-trainer/src/main.tsx`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/main.tsx)
- [`fit-best-trainer/src/App.tsx`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/App.tsx)
- [`fit-best-trainer/src/components/Layout.tsx`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/components/Layout.tsx)
- [`fit-best-trainer/src/pages/Home.tsx`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/pages/Home.tsx)
- [`fit-best-trainer/src/mock/data.ts`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/mock/data.ts)
- [`fit-best-trainer/src/utils/activity.ts`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/utils/activity.ts)
- [`race-trainer-shared/sso.ts`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/race-trainer-shared/sso.ts)
- [`fit-best-trainer/vite.config.ts`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/vite.config.ts)
- [`fitbest-server/src/main/java/com/ifitbest/server/common/web/SiteRootController.java`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fitbest-server/src/main/java/com/ifitbest/server/common/web/SiteRootController.java)

## 账户、资料和偏好

- [`fit-best-trainer/src/pages/Auth.tsx`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/pages/Auth.tsx)
- [`fit-best-trainer/src/context/AuthContext.tsx`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/context/AuthContext.tsx)
- [`fit-best-trainer/src/utils/auth.ts`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/utils/auth.ts)
- [`fit-best-trainer/src/utils/image.ts`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/utils/image.ts)
- [`fit-best-trainer/src/api/client.ts`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/api/client.ts)
- [`fit-best-trainer/src/pages/Profile.tsx`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/pages/Profile.tsx)
- [`fit-best-trainer/src/pages/profile/EditProfile.tsx`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/pages/profile/EditProfile.tsx)
- [`fit-best-trainer/src/pages/profile/Identities.tsx`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/pages/profile/Identities.tsx)
- [`fit-best-trainer/src/pages/profile/Security.tsx`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/pages/profile/Security.tsx)
- [`fit-best-trainer/src/pages/profile/Settings.tsx`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/pages/profile/Settings.tsx)
- [`fit-best-trainer/src/pages/profile/Notifications.tsx`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/pages/profile/Notifications.tsx)
- [`fit-best-trainer/src/pages/profile/About.tsx`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/pages/profile/About.tsx)
- [`fit-best-trainer/src/i18n/index.ts`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/i18n/index.ts)
- [`fitbest-server/src/main/java/com/ifitbest/server/module/auth/AuthController.java`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fitbest-server/src/main/java/com/ifitbest/server/module/auth/AuthController.java)
- [`fitbest-server/src/main/java/com/ifitbest/server/module/auth/AuthService.java`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fitbest-server/src/main/java/com/ifitbest/server/module/auth/AuthService.java)
- [`fitbest-server/src/main/java/com/ifitbest/server/infra/redis/RedisCodeService.java`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fitbest-server/src/main/java/com/ifitbest/server/infra/redis/RedisCodeService.java)
- [`fitbest-server/src/main/java/com/ifitbest/server/module/user/MeController.java`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fitbest-server/src/main/java/com/ifitbest/server/module/user/MeController.java)

## 连接、扫码与训练

- [`fit-best-trainer/src/context/DeviceContext.tsx`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/context/DeviceContext.tsx)
- [`fit-best-trainer/src/pages/Discover.tsx`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/pages/Discover.tsx)
- [`fit-best-trainer/src/pages/Machines.tsx`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/pages/Machines.tsx)
- [`fit-best-trainer/src/components/ScanSheet.tsx`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/components/ScanSheet.tsx)
- [`fit-best-trainer/src/platform/nfc.ts`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/platform/nfc.ts)
- [`fit-best-trainer/src/components/ConsolePanel.tsx`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/components/ConsolePanel.tsx)
- [`fit-best-trainer/src/pages/MachineTrain.tsx`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/pages/MachineTrain.tsx)
- [`fit-best-trainer/src/pages/Strength.tsx`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/pages/Strength.tsx)
- [`fit-best-trainer/src/pages/PinTrain.tsx`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/pages/PinTrain.tsx)
- [`fit-best-trainer/src/pages/Pins.tsx`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/pages/Pins.tsx)
- [`fit-best-trainer/src/hooks/useSmartPin.ts`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/hooks/useSmartPin.ts)
- [`fit-best-trainer/src/mock/pinMachines.ts`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/mock/pinMachines.ts)
- [`fit-best-trainer/src/utils/strength.ts`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/utils/strength.ts)

## 记录、备份与分享

- [`fit-best-trainer/src/api/index.ts`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/api/index.ts)
- [`fit-best-trainer/src/pages/Records.tsx`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/pages/Records.tsx)
- [`fit-best-trainer/src/pages/profile/Data.tsx`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/pages/profile/Data.tsx)
- [`fit-best-trainer/src/components/ShareSheet.tsx`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/components/ShareSheet.tsx)
- [`fit-best-trainer/src/components/WeeklyShareSheet.tsx`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/components/WeeklyShareSheet.tsx)
- [`fit-best-trainer/src/pages/SharePage.tsx`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/pages/SharePage.tsx)
- [`fit-best-trainer/src/utils/share.ts`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/src/utils/share.ts)
- [`fit-best-trainer/tests/offline-machine-session.test.ts`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/tests/offline-machine-session.test.ts)
- [`fit-best-trainer/tests/cloud-training-data.test.ts`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/tests/cloud-training-data.test.ts)
- [`fit-best-trainer/tests/strength-ownership.test.ts`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/tests/strength-ownership.test.ts)
- [`fit-best-trainer/tests/pwa-layout.test.tsx`](https://github.com/shinelincx/fitbest/blob/95c5ca3b472912c08e55208eb4348c87198baef3/fit-best-trainer/tests/pwa-layout.test.tsx)

## 线上观测

- 2026-11-18 09:55–10:02（Asia/Singapore），Fitbest 用户端返回 `308` 后到达 `/fitbest/`，目标返回 `200`，HTML 引用 `./assets/index-B-RUrTRD.js`。Chrome 无头浏览器使用 390 × 844 视口和空白游客配置，可见三个底部导航，浏览器报告 Service Worker scope 为 `/fitbest/`。[Fitbest 用户端](https://cloud.thinkfiter.com/fitbest)
- 首页的 [HYROX 入口](https://cloud.thinkfiter.com/hyrox/) 与 [BTWE 入口](https://cloud.thinkfiter.com/btwe/) 对应的 HTML 均返回 `200`。查验范围为入口响应。
- `#/train/unknown-type` 触发未捕获的 `Cannot read properties of undefined (reading 'metrics')`，页面根节点内容为空。固定版本的 `MachineTrain.tsx` 在器械判空之前读取 `device.metrics`。普通未知路由可回到首页。
- 登录页可见演示环境的验证码说明。本次没有发送验证码或验证服务端的实际配置。完整执行证据由 [[wiki/主题/用户端功能测试用例#已执行的核对|用户端测试用例]] 维护。

## 专项验收观测

- 2026-11-18 约 10:13–10:30（Asia/Singapore），桌面 Chrome 153，线上移动 Web 构建仍引用 `./assets/index-B-RUrTRD.js`。使用一次性浏览器配置。入口与导航、游客空态、跨周样本、赛事跳转、通知和语言切换的实测结果见 [[wiki/主题/用户端功能测试用例#验收结果|27 条专项用例结果]]。
- 线上短信和邮件发码与有效码登录返回 `200`。第二次短信登录进入同一账号。错误短信码返回 `400`，已消费邮件码被拒绝。用提供的邮箱登录前，尝试从手机号账号绑定该邮箱，提交后提示「请先获取验证码」，同一验证码随后用于邮箱登录成功。手机号账号的资料保存提示「账号不存在，请重新登录」，浏览器未发出修改资料的请求。线上测试会话均已退出。
- 隔离本地环境使用当前工作区前端、Java JAR `0.1.0`、临时 PostgreSQL 与 Redis。接口对照通过正确用途验证码的绑定、重复身份 `409`、最后一种登录方式保护、密码更新、资料边界写入和注销后刷新凭证失效。页面层复现设密及确认解绑时报「账号不存在，请重新登录」。可丢弃的无密码云端账号在页面确认注销后出现成功提示，浏览器未发 `DELETE /api/v1/me`，刷新后仍可访问编辑资料，服务端账号仍能读取。业务代码以本来源的固定提交定位。
- 桌面 Chrome 通过 PWA 安装命令使用独立窗口打开 `/fitbest/`。预载一条游客训练后，模拟断网并检查 `navigator.onLine=false`，已安装窗口刷新和关窗重开均展示样本，记录页仍显示 1 条。[Chrome DevTools Protocol PWA](https://chromedevtools.github.io/devtools-protocol/tot/PWA/)
- Android 37.1 / Pixel 7 模拟器 / Chrome 149.0.7827.5 已加载线上首页。通过 `Add to Home screen → Install → Install app` 提交后，日志出现 `WebAPK server returned response code -1`，包列表和主屏幕均未观察到已安装应用。手机安装后的离线启动未测。

## 修复回归观测

- 2026-11-18，修复前以本来源固定版本为功能基线。前端测试复现云端资料误走本机、绑定发码用途错误和未知器械读空指标。PostgreSQL 集成测试复现头像请求返回 400，以及注销后旧访问令牌读取训练接口仍返回 200。
- 修复与诊断定位于当前工作区的 `fit-best-trainer/src/utils/auth.ts`、`src/pages/profile/Identities.tsx`、`src/pages/profile/Security.tsx`、`src/pages/MachineTrain.tsx`，以及 `fitbest-server` 的 `UserAuthInterceptor.java`、`MeController.java`。新增前端回归文件为 `tests/cloud-account.test.ts`、`tests/machine-route.test.tsx`，后端回归并入 `TrainingSyncPostgresTest.java`。此项记录工作区证据，前面 Git 固定链接定位原问题版本。
- `npm test` 在用户端得到 16 个文件、72 项测试通过。`mvn -o package` 使用隔离 PostgreSQL 和 Redis 并运行跨端离线同步检查，61 项中 59 项通过，2 项因无完整多站点静态产物跳过。新加入的注销令牌与头像契约回归均通过。
- 生产构建入口脚本为 `./assets/index-DmuDVgzd.js`，由本地 Java JAR 在 `/fitbest/` 提供。Chrome 走通资料和头像保存、邮箱与手机绑定和解绑、修改密码、退出、两类注销、未知器械及断网重新打开游客首页和记录。第一次浏览器复测发现注销成功后被登录保护重定向，修正后重新执行，确认返回首页，旧访问和刷新凭证均为 401。[[wiki/主题/用户端功能测试用例#修复与复测结果|复测结果]]

## 三模块评审观测

- 2026-11-18 11:10–11:18（Asia/Singapore），Chrome 153.0.8010.52，以 390 × 844 CSS px 模拟手机，采集 12 张逐步截图。线上 `index-B-RUrTRD.js` 对应图 01–03、11，已修复的本地 `index-DmuDVgzd.js` 对应图 04–10、06b。线上检查使用游客，登录后截图和数据实测使用一次性本地账号。截图存放于本来源下的 `assets/2026-11-18-用户端评审/`，见 [[wiki/主题/用户端三模块评审与优化#观察步骤与截图|步骤与图片]]。[线上 Fitbest](https://cloud.thinkfiter.com/fitbest/)
- 图 04、05 使用同一本周样本，包含 1 条力量、2 条赛事、0 条有氧，共 45 分钟及 4.0 km。首页目标读作 3/4 次、45/100 分钟，「我的」显示 0/4 次、0/100 分钟。工作区 `Home.tsx` 汇总 `fetchSessions`、`fetchStrengthSessions` 和 `readActivity`，`Profile.tsx` 的个人周目标使用 `fetchSessions`。合成赛事记录存于本机，图件用于对照汇总口径。
- 图 06、06b 记录同一资料表的首屏与保存区。实际把已存在的身高、次数、时长留空，点击保存并重新打开，仍是原来的 175、4、100。代码路径是 `EditProfile.tsx` 的空值转换、`utils/auth.ts` 的 `/me` 与 `/me/goals` 写入，以及 Java `UsersService.updateMe` 对空字段的处理。
- 图 02–03 可见线上演示提示、登录入口与提交拦截。DOM 显示验证码字段带 `autocomplete=one-time-code`，校验提示未设置即时播报。图 09、10 可见手机号换绑限制以及无密码确认文案。源码检查 `Auth.tsx` 登录成功后前往「我的」，`UsersService.deleteAccount` 更新账号状态和撤销令牌。
- 图 11 模拟断网后确认 `navigator.onLine=false` 并重载已缓存的线上首页。图 01、11 的首屏没有联机状态区别。线上 DOM 中扫码按钮为 36 × 36 CSS px，viewport 限制缩放。图 07 的提示音、震动开关为普通按钮，DOM 中无开关状态属性，`utils/prefs.ts` 以当前浏览器的 `fitbest:prefs` 保存偏好。
- 评审方案引用 W3C 的表单错误、状态消息与放大重排规则，以及平台安装指引，作为后续设计与验收参考。[WCAG 2.2 固定版](https://www.w3.org/TR/2024/REC-WCAG22-20241212/) · [PWA 安装交互](https://web.dev/learn/pwa/installation-prompt)

## P0–P2 实施与验证证据

- 2026-11-18 已确认注销沿用停用及撤销凭证，云端训练记录保留并告知本机记录、导出和分享范围。代码与部署按阶段由 [账号与路由基线](https://github.com/shinelincx/fitbest/commit/1beaa493ce4b3b3345d61280321fabf0c733c581)、[P0 身份确认](https://github.com/shinelincx/fitbest/commit/36d0a35492dc297217391d9a2469cdc7f3901737)、[P1 总览与资料](https://github.com/shinelincx/fitbest/commit/21220165005f2141f8b17268c048a55a39062714)、[P2 找回与安装](https://github.com/shinelincx/fitbest/commit/99a64346ddc596028932b58c54516dc2979a9c9c) 和 [退出时的账号隔离](https://github.com/shinelincx/fitbest/commit/b934311f426aa5a4a16f44a6d0d3ccbe07edff1a) 定位。
- 本地自动化为 Vitest 18 个文件 79 项、HD 布局 7 项、Maven 65 项全通过。最初 Java 配置省略 PostgreSQL JDBC 的 `stringtype=unspecified`，枚举比较失败。补齐同 CI 一致的 DSN 后，发现换号用例重复发到同一邮箱触发冷却。改用两条合法渠道后重跑，全量通过。[后端回归源码](https://github.com/shinelincx/fitbest/blob/b934311f426aa5a4a16f44a6d0d3ccbe07edff1a/fitbest-server/src/test/java/com/ifitbest/server/module/TrainingSyncPostgresTest.java)
- 桌面 Chrome 手机视口验证了登录返回、错码聚焦、资料清空和 503 草稿保留、目标按项清空、同账号两页显示 3/4 次和 45/100 分钟、两个独立会话读取同一云端赛事摘要。通过邮件确认身份完成更换手机号与密码找回。核对停用操作未验证前保留账号，成功后拒绝旧访问凭证。
- PWA 检查包含已缓存页面真实断网重载、复网和 Service Worker 等待更新，在训练页不提示，设置页经确认再重载。浏览器安装入口的取消和已安装状态由事件模拟。Android 模拟器启动后，本轮执行环境拒绝启动其 Chrome。没有 Android 与 iPhone 真机及完整读屏结果。[[wiki/主题/用户端功能测试用例#P0–P2 复测结果]]
- 补充 Chrome 验证使用受控时间将首页从 18:59 推进到 19:00，出现训练提醒，添加当天训练后提醒消失。移动视口允许放大到 200%。同浏览器的赛事标签切换同源凭证后，Fitbest 已打开的标签加载新账号，旧账号从界面消失。验证找回入口拒绝未绑定联系方式，邮箱解绑先取消再完成验码。[[wiki/主题/API与账户#敏感操作与账号恢复]]
- 生产流水线在 12:13:48（Asia/Singapore）成功部署，公开 HTML 中核对 `index-Y03xE0DU.js`。新版游客页验证离线重开、无效器械入口和安装帮助。已登录的旧标签刷新时保持旧构建，新 Service Worker 等待，关闭该标签后用同一浏览器配置打开新版，原会话仍有效。资料和两种赛事摘要接口返回 200，核对注销说明后取消，退出接口返回 200。[[wiki/主题/用户端功能测试用例#发布验证]] · [生产流水线](https://github.com/shinelincx/fitbest/actions/runs/44234077695)

| 首页周目标 | 我的周目标 |
| --- | --- |
| ![首页周目标](assets/2026-11-18-用户端P0-P2复测/01-home-week.png) | ![我的周目标](assets/2026-11-18-用户端P0-P2复测/02-profile-week.png) |

| 注销数据范围与身份确认 | 取消安装后的帮助 |
| --- | --- |
| ![注销数据范围与身份确认](assets/2026-11-18-用户端P0-P2复测/03-account-deletion.png) | ![取消安装后的帮助](assets/2026-11-18-用户端P0-P2复测/04-install-help.png) |

## 资料保存旧缓存回归

- 2026-11-18，Chrome 在隔离端口用历史提交 `5e5b0ba` 构建并加载旧页，通过合成云端会话模拟登录。原始账号 ID 被旧代码按本机账号读取，页面报「账号不存在，请重新登录」，`PATCH /me` 请求数为 0。再将服务端资源替换为 `b934311`，旧 Worker 仍把普通入口匹配到预缓存页面，同一报错可再次复现。[历史构建](https://github.com/shinelincx/fitbest/commit/5e5b0bacf4f29278150c6063a7b370eaa6223481) · [当时线上版本](https://github.com/shinelincx/fitbest/commit/b934311f426aa5a4a16f44a6d0d3ccbe07edff1a)
- `0bd1195` 将线上导航和离线回退 HTML 分开，首次迁移旧缓存时激活新 Worker。保留另一个正在运行的训练标签，普通刷新取到新版后成功提交一笔资料写入，训练标签的页面启动时间未改变。在线请求两个入口都能读到随后更新的 HTML，断网重开取到配套的离线入口。使用隔离 Java 服务和 PostgreSQL 复验资料落库，前端 81 项、HD 7 项通过。[修复与回归源码](https://github.com/shinelincx/fitbest/commit/0bd1195df1be2b29f4dca9b07875229ed571c49a)
- 指定构建的入口 URL 可绕开旧预缓存的精确 URL 匹配。Chrome 在旧 Worker 仍等待升级时用同一会话打开带 `release` 参数的入口，正常保存，登录会话保持。用户实际标签无法从浏览器会话连接读取，复测均使用隔离浏览器。[[wiki/主题/用户端功能测试用例#已登录资料保存与旧缓存回归]]
- 14:53（Asia/Singapore），比对 GHCR 已校验 Web 镜像中的 138 个页面资源和公开返回的六个 Worker 文件。生产 Chrome 从补发前的旧缓存切换到新 Worker，训练标签的页面启动时间保持一致，在线打开主入口和 `index.html`，断网打开首页。用户原标签无法读取，资料写入用隔离账号覆盖。[[wiki/主题/构建发布与部署#资料保存缓存修复补发]] · [生产 Fitbest](https://cloud.thinkfiter.com/fitbest/)

## 账号首次设置和输入复测

- 2026-11-18，隔离 Chrome、Java、Redis、PostgreSQL 验证改用只验证新邮箱、首次设密使用登录会话。旧密码错误、未认证请求或错误邮箱验证码返回 400 或 401。找回密码、换号和解绑邮箱仍显示已验证渠道的输入。实际测试使用开发环境合成账号。[实现与自动化回归](https://github.com/shinelincx/fitbest/commit/64ba781c43cac0f1cb14eb78119cf9c2f134d25e)
- 390 CSS px 手机视口和触屏 HD 核对原生性别选择器、年份 `numeric`、身高体重 `decimal` 与示例。提交全角年份和带逗号的小数，数据库写入三项数值。桌面表单以方向键增加年份，将体重清空后保持其余字段。测试训练偏好开关与语言二级页直达、返回、刷新持久化及中英切换。真实设备系统键盘未观察。[[wiki/主题/用户端功能测试用例#账号首次设置与端侧资料输入调整]] · [HTML 输入模式标准](https://html.spec.whatwg.org/multipage/interaction.html#attr-inputmode)
- 16:10:36（Asia/Singapore）生产部署成功，运行中服务版本标识为 `64ba781c43cac0f1cb14eb78119cf9c2f134d25e`。生产 Chrome 双站点验收确认独立设置子页、语言切换及直接进入 HD 子页后回到设置。用户账号写入继续在隔离环境复验。[发布流水线](https://github.com/shinelincx/fitbest/actions/runs/44260527846)

## 2026-12-03 · 注销后手机号重新注册需求

- 用户反馈注销后的手机号无法再次注册，要求同一手机号可重新注册且不保留之前的历史数据。当前工作基线为 `4f33a5f946f1f477a839b012d62e906c7aa3bd15`。旧账号保留策略和新账号数据隔离要求在 [[wiki/主题/API与账户#注销后手机号重新注册]] 中记录。
- 用户在澄清中选择「新账号从零开始，旧账号历史按现有规则隔离」。以新账号归属隔离核验训练及其他既有记录。

## 2026-12-03 · 手机号重新注册生产结果

- 修复提交 `2af147c357689508edd61175ee64ed332ac98640` 的首次流程中，Firefox 测试 `tests/app-releases.spec.ts` 在选择 English 后等待更新说明文本框超时。第 2 次运行完成构建、镜像发布及部署。服务端与浏览器客户端集成共 132 项通过，3 项按环境条件跳过。生产部署在太平洋时间 23:22:28 确认目标镜像，23:22:29 完成。 [首轮阻塞](https://github.com/shinelincx/fitbest/actions/runs/47283109374/attempts/1) · [生产部署任务](https://github.com/shinelincx/fitbest/actions/runs/47283109374/job/144884754680)
- 23:22:55 公网返回健康 `UP`。匿名 `DELETE /api/v1/me` 返回 401，短信登录和密码注册传入非法参数均返回原生 400。23:23:09，现役服务镜像为 `sha-2af147c3…`，只读查询确认 `flyway_schema_history` 的 V36 成功、校验值为 `1091964928`，已注销账号手机号绑定为零。 [健康探针](https://cloud.thinkfiter.com/actuator/health) · [生产 OpenAPI](https://cloud.thinkfiter.com/v3/api-docs) · [只读核对任务](https://github.com/shinelincx/fitbest/actions/runs/47288731588/job/144891680891)
