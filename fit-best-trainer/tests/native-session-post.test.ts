import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { MachineSession } from '../src/types'

// 使用原生请求封装和真实账号校验，只替换存储与网络，避免向线上写测试记录。
vi.mock('../src/api/clientPlatform', () => import('../src/api/clientPlatform.native'))
vi.mock('expo-secure-store', () => ({
  getItem: (key: string) => localStorage.getItem(key),
  setItem: (key: string, value: string) => localStorage.setItem(key, value),
}))

const session: MachineSession = {
  id: 'current-session', machine: 'treadmill', bluetoothName: 'YJ0-SPro-000007', mode: 'free',
  date: '2026-12-25T05:58:00.000Z', endedAt: '2026-12-25T05:58:41.000Z',
  durationSec: 41, distanceM: 10, avgSpeed: 0.88, calories: 3, avgHr: 0, cadence: 0, power: 0, completed: true,
}
const send = vi.fn<typeof fetch>()

function signIn(id: string) {
  localStorage.setItem('fitbest:session', JSON.stringify('cloud:' + id))
  localStorage.setItem('fitbest:cloud-account', JSON.stringify({ id }))
  localStorage.setItem('fitbest.access', 'test.' + btoa(JSON.stringify({ sub: id })) + '.test')
}

beforeEach(() => {
  vi.resetModules()
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  })
  vi.stubGlobal('fetch', send.mockReset())
  vi.stubGlobal('navigator', { onLine: true })
  signIn('account-a')
})
afterEach(() => vi.unstubAllGlobals())

it('结束即发出原生 POST，报告可先打开，重复结束和补传共用同一次请求', async () => {
  const api = await import('../src/api')
  const response = Promise.withResolvers<Response>()
  send.mockReturnValueOnce(response.promise)
  const saving = api.saveSession({ ...session, sportTypeCode: 4 })
  expect(send).toHaveBeenCalledTimes(1)
  const [url, options] = send.mock.calls[0]
  expect(url).toBe('https://cloud.thinkfiter.com/fit-best/api/v1/sessions')
  expect(options).toMatchObject({
    method: 'POST',
    headers: { 'Idempotency-Key': session.id, Authorization: 'Bearer ' + localStorage.getItem('fitbest.access') },
  })
  const body = JSON.parse(String(options?.body))
  expect(body).toMatchObject({ sportTypeCode: 4, source: 'ble', machineType: 'treadmill', durationSec: 41, distanceM: 10, mode: 'free' })
  expect(body).not.toHaveProperty('bluetoothName')
  await expect(saving).resolves.toMatchObject(session)
  await api.saveSession(session)
  const flush = api.flushMachineSessions()
  response.resolve(Response.json({ id: 'saved' }))
  await flush
  expect(api.readAllSessions()).toEqual([{ ...session, sportTypeCode: 4, cloudSynced: true }])
  expect(send).toHaveBeenCalledTimes(1)
})

it('云端回读与备份恢复保留原始目标，旧记录不补猜分类', async () => {
  const api = await import('../src/api')
  const goal = { sportTypeCode: 2, targetType: 1, targetValue: 2.5 }
  send.mockResolvedValueOnce(Response.json({ items: [{ ...goal, id: 'remote', machineType: 'treadmill',
    startedAt: session.date, durationSec: 50, distanceM: 95, calories: 3 }] }))
  const records = await api.fetchSessions({ requireCloud: true })
  expect(records[0]).toMatchObject(goal)
  expect(api.parseSessionBackup(records)[0]).toMatchObject(goal)
  expect(api.parseSessionBackup([session])[0]).not.toHaveProperty('sportTypeCode')
})

it('旧请求挂起时仍立即提交本次训练，旧请求失败不影响新记录确认', async () => {
  const api = await import('../src/api')
  const older = Promise.withResolvers<Response>()
  send.mockReturnValueOnce(older.promise).mockResolvedValueOnce(Response.json({ id: 'saved' }))
  localStorage.setItem('fitbest:sessions:account-a', JSON.stringify([{ ...session, id: 'old', syncState: 'pending' }]))
  const flush = api.flushMachineSessions()
  await Promise.resolve()
  expect(send).toHaveBeenCalledTimes(1)
  await api.saveSession(session)
  expect(send).toHaveBeenCalledTimes(2)
  expect(send.mock.calls[1][1]?.headers).toMatchObject({ 'Idempotency-Key': session.id })
  older.reject(new TypeError('offline'))
  await flush
  expect(api.readAllSessions()).toMatchObject([{ id: session.id, cloudSynced: true }, { id: 'old', syncState: 'pending' }])
  expect(send).toHaveBeenCalledTimes(2)
})

