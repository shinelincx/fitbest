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
