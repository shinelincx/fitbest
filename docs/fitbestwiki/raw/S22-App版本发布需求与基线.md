# S22 · App 版本发布需求与基线

## 2026-12-03 · 用户需求与附件

- 本轮用户要求在后台管理 App 发布版本号和更新内容，在客户端发现新版本时弹窗，点击可打开配置的下载地址。用户明确指定先应用 `grill-with-docs`，并要求区分图片参考与请求本身。
- 第一张会话附件 `codex-clipboard-8101d311-2c3e-473f-95bf-5dad7b715f10.png` 示范平台当前版本摘要、发布列表、平台开关和编辑入口。SHA-256 为 `5F710DB88E0E2B3DB8C84136C7FD72B77F805BF548B9BBFFE9169B54435699A5`。
- 第二张会话附件 `codex-clipboard-ea49f490-873b-4f8b-a93e-4fbf86e5e460.png` 示范版本名称、整数内部版本号、平台选择、多语言变更说明和统一下载入口。SHA-256 为 `001C017D7EA56C196EC82E70B6267742A3BB92788E83E6C828C40A1C4746EC46`。图片文本中的必填语言、字数和条数限制、保存生效方式、统一入口及 TroveFrame 地址均属于参考样例，Fitbest 的取舍由评审确认。

## 固定源码基线

以下核对基于 `efb862f5080070f3043a3dc4ddc5fe4d1cba0b06`。实装版本、分发链接及商店上架状态未现场核实。

