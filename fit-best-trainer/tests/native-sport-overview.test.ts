import { afterEach, expect, it, vi } from 'vitest'
import { loadTrainingRecords } from '../src/hooks/useTrainingOverview'
import { sportSession } from '../native-app/useSportOverview'
import { activityWeek } from '../native-app/dailyGoalPreview'

const data = vi.hoisted(() => ({ fetchSessions: vi.fn(), fetchStrengthSessions: vi.fn(), fetchActivity: vi.fn() }))
vi.mock('../src/api', () => data)
vi.mock('../src/utils/activity', () => data)
vi.mock('../src/utils/auth', () => ({ isCloudAccount: () => true }))
vi.mock('../src/i18n', () => ({ default: { t: (label: string) => label } }))
afterEach(() => vi.resetAllMocks())

const monday = new Date(2026, 11, 28)
const workout = {
  app: 'cardio' as const, id: 'session', date: new Date(2026, 11, 28, 8, 30).toISOString(),
  machine: 'spin' as const, mode: 'free' as const, completed: false, durationSec: 900, calories: 350,
  distanceM: 2500, avgSpeed: 10, cadence: 60, power: 100, avgHr: 123,
}

it('原生运动记录覆盖 FitBest 有氧器械，忽略验收及其他来源', async () => {
  const types = ['treadmill', 'bike', 'spin', 'rower', 'stair', 'upright', 'ski', 'elliptical']
  data.fetchSessions.mockResolvedValue([...types.map(machine => ({ ...workout, machine })),
    { ...workout, machine: 'sled' }, { ...workout, a1Acceptance: true }])
  const records = await loadTrainingRecords('owner', new AbortController().signal, sportSession)
  expect(records.sessions.map(session => session.machine)).toEqual(types)
  expect(data.fetchStrengthSessions).not.toHaveBeenCalled()
  expect(data.fetchActivity).not.toHaveBeenCalled()
  expect(records.failed).toBe(false)
})

it('原有全部数据模式仍读取力量和赛事，失败时不丢失其他记录', async () => {
  data.fetchSessions.mockResolvedValue([workout])
  data.fetchStrengthSessions.mockResolvedValue([{ id: 'strength' }])
  data.fetchActivity.mockRejectedValue(new Error('offline'))
  const signal = new AbortController().signal
  const records = await loadTrainingRecords('owner', signal)
  expect(data.fetchStrengthSessions).toHaveBeenCalledWith('owner')
  expect(data.fetchActivity).toHaveBeenCalledWith('owner', true, signal)
  expect(records).toEqual({ sessions: [workout], strength: [{ id: 'strength' }], activity: [], failed: true })
})

it('每日热量、时间按日期汇总，不将里程或踏频换算为步数', () => {
  const sunday = { ...workout, id: 'other', date: new Date(2027, 0, 3, 23, 12).toISOString() }
  const nextWeek = { ...workout, date: new Date(2027, 0, 4).toISOString() }
  const days = activityWeek([workout, sunday, nextWeek], monday)
  expect(days[0].metrics.map(item => item.value)).toEqual([350, undefined, 900])
  expect(days[0].metrics.map(item => item.progress)).toEqual([0.5, 0, 0.5])
  expect(days[1].metrics.map(item => item.value)).toEqual([0, undefined, 0])
  expect(days[6].metrics.map(item => item.hours[23])).toEqual([350, 0, 900])
  expect(days.flatMap(day => day.items)).toEqual([workout, sunday])
})

it('每日达标时只限制环形进度，时长及消耗显示实际总量', () => {
  const [day] = activityWeek([workout, { ...workout, calories: 400, durationSec: 1200 }], monday)
  expect(day.metrics.map(item => item.value)).toEqual([750, undefined, 2100])
  expect(day.metrics.map(item => item.progress)).toEqual([1, 0, 1])
})

it('非法热量不展示成实测的零，时间照常统计', () => {
  const [day] = activityWeek([{ ...workout, calories: NaN }], monday)
  expect(day.metrics.map(item => item.value)).toEqual([undefined, undefined, 900])
})

it('区分热量未报、历史不明零值和真实零，步数为零仍能查看', () => {
  const session = { ...workout, machine: 'treadmill' as const, calories: 0, steps: 0 }
  for (const reported of [false, undefined, true]) {
    const [day] = activityWeek([{ ...session, caloriesReported: reported }], monday)
    expect(day.metrics.map(entry => entry.value)).toEqual([reported ? 0 : undefined, 0, 900])
    expect(day.metrics[0].missing).toBe(!reported)
  }
})

it('按自定义目标计算三环，缺测不抹去其他记录，每小时只汇总实测值', () => {
  const counted = { ...workout, machine: 'stair' as const, steps: 1500 }
  const unknown = { ...workout, calories: 0, caloriesReported: false, date: new Date(2026, 11, 28, 19).toISOString() }
  const goals = { calories: 500, steps: 2000, minutes: 60 }
  for (const records of [[counted, unknown], [unknown, counted]]) {
    const [day] = activityWeek([...records, { ...counted, a1Acceptance: true }], monday, goals)
    expect(day.metrics.map(entry => entry.value)).toEqual([350, 1500, 1800])
    expect(day.metrics.map(entry => entry.progress)).toEqual([0.7, 0.75, 0.5])
    expect(day.metrics.map(entry => entry.missing)).toEqual([true, true, false])
    expect(day.metrics.map(entry => entry.hours[8])).toEqual([350, 1500, 900])
    expect(day.metrics.map(entry => entry.hours[19])).toEqual([0, 0, 900])
  }
})

it('有效步数按训练累加，超目标不截断总数，无效步数不计入', () => {
  const stair = { ...workout, machine: 'stair' as const }
  const [day] = activityWeek([8100, 100, -1, 20.5, NaN].map(steps => ({ ...stair, steps })), monday)
  expect(day.metrics[1]).toMatchObject({ value: 8200, progress: 1, missing: true })
  expect(day.metrics[1].hours[8]).toBe(8200)
})
