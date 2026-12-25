import type { IntervalConfig, MachineType, TrainMode } from '../types'
import type { DeviceMetrics } from '../ble/ftms'

export const INTERVAL_PRESETS: IntervalConfig[] = [
  { work: 30, rest: 30, rounds: 8 },
  { work: 45, rest: 15, rounds: 8 },
  { work: 60, rest: 60, rounds: 6 },
]

export const nativeCardioMinimum = { seconds: 20, meters: 10, countOnlyWithoutDistance: true }
const webCardioMinimum = { seconds: 10, meters: 50, countOnlyWithoutDistance: false }

export function canSaveCardioWorkout(machine: MachineType, elapsed: number, distance: number, metrics: DeviceMetrics,
  minimum = webCardioMinimum) {
  if (!Number.isFinite(elapsed) || elapsed < minimum.seconds || !Number.isFinite(distance)) return false
  if (distance >= minimum.meters) return true
  if (minimum.countOnlyWithoutDistance && metrics.distance !== undefined) return false
  return ((machine === 'rower' || machine === 'ski') && (metrics.strokeCount ?? 0) >= 10)
    || (machine === 'stair'
      && ((metrics.strokeCount ?? metrics.strideCount ?? 0) >= 10 || (metrics.elevationGain ?? 0) >= 3 || (metrics.floors ?? 0) >= 1))
}

export function intervalProgress(elapsed: number, config: IntervalConfig) {
  const cycle = config.work + config.rest
  const total = config.rounds * cycle
  const completed = elapsed >= total
  const position = elapsed % cycle
  const phase = completed || position >= config.work ? 'rest' : 'work'
  return {
    phase,
    remain: completed ? 0 : phase === 'work' ? config.work - position : cycle - position,
    round: Math.min(config.rounds, Math.floor(elapsed / cycle) + 1),
    total,
  } as const
}

export function trainingGoal(mode: TrainMode, elapsed: number, distance: number, timeTarget: number, distanceTarget: number, intervalTotal: number) {
  const target = mode === 'distance' ? distanceTarget : mode === 'time' ? timeTarget : mode === 'interval' ? intervalTotal : 0
  const value = mode === 'distance' ? distance : elapsed
  return {
    target,
    progress: target > 0 ? Math.min(100, (value / target) * 100) : 0,
    reached: target > 0 && value >= target,
  }
}