- Fitbest 的 Capacitor 应用 ID 为 `com.ifitbest.app`。Android `versionName` 为 `1.0.0`、`versionCode` 为 `1`，iOS 的 `MARKETING_VERSION` 和 `CURRENT_PROJECT_VERSION` 分别为 `1.0.0` 和 `1`。 [Capacitor 配置](https://github.com/shinelincx/fitbest/blob/efb862f5080070f3043a3dc4ddc5fe4d1cba0b06/fit-best-trainer/capacitor.config.ts#L3-L6) · [Android 工程](https://github.com/shinelincx/fitbest/blob/efb862f5080070f3043a3dc4ddc5fe4d1cba0b06/fit-best-trainer/android/app/build.gradle#L6-L11) · [iOS 工程](https://github.com/shinelincx/fitbest/blob/efb862f5080070f3043a3dc4ddc5fe4d1cba0b06/fit-best-trainer/ios/App/App.xcodeproj/project.pbxproj#L308-L317)
- 原生端已接收前后台事件，有独立的外链打开函数。Web/PWA 使用 Service Worker 检查已安装 Web 资源的更新。主训练端现有七种界面语言，简中为源语言。 [原生生命周期](https://github.com/shinelincx/fitbest/blob/efb862f5080070f3043a3dc4ddc5fe4d1cba0b06/fit-best-trainer/src/platform/NativeRuntime.tsx#L60-L69) · [外链函数](https://github.com/shinelincx/fitbest/blob/efb862f5080070f3043a3dc4ddc5fe4d1cba0b06/fit-best-trainer/src/platform/runtime.ts#L30) · [PWA 更新](https://github.com/shinelincx/fitbest/blob/efb862f5080070f3043a3dc4ddc5fe4d1cba0b06/fit-best-trainer/src/platform/pwa.ts) · [语言列表](https://github.com/shinelincx/fitbest/blob/efb862f5080070f3043a3dc4ddc5fe4d1cba0b06/fit-best-trainer/src/i18n/index.ts#L4-L13)
- 官网内容支持分别维护 App Store 和 Google Play 链接。其 V12 种子数据的 Google Play `id` 为 `com.fitbest.www`，当前 Android 工程的应用 ID 为 `com.ifitbest.app`。官网管理支持由平台管理员或获得官网专项权限的人员操作。 [官网配置校验](https://github.com/shinelincx/fitbest/blob/efb862f5080070f3043a3dc4ddc5fe4d1cba0b06/fitbest-server/src/main/java/com/ifitbest/server/module/website/WebsiteContent.java#L39-L44) · [V12 种子数据](https://github.com/shinelincx/fitbest/blob/efb862f5080070f3043a3dc4ddc5fe4d1cba0b06/fitbest-server/src/main/resources/db/migration/V12__website_content.sql#L31-L35) · [后台权限](https://github.com/shinelincx/fitbest/blob/efb862f5080070f3043a3dc4ddc5fe4d1cba0b06/fit-best-admin/src/utils/adminPermissions.ts#L13-L17)

## 2026-12-03 · 首轮用户确认

用户回复「Q2：iOS、Android分别管理各自的发布版本和记录；其它按建议」。因此两平台分别维护版本记录，首期客户端限定 Fitbest iOS 和 Android 原生 App，保存草稿后显式发布，平台内按已发布且启用的最高版本生效，每个平台有自己的全局 HTTPS 下载入口。

## 2026-12-03 · 第二轮依据

- Android 平台使用正整数 `versionCode` 判断升级顺序。Apple 的 `CFBundleVersion` 支持一到三段数字，Fitbest 工程当前选择一段整数。把每个平台的对外发布编号持续递增作为打包约定，可以直接用包的内部版本号比较。 [Android 官方版本文档](https://developer.android.com/studio/publish/versioning) · [Apple 官方构建版本文档](https://developer.apple.com/documentation/bundleresources/information-property-list/cfbundleversion)
- 首页扫码和设备登录确认由 `Home` 内的状态控制，登录返回可以恢复确认对话框。「关于 FITBEST」页和设置入口当前把版本固定显示为 `1.0.0`。 [首页交互状态](https://github.com/shinelincx/fitbest/blob/efb862f5080070f3043a3dc4ddc5fe4d1cba0b06/fit-best-trainer/src/pages/Home.tsx#L61-L75) · [首页弹窗](https://github.com/shinelincx/fitbest/blob/efb862f5080070f3043a3dc4ddc5fe4d1cba0b06/fit-best-trainer/src/pages/Home.tsx#L364-L374) · [关于页版本](https://github.com/shinelincx/fitbest/blob/efb862f5080070f3043a3dc4ddc5fe4d1cba0b06/fit-best-trainer/src/pages/profile/About.tsx#L33-L38) · [设置入口](https://github.com/shinelincx/fitbest/blob/efb862f5080070f3043a3dc4ddc5fe4d1cba0b06/fit-best-trainer/src/pages/profile/Settings.tsx#L62)
- 器械导航管理写接口使用平台管理员权限并写结构化审计，官网管理给出草稿保存与显式发布的范例。后台系统接口的通用审计拦截器有对应跳过规则。 [器械导航写入](https://github.com/shinelincx/fitbest/blob/efb862f5080070f3043a3dc4ddc5fe4d1cba0b06/fitbest-server/src/main/java/com/ifitbest/server/module/machine/MachineNavigationService.java#L110-L128) · [官网草稿和发布服务](https://github.com/shinelincx/fitbest/blob/efb862f5080070f3043a3dc4ddc5fe4d1cba0b06/fitbest-server/src/main/java/com/ifitbest/server/module/website/WebsiteService.java#L66-L105) · [通用审计拦截器](https://github.com/shinelincx/fitbest/blob/efb862f5080070f3043a3dc4ddc5fe4d1cba0b06/fitbest-server/src/main/java/com/ifitbest/server/module/admin/AuditInterceptor.java#L46-L50)

## 2026-12-03 · 第二轮用户确认

用户回复「Q7：点「稍后」后即不再弹窗提示；其它按建议」。第二轮其它建议获采纳，24 小时后自动提醒的提议取消。用户答复尚未明确此抑制范围是否影响后续不同版本的自动提示。

## 2026-12-03 · 提醒范围确认

针对用户点「稍后」后遇到后续版本的情形，用户选择「自动提示 1.0.12（建议，每个版本单独记住）」。按该决定把同一版本的自动提醒抑制保存在本机，主动检查照常提供当前生效的更新。

## 2026-12-03 · 本地实现及测试

- 实现基线为主线 `d4ac03ed833240c6a9d37e5af41315bffd733c3c`，后同步了含储物柜 V33 的 `0f24876795abd83d3d5e9d09c41faf062c8df0f8`。该基线 Android 与 iOS 工程版本均为 `1.0.3`、内部版本号 `4`。 [Android 原生工程](../../../fit-best-trainer/android/app/build.gradle) · [iOS 原生工程](../../../fit-best-trainer/ios/App/App.xcodeproj/project.pbxproj)
- PostgreSQL 集成测试通过。覆盖匿名检测、组织管理员拒绝、正整数校验、简中必填、平台内去重、HTTPS 下载地址、草稿隔离、发布后字段锁定、停用回落和写审计。初次全量测试因本地 JDBC 缺少 `stringtype=unspecified` 且数据库连接池耗尽失败。采用仓库的 JDBC 兼容配置、缩小测试连接池后通过。同步最新主线后，使用隔离 PostgreSQL 16 从 V33 升至 V34 并重跑全量，120 项中 113 项通过，7 项依赖外部条件的测试跳过。 [发布接口集成测试](../../../fitbest-server/src/test/java/com/ifitbest/server/module/AppReleasePostgresTest.java)
- 后台构建和 27 项 Firefox 浏览器测试通过。版本页面覆盖按平台配置地址、新建草稿、多语言切换保留内容、发布生效和已发布字段锁定。移动端原生 Web 资源构建、TypeScript 检查和 106 项测试通过。回归项覆盖各平台、模拟重启后同一版本持续静默、下一版可提示、手动检查和离线。 [后台浏览器测试](../../../fit-best-admin/tests/app-releases.spec.ts) · [客户端回归测试](../../../fit-best-trainer/tests/app-updates.test.ts)
- Android API 36 模拟器使用应用 ID 后缀 `.updateqa` 的隔离调试包，包版本为 `1.0.3 (4)`，连接本机 Spring 服务和独立数据库。验证 1.0.11 冷启动提示、简中回退、稍后后杀进程重启静默及同版本手动检查。启用 1.0.12 后，回前台出现新提示和英文说明。Capacitor 日志记录传入 `Browser.open` 的完整测试地址，系统日志确认 Chrome 接收 `ACTION_VIEW`。浏览器首先显示首次启动引导，实际落页和两平台生产分发均待验。Gradle 8.14.3 的下载超时后，隔离调试包使用本机已有的 Gradle 8.13 构建并安装，项目的 Gradle Wrapper 保持原配置。

## 2026-12-03 · 生产菜单复核

- 用户反馈在后台找不到 App 版本发布菜单。太平洋时间 03:01，生产后台静态入口返回 HTTP 200，匿名 Android 最新版本接口返回 HTTP 404。远端主线 `09e6876379f25f3bf44b241d43ef911f2f9a1b5a` 尚无版本维护页面和 V34，原实现位于本地功能分支的提交 `3dd85764`。 [生产后台](https://cloud.thinkfiter.com/fit-best/) · [生产公开查询](https://cloud.thinkfiter.com/fit-best/api/v1/app-releases/latest?platform=android)
- 原提交的侧栏项与「系统管理」分组平级，单元定位断言在修正前找不到分组内的入口。移动菜单后，平台管理员点击进入和组织管理员访问限制两个 Firefox 测试通过。 [侧栏实现](../../../fit-best-admin/src/layouts/AdminLayout.tsx) · [维护页面回归](../../../fit-best-admin/tests/app-releases.spec.ts)

## 2026-12-03 · 生产发布授权

用户回复「请推送并部署验收」。发布前确认远端主线可快进推送、生产自动部署已启用，已有 V33，App 版本发布使用下一号 V34。采用仓库主线流水线发布服务和 Web，生产验收从无生效版本的状态开始。 [构建与部署流程](../../../.github/workflows/ci-cd.yml)

## 2026-12-03 · 生产发布与验收

- 功能提交 `5df8b8c9a1a36f574900472debb1803f6fa1468d` 已推送主线。首轮 CI 的发布接口集成测试通过，门禁照片异步清理断言失败，生产未切换。包含该功能的更新主线 `d68f390d409b7ac56d2678daf0d600517319a1a9` 已排队并执行完整流程，取消旧提交的重跑，避免先后部署覆盖新主线。 [首轮流水线](https://github.com/shinelincx/fitbest/actions/runs/47092308974) · [成功流水线](https://github.com/shinelincx/fitbest/actions/runs/47092764411)
- 成功流水线的构建、测试、容器发布与生产部署均通过。CI 确认应用 V34，服务端 121 项中 118 项通过、3 项跳过。生产镜像层有下载超时，经流水线原有步骤重试后完成。太平洋时间 03:33:08，发布脚本确认运行标签为 `sha-d68f390d409b7ac56d2678daf0d600517319a1a9`。 [测试任务](https://github.com/shinelincx/fitbest/actions/runs/47092764411/job/144207218695) · [部署任务](https://github.com/shinelincx/fitbest/actions/runs/47092764411/job/144211654262)
- 切换后公网健康和就绪均为 `UP`，维护页面入口 HTTP 200。iOS 与 Android 的公开检查均为 HTTP 204 且有 `no-store`，表明部署后的查询可读取 V34 新表。无效平台返回 400，匿名访问后台查询返回 401。本轮通过生产 API 查询验证功能，未直接读取生产 Flyway 历史表。 [公网健康](https://cloud.thinkfiter.com/actuator/health) · [iOS 版本检查](https://cloud.thinkfiter.com/fit-best/api/v1/app-releases/latest?platform=ios) · [Android 版本检查](https://cloud.thinkfiter.com/fit-best/api/v1/app-releases/latest?platform=android)
- 登录后的 Edge 页面确认「系统管理」分组下「App 版本发布」菜单可见，iOS、Android 各自的版本与配置区域完整显示，发布列表为空。生产验收未保存测试草稿或配置临时地址。正式分发地址和签名原生包端到端验收待实际渠道资料。 [生产维护页面](https://cloud.thinkfiter.com/fit-best/system/app-releases)
