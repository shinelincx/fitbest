import { buildSessionEntries } from '../src/openfit/upstream/frontend/src/lib/session-start.js'
import { buildCompletedWorkout, sessionEnd } from '../src/openfit/upstream/frontend/src/lib/finish-workout.js'
import { modeOf, sessionVolume, setUnitsTotal, setsDoneActive, supersetUnits, unitOf, workoutDuration } from '../src/openfit/upstream/frontend/src/lib/history.js'
import { toggleSide, hasCompletedWork } from '../src/openfit/upstream/frontend/src/lib/workout-model.js'
import { restSecFor, sideRestFor, supersetFlowStep, warmupRestSecFor } from '../src/openfit/upstream/frontend/src/lib/supersetFlow.js'
import { inUnitOf, mergeStates, stampChange } from '../src/openfit/upstream/frontend/src/lib/sync-merge.js'
import { deleteRoutine } from '../src/openfit/upstream/frontend/src/lib/routines.js'
import { refillAfter } from '../src/openfit/upstream/frontend/src/lib/rotation.js'
import { mergePlan, parsePlan } from '../src/openfit/upstream/frontend/src/lib/plan-bundle.js'
import { todayISO } from '../src/openfit/upstream/frontend/src/lib/format.js'
import { EXIDX, figureOf, gifSrc, imgSrc, isBuiltinEx } from '../src/openfit/upstream/frontend/src/lib/exercises.js'

export type Target = {
  id: string; sets: number; mode?: string; reps?: number; sec?: number; weight?: number; min?: number; speed?: number
  sg?: string; side?: boolean; warmupSets?: number; restSec?: number; restOff?: boolean; prog?: string; inc?: number
}
export type Routine = { id: string; name: string; ex: Target[]; excludeFromProgression?: boolean }
export type Exercise = { id: string; n: string; bp?: string; eq?: string; tg?: string; desc?: string; custom?: boolean; platformName?: string; platformDescription?: string }
export type Field = 'w' | 'r' | 'sec' | 'min' | 'speed'
export type Side = 'L' | 'R'
export type Values = Partial<Record<Field, number>> & { done?: boolean }
export type Row = Values & { sides?: Record<Side, Values>; at?: number; warmup?: boolean; ts?: number }
export type Entry = { id: string; target?: Target; sets: Row[]; note?: string; sg?: string }
export type Workout = { id: string; name: string; d: string; start: number; end?: number; entries: Entry[]; note?: string }
export type Session = Workout & { routineIds: string[]; restUntil?: number; unit?: 'kg' | 'lb' }
export type Schedule = {
  routines?: Routine[]; week?: Record<string, string[] | string>; unit?: 'kg' | 'lb'; workouts?: Workout[]
  customEx?: Exercise[]; favEx?: string[]; restSec?: number; warmupRestSec?: number; keepAwake?: boolean
  dayPlan?: Record<string, string>
  [key: string]: unknown
}
export type PlanDocument = { rev: number; state?: Schedule; dirty?: boolean; savedAt?: number; id?: string }
export type PlanView = 'plan' | 'library' | 'history' | 'official'
export const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

export function exerciseMedia(id: string, state: Schedule, origin?: string) {
  const item = (EXIDX as Record<string, Exercise & { img?: string; gif?: string }>)[id]
  if (!origin || !isBuiltinEx(item) || !item.img || !item.gif) return
  const figure = figureOf(state)
  return {
    still: origin + '/fitbest/' + imgSrc(item, figure),
    clip: origin + '/fitbest/' + gifSrc(item, figure),
  }
}

export function assignedDays(state: Schedule | undefined, id: string) {
  return weekdays.flatMap((_, index) => ([] as string[]).concat(state?.week?.[index] ?? []).includes(id) ? [index] : [])
}

