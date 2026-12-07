# S17 · KPower 海康接入参考

## 2026-12-01 · 用户需求记录

- 在 Fitbest 参考同机工作区 `D:/project/kpower` 的海康接入与环境配置。后台增加海康授权管理、门禁设备信息的添加配置、手动开门和关门及常开和常关，以及人员人脸和卡号的下发、修改、删除和查询。
- 为移动端提供人脸质量检查接口。用户指定用 `grill-with-docs` 逐轮确认方案。

## 2026-12-01 · KPower 仓库证据

- 仓库 `lincx2026/kpower`，固定提交 `9648a5b4d9253a4b078acc47821406e3e24198ea`。KPower 通过 OAuth 授权码交换普通 `UserAccessToken` 并刷新，可查看令牌状态。 [OAuth 实现](https://github.com/lincx2026/kpower/blob/9648a5b4d9253a4b078acc47821406e3e24198ea/server/src/main/java/cn/kpower/platform/HikOAuth.java) · [用户令牌](https://github.com/lincx2026/kpower/blob/9648a5b4d9253a4b078acc47821406e3e24198ea/server/src/main/java/cn/kpower/platform/HikUserTokens.java)
- 后台提供外设与物理空间的初次绑定、同一请求重试、能力查询和同步入口。云端适配使用 `device/direct` 透传设备，可新增或修改人员、按员工编号查询或删除指定人员。人脸有 KPower 历史实机记录，卡片写入存在于适配器和测试，未看到该生产路径的卡号下发验收。令牌、权限、标识和回执需与 Fitbest SaaS 团队模式分别核对。 [后台接口](https://github.com/lincx2026/kpower/blob/9648a5b4d9253a4b078acc47821406e3e24198ea/server/src/main/java/cn/kpower/platform/HikAccessController.java) · [设备透传](https://github.com/lincx2026/kpower/blob/9648a5b4d9253a4b078acc47821406e3e24198ea/server/src/main/java/cn/kpower/platform/HikDirectDevice.java) · [KPower 实机记录](https://github.com/lincx2026/kpower/blob/9648a5b4d9253a4b078acc47821406e3e24198ea/docs/wiki/kpower/raw/2026-11-11-hik-isolated-face-live-revoked.md)
- 手机人脸录入代码有图片大小、解码、方向和 JPEG 归一化处理。当前已查源码未发现四种远程控门的业务实现或人脸语义质量检测接口。 [人脸录入](https://github.com/lincx2026/kpower/blob/9648a5b4d9253a4b078acc47821406e3e24198ea/server/src/main/java/cn/kpower/platform/HikRealFaceCapture.java)
- 查阅只读源码、已归档的接口证据及配置键名。已查的环境示例没有海康键，源码中可见 `HIK_APP_KEY`、`HIK_APP_SECRET`、`HIK_USER_ACCESS_TOKEN`、`HIK_TEAM_NO`、`HIK_OAUTH_REDIRECT_URI`、`HIK_TOKEN_STORE_KEY_BASE64`、`HIK_FACE_ENCRYPTION_KEY_BASE64` 等应用、授权、令牌存储与人脸存储职责。未迁移或记录真实配置值，未调用设备。

## 2026-12-01 · Fitbest 与厂商对照

- Fitbest 海康底座的最近提交为 `35a4cd39ad1b173842cbae2e24dc3958b86fa52e`，目前支持 SaaS 团队凭据交换和刷新，按环境映射定位设备并以批次核对回执。后台可按手机号查找和代录，现有照片入口负责尺寸、解码与压缩。 [Fitbest 海康客户端](https://github.com/shinelincx/fitbest/blob/35a4cd39ad1b173842cbae2e24dc3958b86fa52e/fitbest-server/src/main/java/com/ifitbest/server/module/dooraccess/DoorAccessCloud.java) · [Fitbest 后台接口](https://github.com/shinelincx/fitbest/blob/35a4cd39ad1b173842cbae2e24dc3958b86fa52e/fitbest-server/src/main/java/com/ifitbest/server/module/dooraccess/DoorAccessController.java)
- 海康企业园区云门禁方案说明海康互联产品支持远程开门、常开与禁用等业务。产品说明无法单独确定第三方 SaaS 的接口授权、各动作参数及试点固件的回读。 [海康企业园区云门禁方案](https://www.hikmall.com/solution/detail?contentId=665458)

## 2026-12-01 · 海康互联接口适用性

- 硬件层云透传远程控门标记支持第三方 SaaS，需要远程控门权限和设备能力 `supportRemoteControlDoor`。支持单次开门、关门进入受控模式、常开进入自由模式、常关进入禁用模式。成功返回的 `traceId` 是厂商回执。该页请求头表与 SaaS 通用团队授权说明的范围需试点确认。门禁应用层独立的远程开门与当前查到的门状态查询页仅支持内部自建应用。 [SaaS 硬件远程控门](https://open.hikiot.com/documents/detail/11?docId=1831886784464760909) · [门禁应用远程开门](https://open.hikiot.com/documents/detail/11?docId=1833751628570767458) · [门状态查询](https://open.hikiot.com/documents/detail/11?docId=1831865779386134586) · [SaaS 授权说明](https://open.hikiot.com/documents/detail/11?docId=2065322761601241170)
- 当前核对的两份能力查询页仅支持内部自建应用，Fitbest SaaS 试点需用固件、现场门号和授权能力核验。海康设备列表、详情、添加和删除页标记支持第三方 SaaS。通过二维码加入设备会变更云端归属，设备删除会移出团队，本地解绑需独立定义。 [设备能力查询](https://open.hikiot.com/documents/detail/11?docId=1831876897873670162) · [门禁应用能力](https://open.hikiot.com/documents/detail/11?docId=1833751588439666742) · [设备列表](https://open.hikiot.com/documents/detail/11?docId=1823929491626471444) · [设备详情](https://open.hikiot.com/documents/detail/11?docId=1823919348339781680) · [添加设备](https://open.hikiot.com/documents/detail/11?docId=1854095472785121370) · [删除设备](https://open.hikiot.com/documents/detail/11?docId=1854095550891450459)
- 海康团队人脸质量评分 `faceDetect` 的接口页仅标记支持内部自建应用，需要图片 URL。原有 SaaS 添加人脸凭证属于另一接口。当前查到的文档不足以证明 Fitbest SaaS 能直接获取海康人脸质量分数。 [海康人脸质量评分](https://open.hikiot.com/documents/detail/11?docId=1877246888928108590)

## 2026-12-01 · 首轮用户确认与日志需求

- 应用密钥和应用授权相关配置均在 Fitbest 后台配置，更新了原先只从部署环境提供应用机密的方案。
- 从已授权的海康团队选择设备，将设备绑定到门店，并在后台维护设备相关配置。
- 手动开门、关门、常开、常关使用海康接口字段，操作无需二次确认。
- 门禁人员和移动端人脸质量检查按首轮建议。管理关联训练账号的人员、凭证和通行授权；由 Fitbest 预检照片质量，接入手机端拍照流程。
- 新增门禁日志管理，用于查看门禁相关记录。日志数据来源、采集历史范围和查看权限尚待明确。

## 2026-12-01 · 门禁日志与后台配置基线

- 海康历史开门记录的分页和详情均标记支持第三方 SaaS，要求获取门禁开门数据权限。可按时间、设备或门点、人员、认证方式和结果查询，包含刷卡、刷脸、远程开门及认证失败。当前文档未明确历史保留期、时区及延迟。当前核对的实时开门订阅仅支持门禁内部应用。 [开门记录分页](https://open.hikiot.com/documents/detail/11?docId=1826091918791094342) · [开门记录详情](https://open.hikiot.com/documents/detail/11?docId=1825874051600560217) · [实时开门事件](https://open.hikiot.com/documents/detail/11?docId=1826897078723358752)
- KPower 通过同一历史接口同步，使用时间窗口重叠，完整读取一轮分页后才推进同步位置，并按团队及记录标识核对归属。历史记录没有公开的控门 `traceId` 或后台操作者关联字段。硬件控门接口接受命令、门号和可选通道与控制类型，未提供常开或常关时长。 [KPower 历史接口](https://github.com/lincx2026/kpower/blob/9648a5b4d9253a4b078acc47821406e3e24198ea/server/src/main/java/cn/kpower/platform/HikGateway.java#L94-L110) · [KPower 同步逻辑](https://github.com/lincx2026/kpower/blob/9648a5b4d9253a4b078acc47821406e3e24198ea/server/src/main/java/cn/kpower/platform/HikAccess.java#L166-L215) · [控门合同](https://open.hikiot.com/documents/detail/11?docId=1831886784464760909) · [下发批次详情](https://open.hikiot.com/documents/detail/11?docId=1825873804237287508)
- Fitbest 已有操作审计和照片的 AES-GCM 加密示例。门禁业务将审核、授权提交、撤权等写入审计；授权提交的成功表示本地队列受理。现有下发状态只保留可变化的记录，成功后清理批次号，不能补出完整历史。实际设备通行还没有接入。 [操作审计](https://github.com/shinelincx/fitbest/blob/35a4cd39ad1b173842cbae2e24dc3958b86fa52e/fitbest-server/src/main/java/com/ifitbest/server/module/admin/SystemAudit.java) · [门禁同步](https://github.com/shinelincx/fitbest/blob/35a4cd39ad1b173842cbae2e24dc3958b86fa52e/fitbest-server/src/main/java/com/ifitbest/server/module/dooraccess/DoorAccessSync.java) · [照片加密示例](https://github.com/shinelincx/fitbest/blob/35a4cd39ad1b173842cbae2e24dc3958b86fa52e/fitbest-server/src/main/java/com/ifitbest/server/module/dooraccess/DoorAccessPhotos.java)

## 2026-12-01 · 第二轮用户确认

- 人员权限按设备下发；控门按已配置的具体门点。
- 门禁日志直接查询海康可用历史，无需将海康历史同步到 Fitbest。
- 应用配置、控门权限和其余日志范围按第二轮建议。

## 2026-12-01 · 人脸质量检测模型

- OpenCV Zoo YuNet `face_detection_yunet_2023mar.onnx`，固定提交 `48b10fa505aeb51fbd127fc60a5c660040e823b7`，文件 SHA-256 `8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4`。模型以 MIT 许可随服务发布，Java 通过 `org.openpnp:opencv:4.9.0-0` 调用 `FaceDetectorYN`。人脸数量和关键点来自模型，亮度、清晰度及姿态门槛由 Fitbest 判定。 [固定版本与许可](https://github.com/opencv/opencv_zoo/tree/48b10fa505aeb51fbd127fc60a5c660040e823b7/models/face_detection_yunet)

## 2026-12-01 · 门禁扩展生产证据

- 发布提交 `6b338efabd6dc2586d7a2becb4aab7309f2c121e`。第一次尝试的中央依赖仓库返回 HTTP 429。第二次通过构建测试、镜像冒烟和发布，生产配置密码校验阻止切换。恢复以活动发布的运行配置为基线，仅合并有效的门禁主密钥。Compose 核对全部其他参数后，由 GitHub 仓库公钥封装为 Secret 更新载荷。没有在验收记录保存凭据。 [发布提交](https://github.com/shinelincx/fitbest/commit/6b338efabd6dc2586d7a2becb4aab7309f2c121e) · [发布流水线](https://github.com/shinelincx/fitbest/actions/runs/46624492893) · [配置恢复](https://github.com/shinelincx/fitbest/actions/runs/46627661910)
- 第三次尝试复用已通过验证的镜像，生产任务于 10:45:31 UTC 完成切换。服务端镜像摘要 `sha256:d5bec47864802f45d8b626bda4f0baa2d09a1cc96deefdea8f8740f34b911784`，Web 镜像摘要 `sha256:e8ad4a71f54939ad55cf280cd17a22a093c340059dab7bdaad48925c5f932ce4`。 [生产部署任务](https://github.com/shinelincx/fitbest/actions/runs/46624492893/job/142574500507)
- 同一时点的线上只读核验确认运行版本、Flyway `20.8` 成功以及加密主密钥格式有效。海康应用未配置或启用，启用团队及绑定设备均为 0。照片公网源站与照片加密密钥缺失。记录只包含状态和计数。 [生产只读验收](https://github.com/shinelincx/fitbest/actions/runs/46629310348)
- 公网健康为 `UP`，readiness 和前端入口为 200。后台新门禁脚本 `door-access-DzIBM250.js` 包含运营接口路径，手机入口脚本 `index-CrvTalYf.js` 包含照片质量接口路径。匿名应用配置、设备列表、照片质量接口返回 401。生产后台浏览器打开门禁入口后，地址确认保护中止后续页面操作。 [健康探针](https://cloud.thinkfiter.com/actuator/health) · [后台门禁入口](https://cloud.thinkfiter.com/fit-best/door-access) · [手机入口](https://cloud.thinkfiter.com/fitbest/)

## 2026-12-01 · 开发者凭据与调试平台复核

- 海康 `/auth/exchangeAppToken` 使用应用 Key、Secret。当前 `/auth/third/saas/getSaasAccessToken` 和 `/auth/third/saas/refreshSaasAccessToken` 的请求头表同时要求 `App-Access-Token` 与 `User-Access-Token`。前者以 `authTeamNo` 换目标团队凭证，后者还需现有团队令牌和刷新令牌。海康授权码接口可取得作为前置凭证的 `userAccessToken`。 [获取应用访问凭证](https://open.hikiot.com/documents/detail/11?docId=2065339819361644625) · [获取团队访问凭证](https://open.hikiot.com/documents/detail/11?docId=1981639347967160410) · [刷新团队访问凭证](https://open.hikiot.com/documents/detail/11?docId=1981639387167129698) · [授权码获取用户访问凭证](https://open.hikiot.com/documents/detail/11?docId=1825505918251511813)
- 核对调试工具公开前端脚本 `chunk-0e045b77.5770ff89.js`。工具按应用读取应用令牌和用户令牌，将已有值填入接口请求头。用户令牌尚未取得时，凭证区提供授权入口。未登录海康调试平台发起授权或执行真实接口。 [海康 API 调试平台](https://open.hikiot.com/util)
- 海康 SaaS 身份与授权说明的 2026-06-12 版另列 JSSDK 或 Web 弹窗的免密授权流程。文档将产生的团队访问凭证用于后续 SaaS 业务请求。现网没有接入该流程，其回调与刷新完整组合仍需验证。 [SaaS 身份及授权流程](https://open.hikiot.com/documents/detail/11?docId=2065322761601241170) · [SaaS 免密登录](https://open.hikiot.com/documents/detail/11?docId=2066693808250503181)

## 2026-12-01 · 获取团队和部门编号复核

- 海康官方 SaaS 测试指南指向海康互联 App 的「团队管理」查看「团队 ID」。开放平台测试团队页面将 `teamNo` 标为「团队编号」。Fitbest 把设备所属且已授权的海康团队编号传作 `authTeamNo`。 [测试 SaaS 应用](https://open.hikiot.com/documents/detail/13?docId=2039952866512551945) · [获取授权团队访问凭证](https://open.hikiot.com/documents/detail/11?docId=1981639347967160410)
- 部门资源说明给出系统生成的 `BM` 前缀。查询子部门可从根组织开始，响应 `data.teamDepartVOs` 中含名称和编号；查询详情时省略 `departNo` 可取根部门。两个查询页的当前应用类型均为「团队内部应用」。 [部门资源说明](https://open.hikiot.com/documents/detail/11?docId=1867167254601556059) · [查询部门通讯录](https://open.hikiot.com/documents/detail/11?docId=1846101620354736178) · [查询部门详情](https://open.hikiot.com/documents/detail/11?docId=1852175355436359754)

## 2026-12-01 · 海康错误 400024 复核

- 用户在 Fitbest 校验并保存海康团队时收到 `400024`。海康公共错误码将其归类为当前应用类型不受该接口支持。公开的团队凭证页将获取与刷新标注为「所有」，具体应用真实返回的调用阶段还未核实。 [海康公共错误码](https://open.hikiot.com/documents/detail/11?docId=1823649026990485552) · [获取团队令牌](https://open.hikiot.com/documents/detail/11?docId=1981639347967160410) · [刷新团队令牌](https://open.hikiot.com/documents/detail/11?docId=1981639387167129698)
- 同期公开的海康 SaaS Web 授权时序图说明在用户同意授权后，回调地址将带回团队访问凭证。该入口尚未在 Fitbest 上线，当前代码调用应用交换端点及按团队编号的令牌端点。 [海康 SaaS Web 授权](https://open.hikiot.com/documents/detail/11?docId=2066693808250503181) · [已部署令牌代码](https://github.com/shinelincx/fitbest/blob/6b338efabd6dc2586d7a2becb4aab7309f2c121e/fitbest-server/src/main/java/com/ifitbest/server/module/dooraccess/DoorAccessCloud.java#L327-L349)

## 2026-12-01 · 内部自建应用实查

- 已登录的海康控制台显示当前 Fitbest 配置使用的 `best` 位于「内部自建应用」，当前账号 SaaS 列表为空。两端应用 Key 后四位一致。现网仍按 SaaS 换取目标团队令牌，这一应用类型错配解释了该路径上的 `400024`。 [海康控制台](https://open.hikiot.com/workbench) · [海康公共错误码](https://open.hikiot.com/documents/detail/11?docId=1823649026990485552)
- 在海康调试台使用已有凭据，部门详情接口留空 `departNo`，返回 HTTP 200、业务 `code=0`、`level=0` 和实际 `departNo`。只读取部门，未操作门锁或改变海康权限。成员查询在浏览器自动化连接中断前未完成。 [查询部门详情](https://open.hikiot.com/documents/detail/11?docId=1852175355436359754) · [查询部门下成员](https://open.hikiot.com/documents/detail/11?docId=1852175434050195640)
- 12:41 UTC 复测团队归属成功。在海康调试台使用 `best` 的已有令牌，按 Fitbest 配置的部门查询一条成员记录，返回 HTTP 200 和业务 `code=0`。响应的 `teamNo` 与 Fitbest 已保存的授权团队编号相同。验收仅保留状态及匹配结果。 [查询部门下成员](https://open.hikiot.com/documents/detail/11?docId=1852175434050195640)

## 2026-12-01 · 生产团队用户凭据复验

- 13:08 UTC，曾停用的 `FITBEST` 团队使用原编号提交启用。Fitbest 提示海康接口错误 `400019`，页面仍显示已停用。官方错误码将 `400019` 定义为 `UserAccessToken` 无效。随后在海康调试台用 `best` 已有的请求头按原部门查询一条成员记录，返回 `code=0` 和与 Fitbest 相同的 `teamNo`。留存状态和匹配结果。 [海康公共错误码](https://open.hikiot.com/documents/detail/11?docId=1823649026990485552) · [查询部门下成员](https://open.hikiot.com/documents/detail/11?docId=1852175434050195640)
- 生产页面中的待输入值具有 `at-` 前缀，团队仍停用。公开文档的响应示例将 `at-` 用作 `appAccessToken`，将 `ut-` 用作 `userAccessToken`。仅记录类型前缀。 [获取应用访问凭证](https://open.hikiot.com/documents/detail/11?docId=2065339819361644625) · [获取用户访问凭证](https://open.hikiot.com/documents/detail/11?docId=1825505918251511813)

## 2026-12-06 · 门禁管理工作台重整

- 用户要求合并海康初始化配置、新增设备弹窗与门点配置、门禁用户与凭证录入、一次性及时间段临时授权、两个日志默认最近一小时，以及退出三项旧侧栏菜单。核对当前海康配置只回读状态和截断 Key，设备绑定和门点使用独立接口，普通门禁授权只支持自然日截止。 [当前管理页面](https://github.com/shinelincx/fitbest/blob/bf4d04b9c0ecbcf31e7a794080d9197ced110fa6/fit-best-admin/src/pages/door-access/Operations.tsx) · [[wiki/主题/门店门禁#门禁管理工作台重整]]
- 已核对海康互联开放平台和海康人员访客管理方案。访客方案包含限次控制，公开资料尚未证实当前 Fitbest 互联接口与试点设备支持首次通行后立即拒绝后续通行。时间段方案复用本项目已验收的设备端权限时间计划。 [海康互联开放平台](https://open.hikiot.com/) · [海康人员访客管理方案](https://www.hikmall.com/solution/detail?contentId=673690) · [[wiki/主题/门店门禁#厦门运动馆现场验收]]
- 本地实现证据，基线为 bf4d04b9，工作分支为 codex/door-access-management。前端入口位于 fit-best-admin/src/pages/door-access/Operations.tsx 和 Users.tsx。后端迁移为 fitbest-server/src/main/resources/db/migration/V40__door_access_temporary_windows.sql。浏览器回归维护在 fit-best-admin/tests/maintenance.spec.ts，五项通过。真实 PostgreSQL 16、Redis 和模拟海康的 DoorAccessPostgresTest 十项通过。新时间计划按测试指定门点与 10:00–11:00 下发。生产及真实设备行为本轮未验证。 [[wiki/主题/门店门禁#门禁管理工作台重整]]

## 2026-12-06 · 设备列表与关联用户复审

- 用户在本地预览中要求设备表直接展示门点操作并可按门点、设备和序列号搜索。新增用户、临时授权等统一使用用户筛选选择器。取消单独控门配置，以已有角色和业务范围执行控门。 [[wiki/主题/门店门禁#设备列表、关联用户与控门权限复审]]
- 本轮基于 codex/door-access-management 本地工作区，门点表与控门位于 Operations.tsx，关联用户共用 LinkedDoorUser.tsx，权限与用户候选端点分别实现在 DoorAccessOperations 和 DoorAccessService。前端构建通过，门禁和会员档案六项浏览器回归通过，PostgreSQL、Redis 与模拟海康集成测试十项通过。 [[wiki/主题/门店门禁#设备列表、关联用户与控门权限复审]]

## 2026-12-06 · 门禁设备列表与单门点配置

- 用户要求使用标准查询栏，监控作为默认控门类型。一台设备对应一个门点，启用状态与设备状态拆列，设备状态行内刷新，操作列统一为编辑及四项控门命令。 [[wiki/主题/门店门禁#门禁设备列表与单门点配置]]
- 本地代码位于 fit-best-admin/src/pages/door-access/Operations.tsx 和 fitbest-server/src/main/java/com/ifitbest/server/module/dooraccess/DoorAccessOperations.java。归档迁移 V41__door_access_point_archive.sql 保留原门号和通道。maintenance.spec.ts 六项和 DoorAccessPostgresTest 十项通过，现场未操作真实门禁。 [[wiki/主题/门店门禁#门禁设备列表与单门点配置]]

## 2026-12-06 · 门禁用户与日志查询栏

- 用户要求门禁用户、人员通行记录和门禁操作日志的查询栏统一采用已确认的门禁设备查询栏规范。 [[wiki/主题/门店门禁#门禁用户与日志查询栏规范]]
- 查询栏和状态调整位于 fit-best-admin/src/pages/door-access/Users.tsx 的 DoorUsers、Operations.tsx 的 DoorLogs。构建和 maintenance.spec.ts 六项门禁相关用例通过，模拟接口验证查询参数，内置浏览器复核三页筛选布局。 [[wiki/主题/门店门禁#门禁用户与日志查询栏规范]]

## 2026-12-06 · 门禁工作台生产发布与验收

- 用户明确授权将本地数轮门禁管理变更合并后推送、部署生产并验收。发布采用主线 CI/CD 及可回溯的镜像，核对增量迁移 V40、V41。 [[wiki/主题/门店门禁#门禁工作台生产发布与验收]]
- 22:16:32（太平洋时间），生产脚本验证部署 sha-6f1723731c4e1355a51c4d59f6be7b3edd5ba430。公网健康和就绪均为 UP。后台入口加载 index-B6jx161y.js，五个门禁直达入口返回 200，7 个匿名请求返回 401。CI Firefox 后台 39 项通过，DoorAccessPostgresTest 10 项通过，Flyway 到 V41。 [生产部署任务](https://github.com/shinelincx/fitbest/actions/runs/47760706466/job/146437278015) · [构建与测试任务](https://github.com/shinelincx/fitbest/actions/runs/47760706466/job/146434237822) · [OpenAPI](https://cloud.thinkfiter.com/v3/api-docs)
- 登录状态下核对五个页面。设备在线状态刷新收到海康型号和固件回执，厦门设备发现查询返回一项。关联用户查询提交无个人资料的筛选值返回空结果。通行记录和操作日志查询最近一小时均为空，未显示失败。生产未提交门禁配置、凭证写入、授权或远程控门。 [[wiki/主题/门店门禁#门禁工作台生产发布与验收]]
