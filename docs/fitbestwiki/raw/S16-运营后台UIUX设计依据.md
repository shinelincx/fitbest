# 运营后台 UI/UX 设计依据

## 2026-12-04 · 运营后台菜单重组依据

- 用户在本轮提出重新按模块整理菜单、尽量每页独立，并要求先梳理。附图的红框覆盖「台账」「门店待办与工单」「基础档案」「离线记录」四个页面内入口，截图标注要求单独设为菜单。标注用于定位用户所指的入口。 [用户提供的标注截图](assets/2026-12-04-admin-navigation/equipment-assets-menu-reference.png) · [[wiki/主题/后台基础维护与官网运营#运营后台菜单重组草案]]
- 2026-12-04 核对远端主线 1264f7eb。资产组件确有图中四项，「门店待办与工单」同时包含待建账与工单，「基础档案」同时展示多个资源，离线页同时读取本机队列及服务端冲突。单台资产通过原 SN 关联。 [资产组件](https://github.com/shinelincx/fitbest/blob/1264f7eb8630c4811da13a41d7c528e061ce16e7/fit-best-admin/src/pages/assets/index.tsx) · [后台侧栏](https://github.com/shinelincx/fitbest/blob/1264f7eb8630c4811da13a41d7c528e061ce16e7/fit-best-admin/src/layouts/AdminLayout.tsx) · [后台路由](https://github.com/shinelincx/fitbest/blob/1264f7eb8630c4811da13a41d7c528e061ce16e7/fit-best-admin/src/router/index.tsx)
- 复核门禁内功能入口、预约规则和记录、储物柜的三类日志、器械内容类型和 iOS／Android 发布页以确定拆分边界。Ant Design 侧栏适用于使用频率高的管理导航。本轮证据用于菜单设计，无生产登录态或权限改动。 [门禁](https://github.com/shinelincx/fitbest/blob/1264f7eb8630c4811da13a41d7c528e061ce16e7/fit-best-admin/src/pages/door-access/index.tsx) · [预约](https://github.com/shinelincx/fitbest/blob/1264f7eb8630c4811da13a41d7c528e061ce16e7/fit-best-admin/src/pages/StoreReservations.tsx) · [储物柜](https://github.com/shinelincx/fitbest/blob/1264f7eb8630c4811da13a41d7c528e061ce16e7/fit-best-admin/src/pages/StoreLockers.tsx) · [训练内容](https://github.com/shinelincx/fitbest/blob/1264f7eb8630c4811da13a41d7c528e061ce16e7/fit-best-admin/src/pages/equipment-content/index.tsx) · [App 发布](https://github.com/shinelincx/fitbest/blob/1264f7eb8630c4811da13a41d7c528e061ce16e7/fit-best-admin/src/pages/system/AppReleases.tsx) · [Ant Design 导航](https://ant.design/docs/spec/navigation-cn/)

## 2026-12-04 · 菜单命名与基础档案拆分反馈

- 用户明确把一级「用户与会员」改为「用户管理」，将现有用户业务页改名「账号管理」，把「体测记录」放在「用户管理」下，并要求继续拆分器械资产「基础档案」。本轮修订菜单方案，应用仍沿用现有实现。 [[wiki/主题/后台基础维护与官网运营#运营后台菜单重组草案]]
- 对照主线 1264f7eb，现行用户、体测和后台员工三处路由分别对应不同对象及权限。资产的型号表单合并规格、保修和编码，渠道表单合并资质、授信和账期，授权表单同时处理三类作业人员和渠道交付门店。建议把各自独立任务拆为十个侧栏入口。 [[wiki/主题/后台基础维护与官网运营#器械资产基础档案拆分]] · [后台路由](https://github.com/shinelincx/fitbest/blob/1264f7eb8630c4811da13a41d7c528e061ce16e7/fit-best-admin/src/router/index.tsx) · [资产组合页](https://github.com/shinelincx/fitbest/blob/1264f7eb8630c4811da13a41d7c528e061ce16e7/fit-best-admin/src/pages/assets/index.tsx) · [现行资产表单](https://github.com/shinelincx/fitbest/blob/1264f7eb8630c4811da13a41d7c528e061ce16e7/fit-best-admin/src/pages/assets/ActionForm.tsx)

## 2026-12-04 · 运营后台菜单改版实施

- 用户确认按修订目录开发，按设计规范优化界面，完成后推送和部署。当前实现证据见统一菜单、浏览器回归和 V38 迁移。 [菜单配置](../../../fit-best-admin/src/router/menu.ts) · [浏览器回归](../../../fit-best-admin/tests/maintenance.spec.ts) · [V38](../../../fitbest-server/src/main/resources/db/migration/V38__independent_asset_model_specification.sql)
- 保留 Fitbest 红色主题、暗色侧栏、顶栏唯一页标题与横向筛选。媒体控件沿用加号、右侧缩略图、点击预览和右上角删除规则。 [媒体选择](../../../fit-best-admin/src/components/AdminFilePicker.tsx) · [Ant Design 导航](https://ant.design/docs/spec/navigation-cn/) · [Ant Design 上传](https://ant.design/components/upload-cn/)

## 2026-12-04 · 运营后台菜单改版最终验收

- 本地 Firefox 31 项通过。真实 PostgreSQL 验证迁移 V38 和各页局部写入，服务端复跑 134 项通过、7 项按环境条件跳过。本地全量初跑使用了错误 Redis 地址且数据库与 JVM 时钟暂有偏差，调整连接后复跑通过。资产本地 HTTP 服务停止后，浏览器可通过 Service Worker 缓存直达离线同步页。 [正式发布](https://github.com/shinelincx/fitbest/actions/runs/47305613809) · [[raw/S06-构建与部署#2026-12-04 · 运营后台菜单改版生产发布]]

## 2026-12-06 · 顶栏品牌筛选调整

- 用户要求取消右上角「全部 / HYROX / BTWE」，需要过滤的页面在搜索栏提供品牌选项。核对主线 2064b510 的共享顶栏、品牌训练查询和运营概览聚合。 [原顶栏](https://github.com/shinelincx/fitbest/blob/2064b51030a2e5b7c1698fe3d156c3996dfb2090/fit-best-admin/src/layouts/AdminLayout.tsx) · [服务端聚合与查询](https://github.com/shinelincx/fitbest/blob/2064b51030a2e5b7c1698fe3d156c3996dfb2090/fitbest-server/src/main/java/com/ifitbest/server/module/admin/AdminService.java) · [[wiki/主题/后台基础维护与官网运营#页面内品牌筛选]]
- 浏览器在生产模式构建上使用受控接口样例。测试覆盖账号管理、用户品牌训练、品牌训练记录和手环与器械会话，核对实际 app 查询参数与重置行为。初次回归发现 Ant Design 表单标签在无障碍名称中附加冒号，品牌字段去掉冒号后通过。 [浏览器回归](../../../fit-best-admin/tests/approved-layout.spec.ts)
