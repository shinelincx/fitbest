import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getAccessToken, getRefreshToken, setTokens } from '../src/api/client'
import {
  getSessionUser, isCloudAuthed, loginWithWechat, loginWithWechatCode, loginWithWechatPhone,
  sendWechatBindCode, submitWechatPhone,
} from '../src/utils/auth'

vi.mock('../src/i18n', () => ({ default: { t: (text: string) => text } }))

const transport = vi.fn()
const entries = new Map<string, string>()
const phone = '13900000001'
const device = 'trainer-android'
const bindTicket = 'test-wechat-ticket'
const access = (sub: string) => `header.${btoa(JSON.stringify({ sub }))}.signature`
const login = {
  accessToken: access('fitbest-id'),
  refreshToken: 'refresh-test',
  user: {
    id: 'fitbest-id', nickname: '测试用户', hasPassword: false,
    identities: { phone: '139****0001', wechat: 'wx12***' },
    goals: { weeklyMinutes: 120, weeklySessions: 3 },
  },
}

function respond(body: unknown, status = 200) {
  transport.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }))
}

function expectPost(path: string, body: object) {
  const [url, options] = transport.mock.calls.at(-1)!
  expect(url).toMatch(new RegExp('/api/v1/auth/' + path + '$'))
  expect(options.method).toBe('POST')
  expect(JSON.parse(options.body)).toEqual(body)
}

beforeEach(() => {
  transport.mockReset()
  entries.clear()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  })
  vi.stubGlobal('fetch', transport)
})

afterEach(() => vi.unstubAllGlobals())

it('移动微信已绑定时用授权码换取 FitBest 会话并沿用云端资料映射', async () => {
  respond(login)
  const result = await loginWithWechatCode(' wx-code ', device)
  expectPost('wechat/login', { code: 'wx-code', client: 'app', device })
  expect(result).toEqual({ account: getSessionUser() })
  expect(getSessionUser()).toMatchObject({ id: 'fitbest-id', wechatOpenid: 'wx12***', goalMinutes: 120 })
  expect(getAccessToken()).toBe(login.accessToken)
  expect(getRefreshToken()).toBe(login.refreshToken)
  expect(isCloudAuthed()).toBe(true)
})

it('首次登录只把票据交给页面，未登录时也向云端发送绑定短信，成功补绑后才建立会话', async () => {
  respond({ needBindPhone: true, bindTicket })
  expect(await loginWithWechatCode('wx-code', device)).toEqual({ bindTicket })
  expect(getSessionUser()).toBeNull()
  expect(entries.size).toBe(0)

  respond({ sent: true, cooldown: 45, expiresIn: 180 })
  expect(await sendWechatBindCode(' ' + phone)).toMatchObject({ cooldown: 45, expiresIn: 180 })
  expectPost('sms/send', { phone, scene: 'bind' })
  expect(entries.size).toBe(0)

  respond(login)
  const account = await submitWechatPhone(bindTicket, phone + ' ', ' 012345 ', device)
  expectPost('wechat/phone', { bindTicket, phone, code: '012345', device })
  expect(account).toEqual(getSessionUser())
  expect(isCloudAuthed()).toBe(true)
  expect([...entries.values()].join('')).not.toContain(bindTicket)
})

it.each([
  null, {}, { needBindPhone: true }, { needBindPhone: true, bindTicket: ' ' },
  { ...login, needBindPhone: true, bindTicket }, { ...login, refreshToken: '' },
  { ...login, user: {} }, { ...login, accessToken: access('someone-else') },
  { ...login, user: { ...login.user, id: 'guest' }, accessToken: access('guest') },
])('异常微信登录响应不产生会话，样例 %#', async body => {
  respond(body)
  await expect(loginWithWechatCode('wx-code', device)).rejects.toThrow('微信登录返回异常')
  expect(entries.size).toBe(0)
})

it('不接受短信发送失败或补绑时凭证与资料归属不同的结果', async () => {
  respond({ sent: false })
  await expect(sendWechatBindCode(phone)).rejects.toThrow('短信发送失败')
  respond({ ...login, accessToken: access('other') })
  await expect(submitWechatPhone(bindTicket, phone, '012345', device)).rejects.toThrow('微信登录返回异常')
  expect(entries.size).toBe(0)
})

it('透传授权、发码、票据过期和绑定冲突错误，401 不刷新或清空旧凭证', async () => {
  setTokens(access('previous'), 'previous-refresh')
  respond({ message: '微信授权失败' }, 401)
  await expect(loginWithWechatCode('wx-code', device)).rejects.toThrow('微信授权失败')
  respond({ message: '发送过于频繁' }, 400)
  await expect(sendWechatBindCode(phone)).rejects.toThrow('发送过于频繁')
  for (const [status, message] of [[400, '绑定已过期，请重新授权微信登录'], [409, '该手机号已绑定其他微信账号']] as const) {
    respond({ message }, status)
    await expect(submitWechatPhone(bindTicket, phone, '012345', device)).rejects.toThrow(message)
  }
  expect(transport).toHaveBeenCalledTimes(4)
  expect(getAccessToken()).toBe(access('previous'))
  expect(getRefreshToken()).toBe('previous-refresh')
  expect(getSessionUser()).toBeNull()
})

it('微信登录响应到达前账号已切换，保留新会话', async () => {
  respond(login)
  const pending = loginWithWechatCode('wx-code', device)
  setTokens(access('new'), 'new-refresh')
  await expect(pending).rejects.toThrow('登录账号已切换')
  expect(getAccessToken()).toBe(access('new'))
  expect(getRefreshToken()).toBe('new-refresh')
  expect(getSessionUser()).toBeNull()
})

it('缺少授权码、票据或有效手机号和六位验证码时不发请求', async () => {
  await expect(loginWithWechatCode(' ', device)).rejects.toThrow('授权码')
  await expect(sendWechatBindCode('123')).rejects.toThrow('手机号')
  await expect(submitWechatPhone(' ', phone, '012345', device)).rejects.toThrow('绑定已过期')
  await expect(submitWechatPhone(bindTicket, '123', '012345', device)).rejects.toThrow('手机号')
  await expect(submitWechatPhone(bindTicket, phone, '1234', device)).rejects.toThrow('6 位数字')
  expect(transport).not.toHaveBeenCalled()
})

it('旧 Web 微信入口仍保持未开放', async () => {
  await expect(loginWithWechat()).rejects.toThrow('微信登录即将开放')
  await expect(loginWithWechatPhone(phone, '012345')).rejects.toThrow('微信登录即将开放')
  expect(transport).not.toHaveBeenCalled()
})
