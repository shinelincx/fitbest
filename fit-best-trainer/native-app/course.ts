import { courseUnit, courseValue } from './measurement'
export type CourseKind = 'program' | 'interval'
type Stage = { by: 'time' | 'distance'; target: number; phase: string; intensity?: { metric: string; min: number; max: number } }
export type Course = { kind: CourseKind; id: string; title: string; repeats: number; stages: Stage[] }
export const phases: Record<string, string> = { warmup: '热身', work: '训练', recovery: '恢复', cooldown: '放松' }

export function courseTotals(course: Course) {
  let seconds = 0, meters = 0
  for (const stage of course.stages) {
    if (stage.by === 'time') seconds += stage.target * course.repeats
    else meters += stage.target * course.repeats
  }
  return { seconds, meters }
}
export const units: Record<string, string> = { speed_kmh: 'km/h', pace_s_km: 's/km', incline_pct: '%', power_w: 'W',
  cadence_rpm: 'rpm', stroke_rate: 'spm', pace_s_500m: 's/500m', level: 'Lv' }

export function parseCourse(item: { id?: string; title?: string; kind?: string; template?: {
  mode_type?: string; sport?: string; repeats?: number; stages?: (Stage & {seconds?: number})[] } }): Course[] {
  const p = item?.template
  if (item?.kind !== 'MODE_TEMPLATE' || !p || p.sport === 'strength' || typeof item.id !== 'string'
    || !item.id || typeof item.title !== 'string' || !item.title.trim()) return []
  const kind = p.mode_type === 'continuous' ? 'program' : p.mode_type === 'interval' ? 'interval' : undefined
  const repeats = p.repeats ?? 1
  if (!kind || !Array.isArray(p.stages) || p.stages.length < (kind === 'interval' ? 2 : 1) || p.stages.length > 100
    || !Number.isInteger(repeats) || repeats < 1 || repeats > (kind === 'interval' ? 100 : 1)) return []
  const stages: Stage[] = []
  let seconds = 0, meters = 0
  for (const raw of p.stages) {
    if (!raw) return []
    const stage: Stage = !raw.by && raw.seconds ? { by: 'time', target: raw.seconds, phase: 'work', intensity: raw.intensity } : raw
    if (!['time', 'distance'].includes(stage.by) || !Number.isInteger(stage.target) || stage.target <= 0
      || !Object.hasOwn(phases, stage.phase)) return []
    if (stage.by === 'time') seconds += stage.target
    else meters += stage.target
    stages.push(stage)
  }
  if (seconds * repeats > 86400 || meters * repeats > 1000000) return []
  return [{ id: item.id, title: item.title.trim(), kind, repeats, stages }]
}

export function stageLabel(stage: Stage, t: (s: string) => string, remaining = stage.target, imperial = false) {
  const range = stage.intensity
  const hint = range && Object.hasOwn(units, range.metric) && Number.isFinite(range.min) && Number.isFinite(range.max)
    ? ' · ' + courseValue(range.metric, range.min, imperial) + '–' + courseValue(range.metric, range.max, imperial) + ' ' + courseUnit(range.metric, units[range.metric], imperial) : ''
  const amount = stage.by === 'time' ? Math.ceil(remaining) + ' s'
    : imperial ? Math.ceil(remaining / 0.3048) + ' ft' : Math.ceil(remaining) + ' m'
  return t(phases[stage.phase]) + ' · ' + amount + hint
}

export const initialStage = { index: 0, seconds: 0, meters: 0 }

// Window the timeline, even for 100 stages repeated 100 times.
export function courseWindow(course: Course, index: number, remaining: number) {
  const { stages, repeats } = course
  const total = stages.length * repeats
  const length = Math.min(total, 32)
  const start = Math.max(0, Math.min(index - 10, total - length))
  const stage = stages[index % stages.length]
  const fraction = Math.min(1, Math.max(0, 1 - remaining / stage.target))
  return {
    total, start, fraction,
    next: index + 1 < total ? stages[(index + 1) % stages.length] : undefined,
    bars: Array.from({ length }, (_, i) => stages[(start + i) % stages.length]),
  }
}
export function courseProgress(course: Course, cursor: typeof initialStage, elapsed: number, distance: number) {
  let { index, seconds, meters } = cursor
  const count = course.stages.length * course.repeats
  while (index < count) {
    const stage = course.stages[index % course.stages.length]
    const done = Math.max(0, stage.by === 'time' ? elapsed - seconds : distance - meters)
    if (done < stage.target) return { cursor: { index, seconds, meters }, stage, remaining: stage.target - done,
      progress: (index + done / stage.target) * 100 / count, reached: false, target: 0 }
    // Carry overshoot between like stages. Anchor a unit change at the current sample.
    seconds = stage.by === 'time' ? seconds + stage.target : elapsed
    meters = stage.by === 'distance' ? meters + stage.target : distance
    index++
  }
  return { cursor: { index, seconds, meters }, stage: undefined, remaining: 0, progress: 100, reached: true, target: 0 }
}
