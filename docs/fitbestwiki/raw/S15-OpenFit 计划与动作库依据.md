# S15 · OpenFit 计划与动作库依据

## 来源版本

- 用户指定本机 `D:/project/openfit`。仓库远端为 `lincx2026/openFit`，源码及许可使用 openGym 名称。核对提交 `50ab7f24e3c4ee70e7f26b3beb426f571e03414b` 的实现。盘点时业务源码、目录与许可文件无本机修改。 [OpenFit 固定版本](https://github.com/lincx2026/openFit/tree/50ab7f24e3c4ee70e7f26b3beb426f571e03414b)
- 目标为 `D:/project/fitbest`，基线提交 `efb862f5080070f3043a3dc4ddc5fe4d1cba0b06`，工作区有其他在途改动。结论来自当前工作区下列路径，链接提供可对照的已提交基线。 [Fitbest 固定版本](https://github.com/shinelincx/fitbest/tree/efb862f5080070f3043a3dc4ddc5fe4d1cba0b06)

## 代码路径

- OpenFit 路由、模板编辑、排程、多周计划与动作库。 [App.jsx](https://github.com/lincx2026/openFit/blob/50ab7f24e3c4ee70e7f26b3beb426f571e03414b/frontend/src/App.jsx) · [页面目录](https://github.com/lincx2026/openFit/tree/50ab7f24e3c4ee70e7f26b3beb426f571e03414b/frontend/src/views) · [sheets.jsx](https://github.com/lincx2026/openFit/blob/50ab7f24e3c4ee70e7f26b3beb426f571e03414b/frontend/src/sheets.jsx)
- OpenFit 训练规则、状态、目录构建与后端路由。 [训练和动作函数目录](https://github.com/lincx2026/openFit/tree/50ab7f24e3c4ee70e7f26b3beb426f571e03414b/frontend/src/lib) · [useStore.js](https://github.com/lincx2026/openFit/blob/50ab7f24e3c4ee70e7f26b3beb426f571e03414b/frontend/src/store/useStore.js) · [目录构建脚本](https://github.com/lincx2026/openFit/blob/50ab7f24e3c4ee70e7f26b3beb426f571e03414b/scripts/catalogue/build.mjs) · [api/server.js](https://github.com/lincx2026/openFit/blob/50ab7f24e3c4ee70e7f26b3beb426f571e03414b/api/server.js)
- Fitbest 主客户端路由、力量入口、动作与插销配置、已有记录模型及持久化。 [App.tsx](https://github.com/shinelincx/fitbest/blob/efb862f5080070f3043a3dc4ddc5fe4d1cba0b06/fit-best-trainer/src/App.tsx) · [Strength.tsx](https://github.com/shinelincx/fitbest/blob/efb862f5080070f3043a3dc4ddc5fe4d1cba0b06/fit-best-trainer/src/pages/Strength.tsx) · [动作和插销配置](https://github.com/shinelincx/fitbest/tree/efb862f5080070f3043a3dc4ddc5fe4d1cba0b06/fit-best-trainer/src/mock) · [types.ts](https://github.com/shinelincx/fitbest/blob/efb862f5080070f3043a3dc4ddc5fe4d1cba0b06/fit-best-trainer/src/types.ts) · [api/index.ts](https://github.com/shinelincx/fitbest/blob/efb862f5080070f3043a3dc4ddc5fe4d1cba0b06/fit-best-trainer/src/api/index.ts)

## 授权边界

- OpenFit 原仓库代码许可、发行例外、图片与动画限制、ExerciseDB 原始文字来源及 OpenGym 自有目录文字说明。 [LICENSE](https://github.com/lincx2026/openFit/blob/50ab7f24e3c4ee70e7f26b3beb426f571e03414b/LICENSE) · [NOTICE.md](https://github.com/lincx2026/openFit/blob/50ab7f24e3c4ee70e7f26b3beb426f571e03414b/NOTICE.md) · [媒体通知](https://github.com/lincx2026/openFit/blob/50ab7f24e3c4ee70e7f26b3beb426f571e03414b/catalogue/media/NOTICE.md)
- GNU AGPL v3 第 13 节说明提供修改版相应源码的网络交互义务。Gym visual 官网列出其媒体许可与限制。两份外部来源于 2026-11-30 核对。 [GNU AGPL v3](https://www.gnu.org/licenses/agpl-3.0.html#section13) · [Gym visual 许可](https://gymvisual.com/content/9-license)

## 只读验证

2026-11-30 在 Windows、Node `v24.16.0` 检查。`node scripts/catalogue/validate.mjs` 通过，共 6,554 条。加载生成模块得 5,632 个目录动作和 922 个别名。`check-locales.mjs` 通过，19 份语言包各有 3,615 个界面键。`check-source-strings.mjs --strict` 确认源码中的 2,961 条界面字符串皆存在于语言包。目录生成脚本的 `--check` 会逐字比较，Git 工作区 CRLF 导致直接比较失败。仅读取时在内存统一为 LF 后通过，未写入源仓库。

纯逻辑冒烟以临时 Node 模块加载器注入空的 Vite 环境参数。验证搜索命中卧推 ID `0025`，计划文件导出、读取、合并后保留该动作 ID，多周计划启动、暂停、恢复、结束后还原原周排程。运行环境为纯 Node，浏览器路由、原生平台和在线同步未验。

Fitbest 在当前工作区运行 `npm run test -- tests/strength-ownership.test.ts`，既有力量记录归属的 2 项用例通过。 [Fitbest 基线测试](https://github.com/shinelincx/fitbest/blob/efb862f5080070f3043a3dc4ddc5fe4d1cba0b06/fit-best-trainer/tests/strength-ownership.test.ts)

## Fitbest 本地验收

- 2026-11-30，Windows 及 Node `v24.16.0`。`tsc -b` 与 `npm test` 通过，20 个文件共 104 项。Vite `production`、`hd`、`native` 三种模式均生成 `openfit.html`。逐文件比较原始媒体，6,554 个 WebP 和 6,554 个 MP4 的内容一致，共 199,160,433 字节。 [Vite 配置](../../../fit-best-trainer/vite.config.ts) · [移植版本与声明](../../../fit-best-trainer/src/openfit/upstream/PORT.md)
- Firefox 390 px 验证从力量训练打开动作库、搜索杠铃卧推和获取原动画，加载周入门计划、导出再导入 JSON，开练逐组勾选、刷新恢复，完成后在历史看到同一训练。另用单组卧推计划复验进阶，按每次增加 `2.5 kg` 的规则，从 `60 kg × 5` 达标后读到 `62.5 kg` 的下一次处方。 [客户端入口](../../../fit-best-trainer/src/openfit/main.jsx)
- 双浏览器上下文覆盖游客确认并入和拒绝、第二端读取历史及修订号冲突。随后以两个浏览器上下文真实连接隔离的 Spring Boot、PostgreSQL 16 与 Redis 7，验证同账号两端分别编辑，恢复连线后修订号到 3 且保留五个训练日，另一账号的状态为空。PostgreSQL 集成测试 2 项通过，覆盖未授权访问、同修订并发、进行中状态不上传、媒体哈希校验及跨账号隔离。 [同步适配](../../../fit-best-trainer/src/openfit/upstream/frontend/src/store/useStore.js) · [PostgreSQL 集成测试](../../../fitbest-server/src/test/java/com/ifitbest/server/module/TrainingPlanPostgresTest.java)
- 使用 Edge 运行产物的 `/fitbest/` 和 `/fitbest-hd/` 子路径，Service Worker 接管后切断网络。两端均可重开训练计划，读到保存的计划与已缓存的卧推图，并能开始训练。Android/iOS 真机、正式环境，以及原生媒体文件选择和通知未验。 [发布构建配置](../../../fit-best-trainer/vite.config.ts)

## Fitbest 生产验收

- 2026-11-30 太平洋时间 19:45，运行 `46569264560` 完成部署。服务容器健康，Web 发布容器正常退出；两者对应提交 `eccdc74c99b0cb9db9abf7b6ffee58ec41e4753e`。部署由 V20.5 增量到 V20.6。 [生产部署任务](https://github.com/shinelincx/fitbest/actions/runs/46569264560/job/142378967416) · [源码提交](https://github.com/shinelincx/fitbest/commit/eccdc74c99b0cb9db9abf7b6ffee58ec41e4753e)
- HTTPS 健康返回 `UP`，匿名访问训练计划接口返回 401，手机和 HD 计划页返回 200。两端各有 6,554 张图与 6,554 个视频文件。卧推 WebP 返回正确类型，MP4 的 `Range: bytes=0-15` 返回 206 和 16 字节。服务容器中两站的同一卧推片段共享 inode。
- Edge 的旧版已安装 PWA 用内建更新按钮切换到当前版本并打开新计划。新装手机 PWA 在确认 Service Worker 接管后断网重开，导入的卧推计划可以开练、勾选并保存。线上密码登录后，游客记录经确认并入账号。完成 `60 kg × 5` 后下一次处方为 `62.5 kg`。
- 手机浏览器保存的完整训练由另一 HD 浏览器读取。同一隔离账号分别修改手机在线端和 HD 离线端，恢复连接后两端各有三个训练日、同一条历史记录，另一测试账号没有该状态。进行中状态在云端文档缺席。私有测试 GIF 成功分片回读，另一账号读取返回 404。两个正式 API 前缀都将大于 1 MB 的旧修订写入交给应用，并返回 409。临时账号、训练文档及测试媒体回查计数为零。
- 首次验收尝试调整了练习详情弹层和 Service Worker 接管的等待方式。公网短暂超时期间，服务端本机和反代健康检查持续成功。恢复后分开执行手机离线、HD 同步及媒体检查并通过。Android/iOS 真机与应用商店分发未验收。

## 导航与界面改版依据

- 发布基线为 `baabffe1`，已有 Fitbest 手机和 HD 框架通过相同客户端发布。文字、颜色、安全区和横屏断点以现有客户端源码为准。 [Fitbest 布局](https://github.com/shinelincx/fitbest/blob/baabffe182053044fc95d83cd18f62f5081b4786/fit-best-trainer/src/components/Layout.tsx) · [Fitbest 界面规范](https://github.com/shinelincx/fitbest/blob/baabffe182053044fc95d83cd18f62f5081b4786/fit-best-trainer/src/index.css) · [赛事计划样式](https://github.com/shinelincx/fitbest/blob/baabffe182053044fc95d83cd18f62f5081b4786/hyrox-trainer/src/pages/Plans.tsx)

## 导航与界面改版本地验收

- Microsoft Edge 自动化覆盖 375×812 手机和 1200×820 HD。确认一级计划、我的动作库入口和返回、导航选中态、训练中隐藏主导航、键盘焦点、搜索卧推动作及详情、导入自定义计划、逐组记录和历史。卧推由 60 kg 进阶至 62.5 kg。另检查手机横屏、HD 竖屏、字号增至 125% 后无页面横向溢出，以及减弱动效和系统深色偏好下的 Fitbest 浅色界面。
- 用实际发布构建分别在本地 `/fitbest/` 与 `/fitbest-hd/` 路径验证 Service Worker 接管、新入口导航、训练计划持久化、离线重载、缓存素材和开练。
- `npx tsc -b`、`npm test`（102 项）、`npm test -- --mode hd tests/pwa-layout.test.tsx`（8 项）和 Vite 的 `production`、`hd`、`native` 三种构建模式通过。 [导航回归测试](../../../fit-best-trainer/tests/pwa-layout.test.tsx) · [[wiki/主题/客户端与站点#计划与动作库的导航和界面优化]]
- Gradle 8.14.3 的 Android 调试包通过构建。Wrapper 下载首次超时，使用校验 SHA-256 的同版本 Gradle 发行包恢复。包名后缀和测试数据独立。API 36 模拟器安装并启动应用后，验证原生 Capacitor 桥接、四项主导航、动作库搜索与详情、系统返回关闭详情并返回「我的」、逐组记入、系统返回后续练、保存并查询历史。物理 Android 手机出现厂商的未知来源安装确认后取消，未验收。iOS 真机和本轮生产发布未验收。 [[wiki/主题/客户端与站点#计划与动作库的导航和界面优化]]

## 导航与界面改版生产验收

- 发布前主分支为 `baabffe1`，生产上一版应用为 `eccdc74c`，由流水线 46569264560 发布。验收范围为 Fitbest 手机和 HD 两个生产 Web/PWA 入口，使用临时浏览器资料和合成训练。 [发布基线](https://github.com/shinelincx/fitbest/actions/runs/46569264560) · [[wiki/主题/客户端与站点#计划与动作库的导航和界面优化]]

- 首次发布的提交为 `6b7622e0`，流水线于 2026-11-30 22:06（太平洋时间）通过部署验证。在线导航和动作详情通过。离线冷启动与旧版 PWA 断网后的新入口未通过，两个站点均出现空白页。浏览器确认离线首页 HTML 已缓存，但模块脚本及样式请求失败。生产静态资源带 `Vary: Origin`，本地使用相同响应头后复现。拟限定在同源带指纹静态资源缓存查找中忽略该差异，随后构建、部署并重跑两端验收。 [首次发布流水线](https://github.com/shinelincx/fitbest/actions/runs/46585855508)

- 修复提交 `be5737b5` 将 `ignoreVary` 限定在应用同源 `assets/` 的现有缓存处理。单项回归先失败后通过。带 `Vary: Origin` 的本地浏览器重放两端后，冷启动、两组记录、续练、保存、历史及进阶均通过。客户端 103 项测试和 TypeScript 校验通过。 [回归测试](../../../fit-best-trainer/tests/pwa-offline-assets.test.ts) · [修复提交](https://github.com/shinelincx/fitbest/commit/be5737b54c7cceb8c01c91b58c43e17dc7410eec)
- 2026-11-30 22:26（太平洋时间），生产部署日志确认 `sha-be5737b54c7cceb8c01c91b58c43e17dc7410eec`，公开健康返回 `UP`，手机与 HD 的 Worker URL 均返回修复代码。 [部署证明](https://github.com/shinelincx/fitbest/actions/runs/46588626140)
- Microsoft Edge 的手机触控 390×844 与 HD 1180×820 视口均通过验收。两端由一级「计划」开练，从「我的」进入动作库并搜索卧推、查看详情。全新浏览器由 Service Worker 接管后断网关闭页面，重新打开首页并进入计划，读取缓存动作图。记录一组后刷新，组状态保留，记录第二组并保存后，经「记录」查看该场训练。下一次开练验证负重从 60 kg 进阶到 62.5 kg。旧版隔离浏览器在第一次发布前保存入门计划，修复版通过「更新并重新打开」继续使用原资料，断网重载保留计划并能经「我的」打开动作库。训练使用隔离的游客数据。 [生产手机计划](https://cloud.thinkfiter.com/fitbest/openfit.html#/plan) · [生产 HD 计划](https://cloud.thinkfiter.com/fitbest-hd/openfit.html#/plan)

## 下级页面与平台目录本地验收

- 开发基线为 7927b3a3。浏览器分别覆盖 320×700 手机触控、1180×820 HD 横屏、768×1024 HD 竖屏。验证官方计划列表及详情、采用每周日程、模板编辑、添加动作弹层、多周计划列表和编辑及周设置、动作详情与收藏、筛选、自定义动作表单、肌肉选择与结果、训练、历史、统计、结构平衡和设置。HD 竖屏额外验证固定周与轮换切换及安排训练日弹层。发布计划和平台动作先从真实 API 读取，再在 Service Worker 接管后模拟断网并打开详情。
- 生产式本地构建使用 Spring Boot、PostgreSQL 16、Redis 和带 Vary 响应头的静态服务。首次 HD 验收测得 1180 px 视口出现 1208 px 文档，定位为季节装饰溢出，收束到标题区域后复验通过。
- 迁移 V20.7 已在本地数据库成功应用。平台内容和个人计划 PostgreSQL 集成测试共 3 项通过，手机、HD、原生 Web 资源及后台构建通过。客户端 104 项和 HD 导航专项 8 项通过。 [客户端目录](../../../fit-best-trainer/src/openfit/platformCatalog.js) · [接口测试](../../../fitbest-server/src/test/java/com/ifitbest/server/module/PlatformTrainingContentPostgresTest.java) · [[wiki/主题/客户端与站点#计划与动作库下级页面适配]] · [[wiki/主题/后台基础维护与官网运营#平台计划和动作库管理]]
- Android Gradle 调试包构建并安装到 API 36 模拟器，通过 Capacitor WebView 检查官方计划、模板编辑、多周编辑、动作详情与肌肉页返回。内容来自本地后端的已发布快照，原生端通过缓存加载。iOS 真机和生产部署未验证。

## 下级页面与平台训练目录生产验收

- 用户授权推送并部署。远端基线 73e16fc0 已发布运营后台 A 版布局。整合时沿用该布局的导航和路由边界，并回归计划与动作库入口。生产发布使用 GitHub Actions 和迁移 V20.7。正式验收使用隔离浏览器、临时账号与合成数据，核对匿名/普通后台权限、草稿隔离、发布与采用、动作详情和下架，结束后核对验收数据清理。 [发布基线](https://github.com/shinelincx/fitbest/actions/runs/46607185607)

- 首轮 6c6f4fb1 的构建与测试通过。Web 镜像构建时，根目录 .dockerignore 过滤了后台编辑器引用的动作分类 JSON，发布失败并跳过生产部署。将单一分类资源纳入构建上下文后重发。 [首次流水线](https://github.com/shinelincx/fitbest/actions/runs/46614683003)

- 2026-12-01 01:40（太平洋时间），修复版 18b50ea5 完成构建测试、镜像发布和生产部署。部署日志核实实际使用的镜像版本。公网健康返回 UP，匿名训练目录返回 HTTP 200。直接核对生产 Flyway 最新版本为 V20.7。 [生产发布流水线](https://github.com/shinelincx/fitbest/actions/runs/46616155944) · [部署任务](https://github.com/shinelincx/fitbest/actions/runs/46616155944/job/142538105164)
- 平台管理员通过 A 版运营后台打开「基础维护 → 计划管理／动作库管理」，按编号搜索内置卧推，新建计划与动作草稿。匿名管理 API 返回 401，机构管理员 API 返回 403 且无菜单。两项草稿在公开目录中均不可见，计划引用未发布动作时发布返回 400。发布动作及计划后，两端读取并缓存真实公开内容。约 3 秒后下架两项验收内容，核实计划离开目录且动作返回停用状态，核实审计 6 条。 [计划管理](https://cloud.thinkfiter.com/fit-best/training-plans) · [动作库管理](https://cloud.thinkfiter.com/fit-best/exercise-library)
- 手机 390×844、HD 1180×820 的全新 Edge 配置均在生产完成 Service Worker 安装。关闭网络重开后，从一级「计划」打开官方计划并采用每周日程，复验模板编辑、添加动作、训练周期编辑、「我的 → 动作库」、动作详情和肌肉查询。按采用的计划开始训练，核对 60 kg 和 30 秒两种动作目标，记录一组，离线刷新续练，结束保存并从「计划训练记录」查到历史。升级前保存计划的两个旧 PWA 均通过新版提示原地升级，原计划保留，断网仍可打开训练周期。
- 生产下级页面专项覆盖 320×700 手机触控、1180×820 HD 横屏和 768×1024 HD 竖屏。复验导入确认、模板编辑 125% 字号、动作选择、训练周期列表与编辑、周设置、动作搜索与详情、收藏、筛选、自定义表单、肌肉结果、训练历史、统计、结构平衡和设置。HD 竖屏另验固定周、轮换及排程弹层。各检查点均无横向溢出。
- 核对本轮合成计划、动作、验收账号、测试机构及其审计记录的剩余数量合计为 0。Android 原生在 API 36 模拟器通过本地复验，iOS 真机待验收。 [[raw/S15-OpenFit 计划与动作库依据#下级页面与平台目录本地验收]]
