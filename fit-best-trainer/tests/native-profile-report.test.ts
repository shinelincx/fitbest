import { expect, it, vi } from 'vitest'
import type { MachineSession } from '../src/types'
import { reportMetrics, reportStart } from '../native-app/reportMetrics'

vi.mock('../src/i18n', () => ({ default: { t: (text: string) => text } }))

function workout(date: Date, overrides: Partial<MachineSession> = {}): MachineSession {
  return {
    id: date.toISOString(), date: date.toISOString(), machine: 'spin', mode: 'free', durationSec: 330, distanceM: 1150,
    avgSpeed: 12, cadence: 65, power: 60, calories: 23.4, avgHr: 101, completed: true, ...overrides,
  }
}

it('周报按当地周一开始，跨年仍保留同周记录，不混入验收数据或其他器械', () => {
  const report = reportMetrics([
    workout(new Date(2026, 11, 27, 23, 59)),
    workout(new Date(2026, 11, 28)),
    workout(new Date(2026, 11, 28, 9), { mode: 'interval' }),
    workout(new Date(2026, 11, 30), { a1Acceptance: true }),
    workout(new Date(2026, 11, 31), { machine: 'bike' }),
    workout(new Date(2027, 0, 2), { mode: 'time' }),
    workout(new Date(2027, 0, 3, 23, 59), { mode: 'distance' }),
    workout(new Date(2027, 0, 4)),
  ], 'spin', 'week', new Date(2027, 0, 3))
  expect(report.start).toEqual(new Date(2026, 11, 28))
  expect(report.bins.map(day => day.count)).toEqual([2, 0, 0, 0, 0, 1, 1])
  expect(report.totals).toEqual({ count: 4, days: 3, durationSec: 1320, distanceM: 4600, calories: 93.6 })
  expect(report.modes).toEqual({ free: 1, interval: 1, goal: 2 })
})

it('每月天数独立计算，月末选择上月不跳过闰日', () => {
  const start = reportStart('month', new Date(2024, 2, 31), -1)
  const rows = [workout(new Date(2024, 1, 29, 23)), workout(new Date(2024, 2, 1))]
  const report = reportMetrics(rows, 'spin', 'month', start)
  expect(report.bins).toHaveLength(29)
  expect(report.bins[28].distanceM).toBe(1150)
  expect(report.totals.count).toBe(1)
  expect(reportStart('month', new Date(2026, 0, 21), -1)).toEqual(new Date(2025, 11, 1))
})

it('日报环保留器械步数，热量未报与真实零分开处理', () => {
  const date = new Date(2026, 11, 21)
  const missing = workout(date, { machine: 'treadmill', calories: 0, caloriesReported: false, steps: 0 })
  const known = workout(new Date(2026, 11, 21, 10), { machine: 'treadmill', calories: 0, caloriesReported: true, steps: 300 })
  const incomplete = reportMetrics([missing], 'treadmill', 'week', date)
  expect(incomplete.hasCalories).toBe(false)
  expect(incomplete.bins[0]).toMatchObject({ steps: 0, hasCalories: false })
  const merged = reportMetrics([missing, known], 'treadmill', 'week', date)
  expect(merged.hasCalories).toBe(true)
  expect(merged.bins[0]).toMatchObject({ steps: 300, hasCalories: true, calories: 0 })
  expect(merged.bins[1].steps).toBeUndefined()
})

it('年度按月累计不同运动日，保留单次原始记录并忽略无效数值', () => {
  const rows = [workout(new Date(2026, 0, 1)), workout(new Date(2026, 0, 31)),
    workout(new Date(2026, 11, 31), { calories: Number.NaN, distanceM: -1 }), workout(new Date(2027, 0, 1))]
  const report = reportMetrics(rows, 'spin', 'year', new Date(2026, 11, 31))
  expect(report.bins).toHaveLength(12)
  expect(report.bins[0].days).toBe(2)
  expect(report.bins[11]).toMatchObject({ count: 1, days: 1, calories: 0, distanceM: 0 })
  expect(report.sessions).toEqual(rows.slice(0, 3))
  expect(reportMetrics(rows, 'ski', 'year', new Date(2026, 0, 1)).totals.count).toBe(0)
})
