import type { TFunction } from 'i18next'
import type { MachineType } from '../src/types'
import { loadJSON, saveJSON } from '../src/utils/storage'
import { goalOptions, goalSettings } from './goalTarget'
import { kilometresPerMile } from './measurement'
import type { TrainingSettings } from './useMachineWorkout'

type Range = { min: number; max: number; step: number }
type Field = Range & { label: string; unit: string }
export type ProgramProfile = { kinds: string[]; time: Range; primary: Field; secondary: Field }
export type ProgramSegment = { kind: string; seconds: number; primary: number; secondary: number }
export type CustomProgram = { id: string; name: string; machine: MachineType; segments: ProgramSegment[] }

// These are guidance targets, never device limits or automatic control commands.
export const maxProgramSeconds = 86400
const time = { min: 15, max: maxProgramSeconds, step: 5 }
const resistance = { label: '阻力', unit: '%', min: 0, max: 100, step: 10 }
const incline = { label: '倾斜', unit: '级', min: 0, max: 20, step: 1 }
const treadmill = ['热身', '训练', '恢复', '冷却']
const cycling = {
  kinds: ['热身', '坐姿', '站姿', '冲刺', '恢复阶段', '冷却阶段'], time,
  primary: { label: '踏频', unit: 'rpm', min: 50, max: 120, step: 5 }, secondary: resistance,
}
const rowing = {
  kinds: ['热身', '划行', '冷却阶段', '休息阶段'], time,
  primary: { label: '桨频', unit: 'spm', min: 18, max: 46, step: 2 }, secondary: resistance,
}
export const programProfiles: Record<MachineType, ProgramProfile> = {
  spin: cycling, bike: cycling, upright: cycling, rower: rowing,
  ski: { ...rowing, kinds: treadmill },
  treadmill: {
    kinds: treadmill, time: { ...time, min: 60 },
    primary: { label: '速度', unit: 'km/h', min: 1, max: 25, step: 0.1 }, secondary: incline,
  },
  stair: {
    kinds: treadmill, time, primary: incline,
    secondary: { label: '踏频', unit: 'rpm', min: 30, max: 80, step: 10 },
  },
  elliptical: {
    kinds: ['热身', '步行', '慢跑', '冲刺', '恢复阶段', '冷却阶段'], time,
    primary: { ...cycling.primary, min: 40, max: 90 }, secondary: resistance,
  },
}

export function firstSegment(profile: ProgramProfile): ProgramSegment {
  return { kind: profile.kinds[0], seconds: profile.time.min, primary: profile.primary.min, secondary: profile.secondary.min }
}

export function customProgramKey(owner: string, machine: MachineType) {
  return `fitbest:custom-programs:${owner}:${machine}`
}

export function totalSeconds(segments: readonly ProgramSegment[]) {
  return segments.reduce((total, segment) => total + segment.seconds, 0)
}

function within(value: number, range: Range) {
  if (!Number.isFinite(value) || value < range.min || value > range.max) return false
  const steps = (value - range.min) / range.step
  return Math.abs(steps - Math.round(steps)) < 1e-8
}

export function isCustomProgram(input: unknown, machine: MachineType): input is CustomProgram {
  const item = input as Partial<CustomProgram> | null
  const profile = programProfiles[machine]
  return item?.machine === machine && typeof item.id === 'string' && !!item.id.trim()
    && typeof item.name === 'string' && !!item.name.trim()
    && Array.isArray(item.segments) && item.segments.length > 0
    && item.segments.every(s => profile.kinds.includes(s?.kind) && within(s.seconds, profile.time)
      && within(s.primary, profile.primary) && within(s.secondary, profile.secondary))
    && totalSeconds(item.segments) <= maxProgramSeconds
}

export function loadPrograms(key: string, machine: MachineType) {
  const value = loadJSON<unknown>(key, [])
  return Array.isArray(value) ? value.filter((p): p is CustomProgram => isCustomProgram(p, machine)) : []
}

export function savePrograms(key: string, machine: MachineType, programs: CustomProgram[]) {
  if (!programs.every(item => isCustomProgram(item, machine))) return false
  saveJSON(key, programs)
  // saveJSON handles storage errors internally. Keep the draft if the write failed.
  return JSON.stringify(loadJSON(key, null)) === JSON.stringify(programs)
}

export function programSettings(program: CustomProgram): TrainingSettings {
  return { ...goalSettings('time', goalOptions(program.machine).defaults), seconds: totalSeconds(program.segments), program }
}

export function programProgress({ segments }: CustomProgram, elapsed: number) {
  let index = 0
  let end = segments[0].seconds
  while (index < segments.length - 1 && elapsed >= end) end += segments[++index].seconds
  return { index, segment: segments[index], count: segments.length, remaining: Math.max(0, Math.ceil(end - elapsed)) }
}

export function targetValue(field: Field, value: number, imperial = false, mphDigits = 1) {
  if (field.unit === 'km/h') return imperial ? (value / kilometresPerMile).toFixed(mphDigits) + ' mph' : value.toFixed(1) + ' km/h'
  if (field.unit === '%') return value + '%'
  return field.unit === '级' ? String(value) : value + ' ' + field.unit
}

export function programTargetText(machine: MachineType, segment: ProgramSegment, imperial: boolean, t: TFunction) {
  return t(segment.kind) + ' · ' + programTargetValues(machine, segment, imperial, t)
}

export function programTargetValues(machine: MachineType, segment: ProgramSegment, imperial: boolean, t: TFunction) {
  const { primary, secondary } = programProfiles[machine]
  const value = (field: Field, n: number) =>
    (field.unit === '级' || field.unit === '%' ? t(field.label) + ' ' : '') + targetValue(field, n, imperial)
  return [value(primary, segment.primary), value(secondary, segment.secondary)].join(' · ')
}

export function reorder<T>(items: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= items.length || to < 0 || to >= items.length) return items
  const next = [...items]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}
