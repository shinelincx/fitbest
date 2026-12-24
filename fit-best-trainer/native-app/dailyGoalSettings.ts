import { localData } from '../src/platform/localData'
import { loadJSON } from '../src/utils/storage'
import { dailyGoalPreview, type DailyGoalValues } from './dailyGoalPreview'
import { authenticatedOwner } from './session'

const goalKey = (owner: string) => 'fitbest:daily-goals:' + owner
const increments = { calories: 50, steps: 500, minutes: 5 } as const

function validValue(key: keyof DailyGoalValues, value: number) {
  return Number.isSafeInteger(value) && value > 0 && value % increments[key] === 0
    && (key !== 'minutes' || value <= 24 * 60)
}

function validGoals(values: DailyGoalValues | null): values is DailyGoalValues {
  return !!values && validValue('calories', values.calories) && validValue('steps', values.steps)
    && validValue('minutes', values.minutes)
}

export function adjustDailyGoal(values: DailyGoalValues, key: keyof DailyGoalValues, direction: -1 | 1) {
  const value = values[key] + direction * increments[key]
  return validValue(key, value) ? { ...values, [key]: value } : null
}

export function readDailyGoals(owner: string | null): DailyGoalValues {
  if (!owner || owner !== authenticatedOwner()) return dailyGoalPreview
  const saved = loadJSON<DailyGoalValues | null>(goalKey(owner), null)
  return validGoals(saved) ? saved : dailyGoalPreview
}

export function saveDailyGoals(owner: string | null, values: DailyGoalValues) {
  // 旧页面的点击不能对新账号生效。使用同步存储，让调用方在写入失败时保留原值。
  if (!owner || owner !== authenticatedOwner() || !validGoals(values)) return false
  try {
    localData.setItem(goalKey(owner), JSON.stringify(values))
    return true
  } catch {
    return false
  }
}
