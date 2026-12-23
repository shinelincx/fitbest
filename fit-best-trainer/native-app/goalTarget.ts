import { MACHINE_MAP } from '../src/mock/data'
import type { MachineType } from '../src/types'
import { INTERVAL_PRESETS } from '../src/utils/trainingGoals'
import type { TrainingSettings } from './useMachineWorkout'

export type GoalKind = 'distance' | 'time' | 'calories'
export type GoalValues = Record<GoalKind, number>

export function calorieProgress(target: number, consumed?: number) {
  const value = consumed !== undefined && Number.isFinite(consumed) ? Math.max(0, consumed) : 0
  return { target, progress: Math.min(100, value / target * 100), reached: value >= target }
}

// The selector uses kilometres, minutes and kcal. The session uses metres and seconds.
export function goalOptions(machine: MachineType) {
  const { targetDistances } = MACHINE_MAP[machine]
  const cycling = machine === 'spin' || machine === 'bike' || machine === 'upright'
  const distances = machine === 'stair' ? [0.1, 0.2, 0.3, 0.5, 0.6, 1, 1.5, 2]
    : cycling ? [1, 3, 5, 10, 15, 20, 30, 40, 50] : [0.5, 1, 2, 3, 5, 8, 10, 15, 20]
  const defaults: GoalValues = { distance: cycling ? 15 : targetDistances[1] / 1000, time: 30, calories: 300 }
  return {
    defaults,
    distance: sortedGoals([...distances, ...targetDistances.map(value => value / 1000)]),
    time: [5, 10, 15, 20, 30, 40, 50, 60, 90, 120],
    calories: [50, 100, 150, 200, 250, 300, 350, 400, 450, 500, 600, 800, 1000],
  }
}

function sortedGoals(values: number[]) {
  return [...new Set(values)].sort((a, b) => a - b)
}

export function parseCustomGoal(kind: GoalKind, text: string) {
  const input = text.trim().replace(',', '.')
  if (kind === 'distance' ? !/^(?:\d+|\d*\.\d{1,3})$/.test(input) : !/^\d+$/.test(input)) return
  const value = Number(input)
  // SessionsController receives target as a Java Integer in metres or seconds.
  const target = kind === 'distance' ? Math.round(value * 1000) : kind === 'time' ? value * 60 : value
  if (target > 0 && target <= 2_147_483_647) return value
}

export function goalSettings(kind: GoalKind, values: GoalValues): TrainingSettings {
  return {
    mode: kind === 'calories' ? 'free' : kind,
    distance: Math.round(values.distance * 1000),
    seconds: values.time * 60,
    interval: INTERVAL_PRESETS[0],
    ...(kind === 'calories' ? { calories: values.calories } : {}),
  }
}
