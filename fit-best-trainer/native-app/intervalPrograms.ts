import { MACHINE_MAP } from '../src/mock/data'
import type { IntervalConfig, MachineType } from '../src/types'
import { INTERVAL_PRESETS, intervalProgress } from '../src/utils/trainingGoals'
import type { TrainingSettings } from './useMachineWorkout'

export type Program = { id: string; name: string; interval: IntervalConfig }
export type Draft = { id?: string; name: string; work: string; rest: string; rounds: string }

export function programKey(owner: string, machine: MachineType) {
  return `fitbest:intervals:${owner}:${machine}`
}

export function programDraft(program?: Program): Draft {
  const { work, rest, rounds } = program?.interval ?? INTERVAL_PRESETS[0]
  return { id: program?.id, name: program?.name ?? '', work: String(work), rest: String(rest), rounds: String(rounds) }
}

// 与器械训练共用含末轮休息的总时长，并遵循训练记录接口的 86400 秒上限。
function validInterval(interval: IntervalConfig) {
  return Number.isInteger(interval.work) && interval.work > 0
    && Number.isInteger(interval.rest) && interval.rest >= 0
    && Number.isInteger(interval.rounds) && interval.rounds > 0
    && intervalProgress(0, interval).total <= 86400
}

export function isProgram(value: unknown): value is Program {
  const program = value as Partial<Program> | null
  return typeof program?.id === 'string' && !!program.id && typeof program.name === 'string'
    && !!program.name.trim() && !!program.interval && validInterval(program.interval)
}

export function draftInterval(draft: Draft) {
  const integer = (input: string) => /^\d+$/.test(input) ? Number(input) : NaN
  const interval = { work: integer(draft.work), rest: integer(draft.rest), rounds: integer(draft.rounds) }
  return validInterval(interval) ? interval : undefined
}

export function intervalSettings(machine: MachineType, interval: IntervalConfig): TrainingSettings {
  const info = MACHINE_MAP[machine]
  return { mode: 'interval', distance: info.targetDistances[0] ?? 1000, seconds: info.targetTimes[0] ?? 600, interval }
}