export function replaceRoutine(before: Schedule, updated: Routine, days: number[]) {
  const week = { ...before.week }
  weekdays.forEach((_, day) => {
    const ids = ([] as string[]).concat(week[day] ?? [])
    if (days.includes(day)) week[day] = ids.includes(updated.id) ? ids : [...ids, updated.id]
    else if (ids.includes(updated.id)) {
      const rest = ids.filter(id => id !== updated.id)
      if (rest.length) week[day] = rest
      else delete week[day]
    }
  })
  const current = before.routines ?? []
  const routines = current.some(item => item.id === updated.id)
    ? current.map(item => item.id === updated.id ? updated : item)
    : [...current, updated]
  return { ...before, routines, week }
}

export function removeRoutine(before: Schedule, id: string) {
  const next = { ...before, routines: before.routines ?? [], week: { ...before.week }, dayPlan: { ...before.dayPlan } }
  deleteRoutine(next, id)
  return next
}

export function mergeGuestPlan(before: Schedule, guest: Schedule): Schedule {
  const next = mergeStates(before, portablePlan(guest), { prefer: 'a' })
  next.week = { ...guest.week, ...next.week }
  next.dayPlan = { ...guest.dayPlan, ...next.dayPlan }
  next.favEx = [...new Set([...(next.favEx ?? []), ...(guest.favEx ?? [])])]
  return next
}

// The same merge and tombstone rules as the OpenFit store. Active sessions stay on this device.
export function stampPlan(before: Schedule, after: Schedule): Schedule {
  const next = { ...after }
  next._ts = stampChange(before, next)
  return next
}

export function reconcilePlan(local: PlanDocument, remote: PlanDocument): PlanDocument {
  if (!local.dirty) return { rev: remote.rev, state: remote.state ?? {} }
  if (local.rev === remote.rev) return local
  return { ...local, rev: remote.rev, state: mergeStates(local.state, remote.state) }
}

export function portablePlan(state: Schedule) {
  // TrainingPlanController validates all three arrays even for the account's first PUT.
  const { active: _active, routines = [], workouts = [], customEx = [], ...rest } = state
  return { ...rest, routines, workouts, customEx }
}

type PlanTransport = {
  read: () => Promise<PlanDocument>
  write: (baseRev: number, state: Schedule) => Promise<PlanDocument>
  stale: () => boolean
}

export async function syncPlanDocument(local: PlanDocument, { read, write, stale }: PlanTransport) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const remote = await read()
    if (stale()) return
    if (!Number.isSafeInteger(remote?.rev) || remote.rev < 0 || (remote.rev > 0 && !remote.state)) {
      throw new Error('云端计划数据不完整，本机数据已保留。')
    }
    const next = reconcilePlan(local, remote)
    if (!next.dirty) return next
    const portable = portablePlan(next.state ?? {})
    try {
      const ack = await write(next.rev, portable)
      if (stale()) return
      if (ack?.rev !== next.rev + 1) throw new Error('云端修订号不匹配，已保留本机修改。')
      return { rev: ack.rev, state: ack.state ?? portable }
    } catch (reason) {
      if (stale()) return
      if (attempt || (reason as { code?: number } | null)?.code !== 409) throw reason
    }
  }
}

export function readPlanBundle(raw: string, unit: Schedule['unit']) {
  const bundle = parsePlan(raw, unit ?? 'kg')
  const validId = (id: unknown) => typeof id === 'string' && !!id && !Object.hasOwn(Object.prototype, id)
  if (!bundle.routineCount || !bundle.exerciseCount ||
      bundle.customEx.some((e: Exercise) => !validId(e.id) || typeof e.n !== 'string' || !e.n.trim()) ||
      bundle.routines.some((r: Routine) => !validId(r.id) || typeof r.name !== 'string' || !r.ex.length ||
        r.ex.some(item => !validId(item.id) || !Number.isInteger(item.sets) || item.sets < 1 || item.sets > 100))) {
    throw new Error('没有可导入的完整计划，或动作组数无效。')
  }
  return bundle
}

