import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const transport = vi.hoisted(() => ({
  request: vi.fn(),
  ApiError: class extends Error { code = 500 },
}))
vi.mock('../src/api/client', () => transport)
vi.mock('../src/utils/auth', () => ({
  currentUserId: () => 'account-a',
  isCloudAccount: () => true,
  isCloudAuthed: () => true,
}))

const workout = {
  id: 'machine-record',
  date: '2026-11-17T00:00:00.000Z',
  machine: 'rower',
  mode: 'distance',
  durationSec: 150,
  distanceM: 790,
  avgSpeed: 15,
  avgHr: 142,
  calories: 32,
  cadence: 28,
  power: 128,
  target: 1000,
  completed: false,
} as const

beforeEach(() => {
  const records = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => records.get(key) ?? null,
    setItem: (key: string, value: string) => records.set(key, value),
    removeItem: (key: string) => records.delete(key),
  })
  vi.stubGlobal('navigator', { onLine: true })
  vi.resetModules()
  transport.request.mockReset()
})
afterEach(() => vi.unstubAllGlobals())

it('器械蓝牙名保留在本机、同一云端记录及备份中，不冒用型号或其他记录', async () => {
  const api = await import('../src/api')
  const session = { ...workout, bluetoothName: 'ROW-07' }
  transport.request.mockResolvedValueOnce({ id: 'server-id' })
  await api.saveSession(session)
  await api.flushMachineSessions()
  const body = transport.request.mock.calls[0][1].body
  expect(body.machineType).toBe('rower')
  expect(body).not.toHaveProperty('machineModel')
  expect(body).not.toHaveProperty('bluetoothName')
  const row = { ...body, id: 'server-id', clientId: session.id, machineModel: 'Asset Model' }
  transport.request.mockResolvedValueOnce({ items: [row] })
  const exported = await api.fetchSessions({ requireCloud: true })
  expect(exported).toHaveLength(1)
  expect(exported[0]).toMatchObject({ machine: 'rower', bluetoothName: 'ROW-07' })
  expect(api.parseSessionBackup(exported)[0].bluetoothName).toBe('ROW-07')
  for (const other of [{ clientId: 'other' }, { machineType: 'spin' }, { startedAt: '2026-11-18T00:00:00.000Z' }]) {
    transport.request.mockResolvedValueOnce({ items: [{ ...row, ...other }] })
    expect((await api.fetchSessions())[0].bluetoothName).toBeUndefined()
  }
})

it('导出走完云端分页，同一记录只保留一份', async () => {
  const cursor = '2026-11-17T00:00:00.000Z~ffffffff-ffff-4fff-8fff-ffffffffffff'
  const row = { id: 'server-id', clientId: workout.id, machineType: workout.machine, mode: workout.mode,
    startedAt: workout.date, durationSec: 150, distanceM: 790, calories: 32, completed: false }
  localStorage.setItem('fitbest:sessions:account-a', JSON.stringify([workout]))
  transport.request.mockResolvedValueOnce({ items: [row], nextCursor: cursor })
    .mockResolvedValueOnce({ items: [{ ...row, id: 'earlier', clientId: null }], nextCursor: null })
  const api = await import('../src/api')

  expect((await api.fetchSessions({ requireCloud: true })).map((s) => s.id))
    .toEqual([workout.id, 'earlier'])
  const nextUrl = new URL(transport.request.mock.calls[1][0], 'https://local.test')
  expect(nextUrl.searchParams.get('cursor')).toBe(cursor)
})

it('部分页请求失败时，普通历史可显示已读数据，完整备份会报错', async () => {
  const api = await import('../src/api')
  transport.request.mockResolvedValueOnce({ items: [], nextCursor: 'next' }).mockRejectedValueOnce(new Error('offline'))
  await expect(api.fetchSessions({ requireCloud: true })).rejects.toThrow('offline')
  transport.request.mockRejectedValueOnce(new Error('offline'))
  expect(await api.fetchSessions()).toEqual([])
})

it.each([[0, true], [125, false]] as const)('同步后保留本机步数 %i 和热量来源 %s，上传仍使用原契约', async (steps, caloriesReported) => {
  const api = await import('../src/api')
  const session = { ...workout, machine: 'treadmill', steps, calories: 0, caloriesReported } as const
  transport.request.mockResolvedValueOnce({ id: 'server-id' })
  await api.saveSession(session)
  await api.flushMachineSessions()
  const body = transport.request.mock.calls[0][1].body
  expect(body.calories).toBe(0)
  expect(body).not.toHaveProperty('steps')
  expect(body).not.toHaveProperty('caloriesReported')

  vi.resetModules()
  const reloaded = await import('../src/api')
  const fields = { steps, caloriesReported, calories: 0 }
  expect(reloaded.readAllSessions()[0]).toMatchObject({ ...fields, cloudSynced: true })
  const row = { ...body, id: 'server-id', clientId: session.id, power: 150 }
  transport.request.mockResolvedValueOnce({ items: [row] })
  const exported = await reloaded.fetchSessions({ requireCloud: true })
  expect(exported).toHaveLength(1)
  expect(exported[0]).toMatchObject({ ...fields, id: session.id, power: 150 })
  expect(reloaded.parseSessionBackup(exported)[0]).toMatchObject(fields)
  transport.request.mockResolvedValueOnce({ items: [] })
  expect(await reloaded.fetchSessions()).toEqual([])
})

