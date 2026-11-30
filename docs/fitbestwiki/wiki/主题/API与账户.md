---
type: topic
updated: 2026-11-18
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
