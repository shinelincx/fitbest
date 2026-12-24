import { beforeEach, expect, it, vi } from 'vitest'
import { cacheKey, type MachineNavigation } from '../src/api/machineNavigationRules'

const { storage, fetchApi } = vi.hoisted(() => ({
  storage: { getItemSync: vi.fn(), setItemSync: vi.fn() },
  fetchApi: vi.fn(),
}))
vi.mock('expo-sqlite/kv-store', () => ({ default: storage }))
vi.mock('../src/platform/localData', () => import('../src/platform/localData.native'))
vi.mock('../src/api/clientPlatform.native', () => ({ apiBase: '/api/v1', fetchApi }))

const navigation: MachineNavigation = {
  machineTypes: [{ code: 'treadmill', names: { 'zh-CN': '跑步机' }, sortOrder: 10 }],
  bleRules: [{ machineType: 'treadmill', match: 'prefix', patterns: ['YJ01-'], preferredProtocol: 'PRIVATE', priority: 10 }],
  resistanceDisabledPatterns: ['PB-'],
  configuredOrder: true,
}

beforeEach(() => {
  vi.resetModules()
  vi.resetAllMocks()
  const entries = new Map<string, string>()
  storage.getItemSync.mockImplementation(key => entries.get(key) ?? null)
  storage.setItemSync.mockImplementation((key, value) => entries.set(key, value))
})

it('首次挂载才从原生存储读取，重启后可沿用上次校验成功的蓝牙规则', async () => {
  const first = await import('../src/api/machineNavigation.native')
  expect(storage.getItemSync).not.toHaveBeenCalled()
  expect(first.readMachineNavigation()).toBeNull()
  fetchApi.mockResolvedValueOnce(Response.json(navigation))
  await Promise.all([first.fetchMachineNavigation(), first.fetchMachineNavigation()])
  expect(fetchApi).toHaveBeenCalledOnce()
  expect(storage.setItemSync).toHaveBeenCalledWith(cacheKey, JSON.stringify(navigation))

  vi.resetModules()
  const restarted = await import('../src/api/machineNavigation.native')
  const cached = restarted.readMachineNavigation()
  expect(cached).toEqual(navigation)
  expect(restarted.matchBleRule(cached, 'yj01-S7Pro-000007')?.preferredProtocol).toBe('PRIVATE')
  expect(restarted.isResistanceDisabled(cached, 'PB-1')).toBe(true)
  fetchApi.mockRejectedValueOnce(new Error('offline'))
  await expect(restarted.fetchMachineNavigation()).rejects.toThrow('offline')
  expect(restarted.readMachineNavigation()).toEqual(navigation)
})

it('无效响应保留上次规则，有效空配置覆盖旧值', async () => {
  storage.setItemSync(cacheKey, JSON.stringify(navigation))
  const api = await import('../src/api/machineNavigation.native')
  fetchApi.mockResolvedValueOnce(Response.json({ ...navigation, bleRules: [{ priority: 1, patterns: [null] }] }))
  await expect(api.fetchMachineNavigation()).rejects.toThrow('Invalid machine navigation')
  expect(api.readMachineNavigation()).toEqual(navigation)
  const empty = { machineTypes: [], bleRules: [], resistanceDisabledPatterns: [] }
  fetchApi.mockResolvedValueOnce(Response.json(empty))
  expect(await api.fetchMachineNavigation()).toEqual(empty)
  expect(api.readMachineNavigation()).toEqual(empty)
  expect(JSON.parse(storage.getItemSync(cacheKey))).toEqual(empty)
})

it('损坏的缓存、原生存储不可用均不阻断在线加载', async () => {
  const api = await import('../src/api/machineNavigation.native')
  storage.getItemSync.mockReturnValueOnce('{').mockReturnValueOnce('{}').mockImplementationOnce(() => { throw new Error('busy') })
  for (let i = 0; i < 3; i++) expect(api.readMachineNavigation()).toBeNull()
  storage.setItemSync.mockImplementationOnce(() => { throw new Error('full') })
  fetchApi.mockResolvedValueOnce(Response.json(navigation))
  expect(await api.fetchMachineNavigation()).toEqual(navigation)
  expect(api.readMachineNavigation()).toEqual(navigation)
})