it('不把本机附加指标套用到不同账号、机型或训练日期，保留云端热量', async () => {
  const api = await import('../src/api')
  const local = { ...workout, machine: 'stair', steps: 96, calories: 0, caloriesReported: false }
  const row = { id: 'server-id', clientId: local.id, machineType: 'stair', startedAt: local.date, calories: 0 }
  localStorage.setItem('fitbest:sessions:account-b', JSON.stringify([local]))
  transport.request.mockResolvedValueOnce({ items: [row] })
  expect((await api.fetchSessions())[0].steps).toBeUndefined()
  localStorage.setItem('fitbest:sessions:account-a', JSON.stringify([local]))
  for (const changed of [{ machineType: 'treadmill' }, { startedAt: '2026-12-01T08:00:00Z' }]) {
    transport.request.mockResolvedValueOnce({ items: [{ ...row, ...changed }] })
    const [session] = await api.fetchSessions()
    expect(session.steps).toBeUndefined()
    expect(session.caloriesReported).toBeUndefined()
  }
  transport.request.mockResolvedValueOnce({ items: [{ ...row, calories: 25 }] })
  const [actual] = await api.fetchSessions()
  expect(actual).toMatchObject({ calories: 25, steps: 96 })
  expect(actual.caloriesReported).toBeUndefined()
})

it('旧备份或异常附加字段不伪造热量和步数来源', async () => {
  const api = await import('../src/api')
  for (const session of [
    { ...workout, machine: 'stair', calories: 0 },
    { ...workout, steps: 55, caloriesReported: false },
    { ...workout, machine: 'treadmill', steps: -1, calories: 0, caloriesReported: 'true' },
    { ...workout, machine: 'stair', steps: 1.5, calories: NaN, caloriesReported: true },
  ]) {
    const [parsed] = api.parseSessionBackup([session])
    expect(parsed.steps).toBeUndefined()
    expect(parsed.caloriesReported).toBeUndefined()
  }
})

it('云端拒绝删除或清空时保留记录，确认后才清空本机副本', async () => {
  const api = await import('../src/api')
  localStorage.setItem('fitbest:sessions:account-a', JSON.stringify([workout]))
  localStorage.setItem('fitbest:sessions:account-b', JSON.stringify([{ ...workout, id: 'other-account' }]))
  transport.request.mockRejectedValueOnce(new Error('offline'))
  await expect(api.deleteSession(workout.id)).rejects.toThrow('offline')
  expect(api.readAllSessions()).toEqual([workout])

  transport.request.mockResolvedValueOnce({ ok: true })
  await api.deleteSession(workout.id)
  expect(api.readAllSessions()).toEqual([])

  const offline = { ...workout, syncState: 'pending' }
  localStorage.setItem('fitbest:sessions:account-a', JSON.stringify([offline]))
  transport.request.mockResolvedValueOnce({ deleted: 2 })
  await api.clearSessions()
  expect(transport.request).toHaveBeenLastCalledWith('/sessions/all', expect.objectContaining({
    method: 'DELETE', userId: 'account-a',
    body: { pendingIds: [workout.id], machineTypes: expect.arrayContaining(['rower', 'treadmill']) },
  }))
  expect(api.readAllSessions()).toEqual([])
  expect(localStorage.getItem('fitbest:sessions:account-b')).toContain('other-account')
})

it('导入验证备份记录，同一份备份重试使用同一恢复键', async () => {
  const api = await import('../src/api')
  expect(() => api.parseSessionBackup([{ ...workout, machine: 'unknown' }])).toThrow()
  const sanitized = api.parseSessionBackup([{ ...workout, syncState: 'failed' }, workout])
  expect(sanitized).toHaveLength(1)
  expect(sanitized[0].syncState).toBeUndefined()
  transport.request.mockResolvedValue({ id: 'server-id' })
  api.importSessions(sanitized)
  await api.flushMachineSessions()
  api.importSessions(sanitized)
  await api.flushMachineSessions()
  expect(transport.request).toHaveBeenCalledTimes(2)
  for (const call of transport.request.mock.calls) {
    expect(call[0]).toBe('/sessions/restore')
    expect(call[1].headers['Idempotency-Key']).toBe(workout.id)
  }
  expect(api.readAllSessions()).toHaveLength(1)
})

it('普通训练备份跳过明确标记为 A1 验收的记录', async () => {
  const api = await import('../src/api')
  const acceptance = { ...workout, id: 'a1-acceptance', a1Acceptance: true }
  expect(api.parseSessionBackup([acceptance, workout]).map((item) => item.id)).toEqual([workout.id])
})
