import { beforeEach, expect, it, vi } from 'vitest'
import { dailyGoalPreview, activityWeek } from '../native-app/dailyGoalPreview'
import { adjustDailyGoal, readDailyGoals, saveDailyGoals } from '../native-app/dailyGoalSettings'

const { storage, authenticatedOwner } = vi.hoisted(() => ({
  storage: { getItemSync: vi.fn(), setItemSync: vi.fn() },
  authenticatedOwner: vi.fn(),
}))
vi.mock('expo-sqlite/kv-store', () => ({ default: storage }))
vi.mock('../src/platform/localData', () => import('../src/platform/localData.native'))
vi.mock('../native-app/session', () => ({ authenticatedOwner }))

const custom = { calories: 750, steps: 7500, minutes: 35 }

beforeEach(() => {
  vi.resetAllMocks()
  authenticatedOwner.mockReturnValue('a')
  const values = new Map<string, string>()
  storage.getItemSync.mockImplementation(key => values.get(key) ?? null)
  storage.setItemSync.mockImplementation((key, value) => values.set(key, value))
})

it('每日目标按三种步长调整，不能减至零或超过一天', () => {
  const defaults = readDailyGoals('a')
  expect(defaults).toEqual({ calories: 700, steps: 8000, minutes: 30 })
  const calories = adjustDailyGoal(defaults, 'calories', 1)!
  const steps = adjustDailyGoal(calories, 'steps', -1)!
  expect(adjustDailyGoal(steps, 'minutes', 1)).toEqual(custom)
  const minimum = { calories: 50, steps: 500, minutes: 5 }
  for (const key of ['calories', 'steps', 'minutes'] as const) {
    expect(adjustDailyGoal(minimum, key, -1)).toBeNull()
  }
  expect(adjustDailyGoal({ ...defaults, minutes: 1440 }, 'minutes', 1)).toBeNull()
  expect(storage.setItemSync).not.toHaveBeenCalled()
})

it('重启后读回本机目标，健康页的三环采用新目标且不更改默认值', async () => {
  expect(saveDailyGoals('a', custom)).toBe(true)
  expect(storage.setItemSync).toHaveBeenCalledExactlyOnceWith('fitbest:daily-goals:a', JSON.stringify(custom))
  vi.resetModules()
  const restarted = await import('../native-app/dailyGoalSettings')
  const goals = restarted.readDailyGoals('a')
  expect(goals).toEqual(custom)
  const monday = new Date(2026, 11, 21)
  expect(activityWeek([], monday, goals)[0].metrics.map(m => m.target)).toEqual([750, 7500, 2100])
  expect(activityWeek([], monday)[0].metrics.map(m => m.target)).toEqual([700, 8000, 1800])
})

it('切换账号和退出登录后，旧页面不能继续读写目标', () => {
  expect(saveDailyGoals('a', custom)).toBe(true)
  authenticatedOwner.mockReturnValue('b')
  expect(readDailyGoals('b')).toEqual(dailyGoalPreview)
  expect(readDailyGoals('a')).toEqual(dailyGoalPreview)
  expect(saveDailyGoals('a', dailyGoalPreview)).toBe(false)
  const other = { ...custom, steps: 9000 }
  expect(saveDailyGoals('b', other)).toBe(true)
  expect(readDailyGoals('b')).toEqual(other)
  authenticatedOwner.mockReturnValue(null)
  expect(readDailyGoals(null)).toEqual(dailyGoalPreview)
  expect(saveDailyGoals(null, custom)).toBe(false)
  expect(saveDailyGoals('b', custom)).toBe(false)
  authenticatedOwner.mockReturnValue('a')
  expect(readDailyGoals('a')).toEqual(custom)
  expect(storage.setItemSync).toHaveBeenCalledTimes(2)
})

it('异常缓存回退到默认值，失败的调整不会替换上次保存的目标', () => {
  for (const raw of ['{', '{}', ...[
    { ...custom, steps: -500 }, { ...custom, minutes: 1445 }, { ...custom, calories: '750' },
    { ...custom, steps: 1.5 }, { ...custom, calories: 0 }, { ...custom, minutes: 4 },
  ].map(item => JSON.stringify(item))]) {
    storage.getItemSync.mockReturnValueOnce(raw)
    expect(readDailyGoals('a')).toEqual(dailyGoalPreview)
  }
  storage.getItemSync.mockImplementationOnce(() => { throw new Error('busy') })
  expect(readDailyGoals('a')).toEqual(dailyGoalPreview)
  expect(saveDailyGoals('a', custom)).toBe(true)
  expect(saveDailyGoals('a', { ...custom, calories: NaN })).toBe(false)
  storage.setItemSync.mockImplementationOnce(() => { throw new Error('full') })
  expect(saveDailyGoals('a', dailyGoalPreview)).toBe(false)
  expect(readDailyGoals('a')).toEqual(custom)
})