export function importPlan(before: Schedule, bundle: ReturnType<typeof readPlanBundle>, schedule: boolean): Schedule {
  const next = { ...before, routines: [...(before.routines ?? [])], customEx: [...(before.customEx ?? [])], week: { ...before.week } }
  mergePlan(next, bundle, { schedule })
  return next
}

export function newSession(state: Schedule, routine: Routine, id: string): Session {
  return {
    id, name: routine.name, start: Date.now(), d: todayISO(), routineIds: [routine.id], unit: state.unit ?? 'kg',
    entries: (buildSessionEntries(state, routine) as Entry[]).map(entry => ({ ...entry, rid: routine.id })),
  }
}

export function isDraft(value: Session | null, routineId: string): value is Session {
  return !!value?.id && value.routineIds?.includes(routineId) && Array.isArray(value.entries) &&
    value.entries.length > 0 && value.entries.every(entry => !!entry.id && Array.isArray(entry.sets))
}

export function rowFields(entry: Entry, row: Row): Field[] {
  return row.min != null || modeOf(entry.target) === 'cardio' ? ['min', 'speed']
    : row.sec != null || modeOf(entry.target) === 'time' ? ['sec', 'w'] : ['w', 'r']
}

export function toggleSet(session: Session, index: number, setIndex: number, side: Side | null, state: Schedule, now = Date.now()): Session {
  const entry = session.entries[index]
  const row = entry.sets[setIndex]
  const values = side ? row.sides?.[side] : row
  if (!values?.done) {
    const fields = rowFields(entry, row)
    const count = values?.[fields.includes('min') ? 'min' : fields.includes('sec') ? 'sec' : 'r']
    if (!count || count < 0 || !Number.isFinite(count)) throw new Error('请先填写训练次数或时长。')
  }
  const result: Row = side ? toggleSide(row, side) : { ...row, done: !row.done }
  result.at = !values?.done ? now : hasCompletedWork(result) ? row.at : undefined
  const sets = entry.sets.slice()
  sets[setIndex] = result
  const entries = session.entries.slice()
  entries[index] = { ...entry, sets }
  const next = { ...session, entries, restUntil: undefined as number | undefined }
  if (values?.done || setsDoneActive(next) === setUnitsTotal(entries)) return next

  const unit = unitOf(supersetUnits(entries), index)
  const flow = supersetFlowStep(entries, unit, index)
  const seconds = restSecFor(entries, unit, state.restSec ?? 90)
  const rest = side && !result.done
    ? sideRestFor(entry.target, { timed: !!row.sec, restAfter: seconds, switchSec: 5 })
    : flow && !flow.roundDone && !flow.unitDone ? 0
      : warmupRestSecFor(entries[index], setIndex, seconds, state.warmupRestSec)
  if (rest > 0) next.restUntil = now + rest * 1000
  return next
}

export function finishSession(session: Session, now = Date.now()): Workout {
  const result = buildCompletedWorkout(session, { end: sessionEnd(session, now) })
  if (!result.entries.length) throw new Error('请先完成至少一组训练。')
  return result
}

export function logWorkout(state: Schedule, workout: Workout, unit = state.unit): Schedule {
  const history = state.workouts ?? []
  if (history.some(item => item.id === workout.id)) return state
  const converted = inUnitOf({ unit: unit ?? 'kg', workouts: [workout] }, state)
  const next = { ...state, workouts: [...converted.workouts, ...history], dayPlan: { ...state.dayPlan } }
  refillAfter(next, converted.workouts[0])
  return next
}

export function workoutSummary(workout: Workout, state: Schedule) {
  const seconds = Math.floor(workoutDuration(workout) / 1000)
  const volume = sessionVolume(workout, state)
  const duration = seconds >= 60 ? Math.floor(seconds / 60) + ' 分钟' : seconds + ' 秒'
  return [workout.d, duration, setsDoneActive(workout) + ' 组', volume > 0 && Math.round(volume * 10) / 10 + ' ' + (state.unit ?? 'kg')].filter(Boolean).join(' · ')
}
