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
