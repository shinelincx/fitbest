import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { authenticatedOwner, initializeSession } from '../native-app/session'
import { flushMachineSessions } from '../src/api'
import { clearTokens, getAccessUserId, setTokens } from '../src/api/client'
import { getSessionUser, logoutAccount } from '../src/utils/auth'

vi.mock('../src/i18n', () => ({ default: { t: (text: string) => text } }))
vi.mock('../src/api', () => ({ flushMachineSessions: vi.fn(async () => undefined) }))

const transport = vi.fn()
const profile = { id: 'user1', nickname: '测试用户', identities: {}, goals: {}, hasPassword: false }
const access = (sub = profile.id) => 'header.' + btoa(JSON.stringify({ sub })) + '.signature'
const response = (status = 200) => new Response(JSON.stringify(profile), { status })

beforeEach(() => {
  vi.clearAllMocks()
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  })
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('fetch', transport)
})
afterEach(() => vi.unstubAllGlobals())

it.each([null, 'guest', 'cloud:user1'])('没有凭证时直接显示登录页且不改动旧数据，缓存为 %s', async session => {
  if (session) localStorage.setItem('fitbest:session', JSON.stringify(session))
  if (session === 'guest') localStorage.setItem('fitbest:users', '[{"id":"guest"}]')
  if (session === 'cloud:user1') localStorage.setItem('fitbest:cloud-account', JSON.stringify(profile))
  const cached = getSessionUser()
  expect(await initializeSession()).toBeNull()
  expect(authenticatedOwner()).toBeNull()
  expect(getSessionUser()).toEqual(cached)
  expect(transport).not.toHaveBeenCalled()
  expect(flushMachineSessions).not.toHaveBeenCalled()
})

it('不接受游客身份的凭证', async () => {
  setTokens(access('guest'), 'refresh')
  expect(await initializeSession()).toBeNull()
  expect(transport).not.toHaveBeenCalled()
  expect(flushMachineSessions).not.toHaveBeenCalled()
})

it('首次恢复及已有资料的冷启动都先核对账号，确认后才补传', async () => {
  setTokens(access(), 'refresh')
  expect(authenticatedOwner()).toBeNull()
  transport.mockResolvedValueOnce(response()).mockResolvedValueOnce(response())
  expect(await initializeSession()).toMatchObject({ id: profile.id })
  expect(authenticatedOwner()).toBe(profile.id)
  expect(await initializeSession()).toMatchObject({ id: profile.id })
  expect(transport).toHaveBeenCalledTimes(2)
  expect(transport.mock.calls[1][0]).toMatch(/\/me$/)
  expect(flushMachineSessions).toHaveBeenCalledTimes(2)
})

it('退出登录后重启不创建游客', async () => {
  setTokens(access(), 'refresh')
  transport.mockResolvedValueOnce(response()).mockResolvedValueOnce(new Response(null, { status: 204 }))
  await initializeSession()
  await logoutAccount()
  expect(authenticatedOwner()).toBeNull()
  expect(await initializeSession()).toBeNull()
  expect(getSessionUser()).toBeNull()
  expect(flushMachineSessions).toHaveBeenCalledOnce()
})

it('刷新凭证失效后回到登录页，保留缓存但不能再进入应用', async () => {
  setTokens(access(), 'refresh')
  transport.mockResolvedValueOnce(response()).mockResolvedValueOnce(response(401)).mockResolvedValueOnce(response(401))
  await initializeSession()
  expect(await initializeSession()).toBeNull()
  expect(authenticatedOwner()).toBeNull()
  expect(getSessionUser()?.id).toBe(profile.id)
  expect(flushMachineSessions).toHaveBeenCalledOnce()
})

it.each([200, 401])('同一账号刷新成功后，以重试的认证结果为准，状态码 %s', async status => {
  setTokens(access(), 'refresh')
  const renewed = { accessToken: access() + '2', refreshToken: 'refresh2' }
  transport.mockResolvedValueOnce(response(401)).mockResolvedValueOnce(new Response(JSON.stringify(renewed)))
    .mockResolvedValueOnce(response(status))
  const user = await initializeSession()
  expect(user?.id ?? null).toBe(status === 200 ? profile.id : null)
  expect(getAccessUserId()).toBe(status === 200 ? profile.id : null)
  expect(flushMachineSessions).toHaveBeenCalledTimes(status === 200 ? 1 : 0)
})

it('重试响应到达前切换账号，旧请求的 401 不清除新登录', async () => {
  setTokens(access(), 'refresh')
  const renewed = { accessToken: access() + '2', refreshToken: 'refresh2' }
  transport.mockResolvedValueOnce(response(401)).mockResolvedValueOnce(new Response(JSON.stringify(renewed)))
    .mockImplementationOnce(async () => {
      setTokens(access('user2'), 'other-refresh')
      return response(401)
    })
  expect(await initializeSession()).toBeNull()
  expect(getAccessUserId()).toBe('user2')
  expect(flushMachineSessions).not.toHaveBeenCalled()
})

it.each(['logout', 'switch'])('请求期间身份变更时不进入旧账号也不补传，操作为 %s', async action => {
  setTokens(access(), 'refresh')
  transport.mockImplementationOnce(async () => {
    if (action === 'logout') clearTokens()
    else setTokens(access('user2'), 'other-refresh')
    return response()
  })
  expect(await initializeSession()).toBeNull()
  expect(flushMachineSessions).not.toHaveBeenCalled()
})

it('网络暂时异常允许重试，保留凭证且不创建游客', async () => {
  setTokens(access(), 'refresh')
  transport.mockRejectedValueOnce(new Error('offline'))
  await expect(initializeSession()).rejects.toThrow('offline')
  expect(getAccessUserId()).toBe(profile.id)
  expect(getSessionUser()).toBeNull()
  expect(flushMachineSessions).not.toHaveBeenCalled()
})
