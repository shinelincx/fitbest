import { afterEach, expect, it, vi } from 'vitest'
import { fetchApi } from '../src/api/clientPlatform'
import { fetchTrainingCatalog, fetchExploreVideos } from '../native-app/exploreCatalog'
import { isSportMachine, recordMachines, selectedSport, sportName } from '../native-app/showMachines'
import { machineCatalog } from '../src/utils/machineCatalog'
import type { MachineNavigation } from '../src/api/machineNavigationRules'

vi.mock('../src/api/clientPlatform', () => ({
  apiBase: 'https://example.test/fit-best/api/v1',
  fetchApi: vi.fn(),
}))

const transport = vi.mocked(fetchApi)
afterEach(() => { transport.mockReset() })

const configured: MachineNavigation = {
  configuredOrder: true, bleRules: [], resistanceDisabledPatterns: [],
  machineTypes: [
    { code: 'upright', names: { 'zh-CN': '门店健身车', en: 'Club bike' }, sortOrder: 1 },
    { code: 'ski', names: { 'zh-CN': '滑雪机' }, sortOrder: 2 },
    { code: 'bike', names: { 'zh-CN': '风阻单车' }, sortOrder: 3 },
  ],
}

it('内置目录覆盖 FitBest 八种有氧器械，心率带和力量器械不混入', () => {
  const local = machineCatalog(null, 'zh-CN')
  expect(local.map(item => item.name)).toEqual([
    '跑步机', '动感单车', '划船机', '椭圆机', '楼梯机', '滑雪机', '风阻单车', '健身车',
  ])
  expect(local.every(item => isSportMachine(item.type))).toBe(true)
  expect(['pin', 'heartRate', 'rep', 'sled'].some(isSportMachine)).toBe(false)
  expect(selectedSport(local, 'ski')?.name).toBe('滑雪机')
  expect(selectedSport(local, 'bike')?.type).toBe('bike')
  expect(selectedSport(local, 'upright')?.type).toBe('upright')
})

it('按 FitBest 可见配置排序，首页选择与侧栏名称一致，找不到首选时回退到可见项', () => {
  const items = machineCatalog(configured, 'zh-CN')
  expect(items.map(item => item.type)).toEqual(['upright', 'ski', 'bike'])
  expect(selectedSport(items, 'spin')).toBe(items[0])
  expect(selectedSport(items, 'upright')?.name).toBe('门店健身车')
  expect(sportName(machineCatalog(configured, 'en-US'), 'upright')).toBe('Club bike')
  expect(sportName(items, 'upright')).toBe('门店健身车')
  const selected = selectedSport(machineCatalog(null, 'zh-CN').filter(item => item.type !== 'ski'), 'ski')
  expect(selected?.type).toBe('spin')
})

it('已隐藏的器械保留历史筛选，不重新出现在运动侧栏，空配置保持为空', () => {
  const catalog = machineCatalog({ ...configured, machineTypes: [] }, 'zh-CN')
  expect(selectedSport(catalog, 'spin')).toBeUndefined()
  const records = [{ machine: 'ski' }, { machine: 'ski' }, { machine: 'rower' }] as const
  expect(recordMachines(catalog, records).map(item => item.type)).toEqual(['rower', 'ski'])
  expect(catalog).toEqual([])
  expect(recordMachines(machineCatalog(configured, 'zh-CN'), records).map(item => item.type))
    .toEqual(['upright', 'ski', 'bike', 'rower'])
})

it('按器械拆分风景、程式和间歇，忽略力量和未定义分类', async () => {
  const stage = { phase: 'work', by: 'time', target: 30 }
  const template = { mode_type: 'continuous', stages: [stage] }
  const card = { id: 'p', kind: 'MODE_TEMPLATE', title: 'A', template }
  transport.mockResolvedValue(Response.json([
    { id: 's', kind: 'SCENIC', title: 'B' }, card,
    { ...card, id: 'i', template: { mode_type: 'interval', stages: [stage, stage], repeats: 3 } },
    { ...card, machineType: 'bike' }, { ...card, template: { ...template, sport: 'strength' } },
    { ...card, template: { mode_type: 'free', stages: [] } },
  ]))
  const result = await fetchTrainingCatalog('treadmill', new AbortController())
  expect(result.videos.map(v => v.id)).toEqual(['s'])
  expect(result.courses.map(c => c.kind)).toEqual(['program', 'interval'])
  expect(transport).toHaveBeenCalledOnce()
})

it('只接入当前器械课程和风景，忽略训练程序及不匹配的器械内容', async () => {
  transport.mockResolvedValue(Response.json([
    { id: 'c1', title: '骑行', kind: 'VOD', machineType: 'spin' },
    { id: 's1', title: '海滨', kind: 'SCENIC' },
    { id: 'p1', title: '分段', kind: 'PROGRAM', segments: [] },
    { id: 'c2', title: '跑步', kind: 'VOD', machineType: 'treadmill' },
    { id: 't1', title: '教练', kind: 'COACH' },
  ]))
  const result = await fetchExploreVideos('spin', new AbortController())
  expect(result.map(video => video.id)).toEqual(['c1', 's1'])
  expect(transport).toHaveBeenCalledOnce()
  expect(transport.mock.calls[0][0]).toMatch(/machineType=spin$/)
})

it.each(['ski', 'bike', 'upright', 'rower'] as const)('%s 使用自身类型取目录，空数据不借用其他器械', async machine => {
  transport.mockResolvedValue(Response.json([]))
  expect(await fetchExploreVideos(machine, new AbortController())).toEqual([])
  expect(transport).toHaveBeenCalledOnce()
  expect(transport.mock.calls[0][0]).toContain('machineType=' + machine)
})
