import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { contactError, saveAccountPassword, signInTrainer } from '../native-app/accountAccess'
import { currentUserId, isCloudAuthed, sendSecurityCode } from '../src/utils/auth'

vi.mock('../src/i18n', () => ({ default: { t: (text: string) => text } }))

const transport = vi.fn()
const id = 'trainer-a'
const phone = '13900000001'
const email = 'user@example.test'
const code = '123456'
const device = 'trainer-android'
const newPassword = { old: '', next: 'new-pass', confirmation: 'new-pass' }

function response(body: object, status = 200) {
  return new Response(JSON.stringify(body), { status })
}

function signedIn(owner = id, hasPassword = true) {
  return response({
    accessToken: `header.${btoa(JSON.stringify({ sub: owner }))}.signature`,
    refreshToken: `refresh-${owner}`,
    user: { id: owner, hasPassword, nickname: '训练者', identities: { phone, email } },
  })
}

function expectRequest(path: string, method: string, body: object) {
  const [url, options] = transport.mock.calls.at(-1)!
  expect(url).toMatch(new RegExp('/api/v1' + path + '$'))
  expect(options.method).toBe(method)
  expect(JSON.parse(options.body)).toEqual(body)
}

beforeEach(() => {
  const entries = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  })
  vi.stubGlobal('fetch', transport)
  transport.mockReset()
})

afterEach(() => vi.unstubAllGlobals())

it('找回密码只登录已绑定账号，短信和邮箱都传 existingOnly，登录验证码不能直接当作重设请求', async () => {
  transport.mockResolvedValueOnce(response({ message: '账号不存在' }, 404))
  await expect(signInTrainer('sms', phone, code, true, device)).rejects.toThrow('账号不存在')
  expectRequest('/auth/sms/login', 'POST', { phone, code, device, existingOnly: true })
  expect(currentUserId()).toBeNull()
  transport.mockResolvedValueOnce(signedIn())
  const user = await signInTrainer('email', ' USER@EXAMPLE.TEST ', code, true, device)
  expectRequest('/auth/email/login', 'POST', { email, code, device, existingOnly: true })
  expect(user.id).toBe(id)
  expect(isCloudAuthed()).toBe(true)
  expect(transport).toHaveBeenCalledTimes(2)
})

it('已设密码账号使用独立身份验证码，重设失败保留会话，成功后要求重新登录', async () => {
  transport.mockResolvedValueOnce(signedIn())
  const user = await signInTrainer('sms', phone, code, true, device)
  transport.mockResolvedValueOnce(response({ cooldown: 20 }))
  await expect(sendSecurityCode(user.id, 'email')).resolves.toMatchObject({ cooldown: 20 })
  expectRequest('/me/security/code', 'POST', { channel: 'email' })
  const verification = { channel: 'email' as const, code: '654321' }
  const form = { ...newPassword, verification }
  transport.mockResolvedValueOnce(response({ ok: false }))
  await expect(saveAccountPassword(user, form)).rejects.toThrow('修改失败')
  expect(isCloudAuthed()).toBe(true)
  transport.mockResolvedValueOnce(response({ ok: true }))
  await expect(saveAccountPassword(user, form)).resolves.toBe('reauth')
  expectRequest('/me/password/recovery', 'PUT', { password: newPassword.next, verification })
  expect(isCloudAuthed()).toBe(false)
  expect(localStorage.getItem('fitbest:refresh')).toBeNull()
})

it('普通验证码登录保留首次登录语义，无密码账号走首次设置，不误发重设请求', async () => {
  transport.mockResolvedValueOnce(signedIn(id, false))
  const user = await signInTrainer('email', email, code, false, device)
  expectRequest('/auth/email/login', 'POST', { email, code, device })
  transport.mockResolvedValueOnce(response({ ok: true }))
  await expect(saveAccountPassword(user, newPassword)).resolves.toBe('saved')
  expectRequest('/me/password', 'PUT', { password: newPassword.next })
  expect(isCloudAuthed()).toBe(true)
})

it('联系方式、验证码、两次密码和账号归属都通过后才可提交', async () => {
  expect(contactError('sms', '13')).toMatch(/手机号/)
  await expect(signInTrainer('email', 'missing', code, true, device)).rejects.toThrow('邮箱')
  await expect(signInTrainer('password', email, 'password', true, device)).rejects.toThrow('验证码')
  await expect(signInTrainer('sms', phone, '123', true, device)).rejects.toThrow('验证码')
  expect(transport).not.toHaveBeenCalled()
  transport.mockResolvedValueOnce(signedIn())
  const user = await signInTrainer('password', phone, 'password', false, device)
  expectRequest('/auth/password/login', 'POST', { account: phone, password: 'password', device })
  await expect(saveAccountPassword(user, { ...newPassword, confirmation: 'mismatch' })).rejects.toThrow('不一致')
  await expect(saveAccountPassword(user, { ...newPassword, verification: { channel: 'email', code: '12' } })).rejects.toThrow('验证')
  await expect(saveAccountPassword(user, newPassword)).rejects.toThrow('原密码')
  transport.mockResolvedValueOnce(signedIn('other'))
  await signInTrainer('sms', phone, code, false, device)
  await expect(saveAccountPassword(user, { ...newPassword, old: 'passwd' })).rejects.toThrow('已切换')
  expect(transport).toHaveBeenCalledTimes(2)
})
