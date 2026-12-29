## Agent skills

### FitBest Android ADB development

本项目各会话在真机联调 FitBest 原生 Android 时，默认使用用户指定的无线 ADB 手机 `192.168.0.23:5555`（型号 `23078RKD5C`）、`fit-best-trainer/native-app` 的 `com.fitbest.www` 同签名 Debug 开发包和 Metro Fast Refresh。即使手机还装有旧开发包，也只操作 `com.fitbest.www`。旧图标和旧开发包由用户自行处理。此约定只适用于本项目。

- 用 `adb devices -l` 核对地址、型号和在线状态，断线时用 `adb connect 192.168.0.23:5555` 重连。设备命令显式使用 `adb -s 192.168.0.23:5555`。目标离线或型号不匹配时先报告，不回退到旧 USB 手机或其他设备。
- 先检查已装包和 `http://127.0.0.1:8081/status` 的项目根目录，复用本工作区的 Metro，不中断其他会话。服务缺失才从 `fit-best-trainer` 执行 `npm run preview:native -- --localhost --port 8081`。ADB 重连后用 `adb -s 192.168.0.23:5555 reverse tcp:8081 tcp:8081` 恢复转发，核对真机加载的是本工作区代码。
- JS、TS、TSX、样式及普通界面改动优先热刷新，必要时重新加载 JS。开发包缺失或原生依赖、权限、原生配置等变化时再构建同签名 Debug 包并覆盖安装。不要卸载或清数据来解决签名问题。真机训练中避免触发可能中断器械连接的重载或重装。
- Windows 无线热刷新时复用本项目的 `fit-best-trainer/scripts/wireless-metro.mjs` 守护进程。若未运行，在确认指定手机、开发包与项目目录后，从 `fit-best-trainer` 隐藏窗口启动 `npm run metro:wireless`。此脚本会检查 8081、重连目标并恢复转发，勿另启重复服务。
- 详见 [ADB 开发包与热刷新](docs/fitbestwiki/wiki/主题/客户端与站点.md#adb-开发包与热刷新)。

### 仿 FitShow App 签名

仿 FitShow 版 FitBest Android 的 Debug、debugOptimized、微信联调包和发布包统一用 `com.fitbest.www` 及 NewAiFitbest 原商店签名，按需原位覆盖。日常热更新使用 `-metro` 开发版，可联调微信。内置 JS 的 `-wechat` 和普通发布版不会热刷新，切回热更新时需同签名覆盖为开发版。开发包仅限指定真机联调，禁止分发或上架。Android 签名资料及 iOS 测试文件位置见[仿 FitShow 发布包与测试证书](docs/fitbestwiki/wiki/主题/客户端与站点.md#仿-fitshow-发布包与测试证书)。密钥、密码和描述文件留在仓库外。

### 仿 FitShow iOS 测试包

仿 FitShow 的 iOS 正式包使用 `com.fitbest.www`（Expo 默认值），临时测试包仅使用 `com.testnow.www`。按最终签名包的 Bundle ID 核对登录配置和回调。

本项目在 Windows 向 USB iPhone 安装仿 FitShow 版 FitBest 时，优先按 [iOS 测试包复用流程](docs/fitbestwiki/wiki/主题/客户端与站点.md#ios-测试包复用流程)检查本机缓存 `%LOCALAPPDATA%\FitBest\ios-native-51743930099`。纯 JS、TS、TSX、样式及随 JS 导出的资源改动，原生兼容时复用未签名 iPhoneOS 包，在本机重新导出 Hermes、组包、签名和安装。无需重跑 Xcode。原生模块、配置、权限、原生资源或运行时变更时重新核对并按需用 macOS 编译。

- 使用 `261216` 测试资料和 `com.testnow.www` 之前核对描述文件、目标真机及同标识应用。发现其他应用占用时，不能沿用以前单次覆盖的许可。安装后回读名称和版本。不卸载、不清数据。
- 证书、密码、设备号、签名 IPA 仅留本机。公开云构建沿用测试分支隔离方式，保留 main 和本地业务改动。此前的单次云构建许可不扩展到上传新代码或签名文件。

### Issue tracker

Issues and specs live in GitHub Issues for `shinelincx/fitbest`. Read `docs/agents/issue-tracker.md` when working with tickets.

### Triage labels

Read `docs/agents/triage-labels.md` when applying a triage role to an issue.

### Domain docs

Fitbest uses a single-context layout. Read `docs/agents/domain.md` when exploring domain terminology or architecture decisions.

## Project knowledge base

Read `docs/fitbestwiki/index.md` for cross-module context. Read `docs/fitbestwiki/AGENTS.md` before answering from the wiki or maintaining it.

### Documentation

- For project requirements, designs, standards, business changes, and acceptance criteria or results—including those discussed in Q&A—create or update Chinese Markdown in UTF-8 under `docs/fitbestwiki/wiki/` within the current task. No additional save confirmation is needed.

- Reuse existing topic pages. Follow the vault's `AGENTS.md` for sources, metadata, links, index updates, and append-only logging.

- Before implementation, record context, scope, constraints, proposed changes, rationale, and open questions. Afterward, add actual results and acceptance evidence. Clearly label drafts, approved decisions, failed checks, and untested items.

- Documentation is complete only when files are saved, UTF-8 and links are checked, and the index and log are updated. Provide file links in the final response and report incomplete work explicitly.

### Decisions

- Before recommending or acting, consult relevant Wiki pages and sources. Verify current code, configuration, tests, or reliable external evidence when needed. Treat outdated Wiki claims as subject to revision.

- Separate facts, preferences, assumptions, and unknowns. Exercise independent judgment by respectfully challenging unsupported proposals, explaining tradeoffs, and recommending evidence-based alternatives.

- Clarify gaps that materially affect scope, correctness, or irreversible outcomes before dependent actions. Continue authorized, reversible work with explicit assumptions when those gaps do not affect it.

- Record decisions, evidence, rationale, and superseded conclusions in the Wiki. Preserve the canonical sources defined above and link to them so each source has one authoritative version.
