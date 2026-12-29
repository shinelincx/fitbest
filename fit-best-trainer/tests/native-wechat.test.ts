import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { expo } from '../native-app/app.json'
import { authorizeWechat } from '../native-app/wechatAuth'
import { isWechatTestBuild, loginFlow } from '../native-app/loginFlow'

const { nativeModule, uuid } = vi.hoisted(() => ({ nativeModule: vi.fn(), uuid: vi.fn() }))
vi.mock('expo', () => ({ requireOptionalNativeModule: nativeModule }))
vi.mock('expo-crypto', () => ({ randomUUID: uuid }))

const sdk = {
  registerApp: vi.fn(),
  isWXAppInstalled: vi.fn(),
  addListener: vi.fn(),
  sendAuthRequest: vi.fn(),
}
const remove = vi.fn()
let controller: AbortController

beforeEach(() => {
  vi.useFakeTimers()
  controller = new AbortController()
  uuid.mockReturnValue('request-id')
  nativeModule.mockReturnValue(sdk)
  sdk.registerApp.mockResolvedValue(true)
  sdk.isWXAppInstalled.mockResolvedValue(true)
  sdk.addListener.mockReturnValue({ remove })
  sdk.sendAuthRequest.mockResolvedValue(true)
})

afterEach(() => {
  controller.abort()
  vi.useRealTimers()
  vi.resetAllMocks()
})

it('仿 FitShow 的 iOS 正式包与 Android 使用同一商店标识', () => {
  expect(expo.ios.bundleIdentifier).toBe('com.fitbest.www')
  expect(expo.android.package).toBe('com.fitbest.www')
})

it('移动配置与 iOS 回调一致，收到当前授权成功回调后才返回授权码', async () => {
  const { appId, universalLink } = expo.extra.wechat
  expect(expo.ios.scheme).toBe(appId)
  expect(expo.ios.associatedDomains).toContain('applinks:' + new URL(universalLink).hostname)
  const code = authorizeWechat(controller.signal)
  await vi.advanceTimersByTimeAsync(0)
  expect(sdk.registerApp).toHaveBeenCalledWith(appId, universalLink)
  expect(sdk.sendAuthRequest).toHaveBeenCalledWith('snsapi_userinfo', 'request-id')
  expect(sdk.addListener).toHaveBeenCalledWith('onAuthResult', expect.any(Function))
  expect(remove).not.toHaveBeenCalled()
  const callback = sdk.addListener.mock.calls[0][1]
  callback({ errorCode: 0, code: 'only-once', state: 'request-id' })
  callback({ errorCode: 0, code: 'duplicate', state: 'request-id' })
  expect(await code).toBe('only-once')
  expect(remove).toHaveBeenCalledTimes(1)
  expect(vi.getTimerCount()).toBe(0)
})

it.each([
  [{ errorCode: -4 }, '授权失败'],
  [{ errorCode: 0, code: '', state: 'request-id' }, '授权失败'],
  [{ errorCode: 0, code: 'stale', state: 'previous' }, '不匹配'],
])('授权被拒、空授权码及非本次回调均不可登录 %#', async (result, message) => {
  const code = authorizeWechat(controller.signal)
  await vi.advanceTimersByTimeAsync(0)
  sdk.addListener.mock.calls[0][1](result)
  await expect(code).rejects.toThrow(message)
  expect(remove).toHaveBeenCalledOnce()
})

it.each(['微信', 'App'])('%s 中取消后清理监听，忽略迟到的成功回调', async source => {
  const code = authorizeWechat(controller.signal)
  await vi.advanceTimersByTimeAsync(0)
  const callback = sdk.addListener.mock.calls[0][1]
  if (source === '微信') callback({ errorCode: -2 })
  else controller.abort()
  callback({ errorCode: 0, code: 'late', state: 'request-id' })
  expect(await code).toBeNull()
  expect(remove).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
})

it('微信未安装、未成功拉起、回调丢失均可安全重试', async () => {
  sdk.isWXAppInstalled.mockResolvedValueOnce(false)
  await expect(authorizeWechat(controller.signal)).rejects.toThrow('请先安装微信')
  expect(sdk.sendAuthRequest).not.toHaveBeenCalled()
  sdk.sendAuthRequest.mockResolvedValueOnce(false)
  await expect(authorizeWechat(controller.signal)).rejects.toThrow('无法发起')
  const waiting = expect(authorizeWechat(controller.signal)).rejects.toThrow('超时')
  await vi.advanceTimersByTimeAsync(120_000)
  await waiting
  expect(remove).toHaveBeenCalledTimes(2)
})

it('旧开发包缺少原生模块或注册时退出，不发起授权', async () => {
  nativeModule.mockReturnValueOnce(null)
  await expect(authorizeWechat(controller.signal)).rejects.toThrow('无法发起')
  const waiting = authorizeWechat(controller.signal)
  controller.abort()
  expect(await waiting).toBeNull()
  expect(sdk.addListener).not.toHaveBeenCalled()
  expect(sdk.sendAuthRequest).not.toHaveBeenCalled()
  expect(vi.getTimerCount()).toBe(0)
})

it('微信未启用时手机和邮箱表单都隐藏其他登录方式，保留原有登录及找回流程', () => {
  expect(loginFlow('phone')).toMatchObject({ showOtherMethods: false, codeStep: 'smsCode' })
  expect(loginFlow('email')).toMatchObject({ showOtherMethods: false, password: true })
  expect(loginFlow('phonePassword')).toMatchObject({ password: true, back: 'phone' })
  expect(loginFlow('recoverEmail').codeStep).toBe('recoverEmailCode')
})

it.each(['-metro', '-wechat'])('Android %s 联调包在登录表单显示微信，普通包和验证码等步骤保持隐藏', suffix => {
  const version = expo.version + suffix
  expect(isWechatTestBuild('com.ifitbest.app', version)).toBe(false)
  expect(isWechatTestBuild('com.fitbest.www', expo.version)).toBe(false)
  expect(isWechatTestBuild(null, null)).toBe(false)
  const testBuild = isWechatTestBuild('com.fitbest.www', version)
  expect(testBuild).toBe(true)
  for (const step of ['phone', 'email'] as const) expect(loginFlow(step, testBuild).showOtherMethods).toBe(true)
  for (const step of ['smsCode', 'recoverEmail', 'wechatPhone', 'wechatCode'] as const) {
    expect(loginFlow(step, testBuild).showOtherMethods).toBe(false)
  }
})

it('微信补绑不会进入普通手机验证码登录或密码找回', () => {
  expect(loginFlow('wechatPhone')).toMatchObject({ binding: true, contact: 'sms', codeStep: 'wechatCode', enteringCode: false })
  expect(loginFlow('wechatCode')).toMatchObject({ binding: true, recovery: false, enteringCode: true, back: 'wechatPhone' })
  expect(loginFlow('smsCode').binding).toBe(false)
})
