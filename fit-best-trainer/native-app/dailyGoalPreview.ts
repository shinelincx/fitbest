import type { MachineSession } from '../src/types'
import type { RecordItem } from './recordDetails'

// 首次使用时采用参考页默认值。每日目标与账号周目标相互独立。
export type DailyGoalValues = { calories: number; steps: number; minutes: number }
export const dailyGoalPreview = { calories: 700, steps: 8000, minutes: 30 } as const

type SportRecord = Extract<RecordItem, { app: 'cardio' }>
export type ActivityField = 'calories' | 'steps' | 'durationSec'

function metric(key: ActivityField, target: number, value?: number) {
  return { key, target, value, progress: 0, missing: false, hours: Array<number>(24).fill(0) }
}

// 旧记录和仅有云端副本的 0 可能来自保存时的缺省值，不能当成实测零。
export function activityValue(item: MachineSession, key: ActivityField) {
  const value = item[key]
  if (value === undefined || !Number.isFinite(value) || value < 0) return
  if (key === 'steps' && !Number.isSafeInteger(value)) return
  if (key === 'calories' && (item.caloriesReported === false || (value === 0 && !item.caloriesReported))) return
  return value
}

export function activityWeek(records: SportRecord[], monday: Date, goals: DailyGoalValues = dailyGoalPreview) {
  const days = Array.from({ length: 7 }, (_, offset) => {
    const date = new Date(monday)
    date.setDate(date.getDate() + offset)
    return { date, items: [] as SportRecord[], metrics: [
      metric('calories', goals.calories),
      metric('steps', goals.steps),
      metric('durationSec', goals.minutes * 60),
    ] }
  })
  const end = new Date(monday)
  end.setDate(end.getDate() + 7)
  for (const item of records) {
    const date = new Date(item.date)
    if (item.a1Acceptance || !(date >= monday && date < end)) continue
    const day = days[(date.getDay() + 6) % 7]
    day.items.push(item)
    for (const entry of day.metrics) {
      const value = activityValue(item, entry.key)
      if (value === undefined) {
        entry.missing = true
        continue
      }
      entry.hours[date.getHours()] += value
      entry.value = (entry.value ?? 0) + value
      entry.progress = Math.min(1, entry.value / entry.target)
    }
  }
  // 无训练的日期消耗和时长为零。有训练但没有读数的指标保持空值。
  for (const day of days) {
    if (!day.items.length) {
      day.metrics[0].value = 0
      day.metrics[2].value = 0
    }
  }
  return days
}