it('当次请求被限流时，旧队列返回后不会立即重复投递', async () => {
  const api = await import('../src/api')
  const older = Promise.withResolvers<Response>()
  send.mockReturnValueOnce(older.promise).mockResolvedValueOnce(Response.json({}, { status: 429 }))
  await api.saveSession({ ...session, id: 'old' })
  await api.saveSession(session)
  await new Promise(resolve => setTimeout(resolve, 0))
  older.resolve(Response.json({ id: 'older' }))
  await api.flushMachineSessions()
  expect(send).toHaveBeenCalledTimes(2)
  expect(api.readAllSessions()).toMatchObject([{ id: session.id, syncState: 'pending' }, { id: 'old', cloudSynced: true }])
})

it('删除等待当次提交完成，即使之前的补传已失败也不能让新请求在删除后写回', async () => {
  const api = await import('../src/api')
  const older = Promise.withResolvers<Response>()
  const current = Promise.withResolvers<Response>()
  send.mockReturnValueOnce(older.promise).mockReturnValueOnce(current.promise)
    .mockResolvedValueOnce(Response.json({ ok: true })).mockResolvedValueOnce(Response.json({ id: 'older' }))
  await api.saveSession({ ...session, id: 'old' })
  const flush = api.flushMachineSessions()
  await api.saveSession(session)
  older.reject(new TypeError('offline'))
  await flush
  const deleting = api.deleteSession(session.id)
  await Promise.resolve()
  expect(send).toHaveBeenCalledTimes(2)
  current.resolve(Response.json({ id: 'saved' }))
  await deleting
  await api.flushMachineSessions()
  expect(send.mock.calls[2][1]?.method).toBe('DELETE')
  expect(api.readAllSessions().map(s => s.id)).toEqual(['old'])
})

it('清空历史等待旧请求期间刚结束的训练应保留，清空完成后立即提交', async () => {
  const api = await import('../src/api')
  const older = Promise.withResolvers<Response>()
  send.mockReturnValueOnce(older.promise).mockResolvedValueOnce(Response.json({ deleted: 1 }))
    .mockResolvedValueOnce(Response.json({ id: 'saved' }))
  await api.saveSession({ ...session, id: 'old' })
  const clearing = api.clearSessions()
  await api.saveSession(session)
  expect(send).toHaveBeenCalledTimes(1)
  older.resolve(Response.json({ id: 'older' }))
  await clearing
  await api.flushMachineSessions()
  expect(JSON.parse(String(send.mock.calls[1][1]?.body)).pendingIds).toEqual([])
  expect(send.mock.calls[2][1]).toMatchObject({ method: 'POST', headers: { 'Idempotency-Key': session.id } })
  expect(api.readAllSessions()).toEqual([{ ...session, cloudSynced: true }])
})

it.each([['缺少记录 ID', 200, 'pending'], ['服务暂不可用', 503, 'pending'], ['参数错误', 400, 'failed']])(
  '%s 时不把记录当成提交成功，重试沿用同一幂等键',
  async (_, status, state) => {
    const api = await import('../src/api')
    send.mockResolvedValueOnce(Response.json({}, { status })).mockResolvedValueOnce(Response.json({ id: 'saved' }))
    await api.saveSession(session)
    await api.flushMachineSessions()
    expect(api.readAllSessions()).toMatchObject([{ syncState: state }])
    expect(send).toHaveBeenCalledTimes(1)
    await api.flushMachineSessions(true)
    expect(api.readAllSessions()).toEqual([{ ...session, cloudSynced: true }])
    expect(send.mock.calls.map(([, options]) => new Headers(options?.headers).get('Idempotency-Key')))
      .toEqual([session.id, session.id])
  },
)

it('结束时账号已经切换，不能借用新账号投递，切回原账号后补传', async () => {
  const api = await import('../src/api')
  const owner = api.getMachineSessionOwner()
  signIn('account-b')
  await api.saveSession(session, owner)
  expect(api.readAllSessions()).toHaveLength(0)
  expect(send).not.toHaveBeenCalled()
  signIn('account-a')
  send.mockResolvedValueOnce(Response.json({ id: 'saved' }))
  await api.flushMachineSessions()
  expect(send).toHaveBeenCalledTimes(1)
  expect(api.readAllSessions()).toMatchObject([{ id: session.id, cloudSynced: true }])
})
