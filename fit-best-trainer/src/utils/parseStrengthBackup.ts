import { EQUIPMENT_LABELS } from '../mock/strength'
import type { StrengthSession, StrengthSet } from '../types'

function isStrengthSet(value: unknown): value is StrengthSet {
  if (!value || typeof value !== 'object') return false
  const set = value as Partial<StrengthSet>
  return [set.weight, set.reps, set.at].every((n) => typeof n === 'number' && Number.isFinite(n))
}

export function parseStrengthBackup(value: unknown): StrengthSession[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value)) throw new Error('备份包含无效的力量训练记录')
  for (const entry of value) {
    const s = entry as Partial<StrengthSession> | null
    if (!s || s.kind !== 'strength' || typeof s.id !== 'string' || !s.id
      || typeof s.date !== 'string' || !Number.isFinite(Date.parse(s.date))
      || typeof s.exerciseId !== 'string' || typeof s.exerciseName !== 'string'
      || !s.equipment || !Object.hasOwn(EQUIPMENT_LABELS, s.equipment)
      || !Array.isArray(s.sets) || !s.sets.every(isStrengthSet)
      || (s.bestSet != null && !isStrengthSet(s.bestSet))
      || ![s.durationSec, s.volumeKg, s.totalReps, s.e1rm].every((n) => typeof n === 'number' && Number.isFinite(n))) {
      throw new Error('备份包含无效的力量训练记录')
    }
  }
  return value
}
