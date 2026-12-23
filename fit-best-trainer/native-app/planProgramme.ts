import {
  IMPORT_MAX_SEQUENCE, MAX_WEEKS, PCT_MIN, PCT_MAX, cleanPct, cleanWeek, deleteProgramme, endProgramme, newProgramme, pauseProgramme,
  programmeById, programmeRoutineIds, repeatProgramme, resizeWeeks, resumeProgramme, saveProgramme, startProgramme, stepWeek,
} from '../src/openfit/upstream/frontend/src/lib/programmes.js'
import { REST } from '../src/openfit/upstream/frontend/src/lib/rotation.js'
import type { Schedule } from './planModel'

type Target = { pct?: number; rpe?: number }
type Week = { deload?: boolean; rpe?: number; t?: Record<string, Target> }
export type Programme = {
  id: string; name: string; at?: number; weeks: Week[]; sequence?: string[]; days?: Record<string, string[]>
}
export type ProgrammeAction = 'start' | 'pause' | 'resume' | 'end' | 'repeat' | 'delete'
type LoopEdit = { kind: 'insert'; id: string } | { kind: 'remove' | 'up' | 'down' }

export function editLoop(plan: Programme, at: number, action: LoopEdit): Programme {
  if (!plan.sequence || !Number.isInteger(at) || at < 0 || at > plan.sequence.length) return plan
  const sequence = plan.sequence.slice()
  if (action.kind === 'insert') {
    if (sequence.length >= IMPORT_MAX_SEQUENCE) throw new Error('循环最多可添加 ' + IMPORT_MAX_SEQUENCE + ' 项。')
    sequence.splice(at, 0, action.id)
  } else if (at >= sequence.length) return plan
  else if (action.kind === 'remove') sequence.splice(at, 1)
  else {
    const to = at + (action.kind === 'up' ? -1 : 1)
    if (to < 0 || to >= sequence.length) return plan
    sequence.splice(to, 0, ...sequence.splice(at, 1))
  }
  return { ...plan, sequence }
}

export function createProgramme(state: Schedule): Programme {
  return newProgramme(state, '')
}

// Keep other versions' unrecognized per-week targets intact by disallowing lossy edits.
export function editableProgramme(state: Schedule, id: string) {
  const raw = (state.programmes as Record<string, Programme> | undefined)?.[id]
  if (raw?.sequence != null && (!Array.isArray(raw.sequence) ||
    raw.sequence.some(value => typeof value !== 'string' || !value) ||
    !raw.sequence.some(value => value !== REST) || Object.keys(raw.days ?? {}).length)) return false
  return !!raw && Array.isArray(raw.weeks) && raw.weeks.length <= MAX_WEEKS && raw.weeks.every(week =>
    !!week && Object.keys(week).every(key => ['deload', 'rpe', 't'].includes(key)) &&
    Object.values(week.t ?? {}).every(target => !!target && Object.keys(target).every(key => ['rpe', 'pct'].includes(key))))
}

export function changeWeeks(plan: Programme, count: number): Programme {
  return { ...plan, weeks: resizeWeeks(plan.weeks, count) }
}

export function editWeek(plan: Programme, at: number, patch: Partial<Week> | 'progress'): Programme {
  const weeks = plan.weeks.slice()
  weeks[at] = patch === 'progress' ? stepWeek(weeks[at - 1]) : cleanWeek({ ...weeks[at], ...patch })
  return { ...plan, weeks }
}

export function setLiftPct(plan: Programme, at: number, id: string, input: string) {
  const t = { ...plan.weeks[at].t }
  const pct = cleanPct(Number(input.replace(',', '.')))
  if (input.trim() && pct == null) throw new Error('训练重量比例须在 ' + PCT_MIN + '% 至 ' + PCT_MAX + '% 之间。')
  t[id] = { ...t[id], pct: pct ?? undefined }
  return editWeek(plan, at, { t })
}

export function writeProgramme(state: Schedule, plan: Programme, original?: Programme): Schedule {
  const stored = programmeById(state, plan.id)
  if (stored && !editableProgramme(state, plan.id)) throw new Error('此多周计划有新版设置，请在原设备上编辑。')
  if (JSON.stringify(stored ?? null) !== JSON.stringify(original ?? null)) throw new Error('多周计划已变更，请返回列表后重新打开。')
  if ((state.programme as { id?: string } | undefined)?.id === plan.id &&
      (JSON.stringify(stored?.sequence) !== JSON.stringify(plan.sequence) || JSON.stringify(stored?.days) !== JSON.stringify(plan.days))) {
    throw new Error('此计划已开始，请结束本轮后再修改排程。')
  }
  if (!plan.name.trim()) throw new Error('请填写计划名称。')
  if (!programmeRoutineIds(state, plan).length) throw new Error('请至少安排一项训练。')
  const next = { ...state }
  if (!saveProgramme(next, plan)) throw new Error('多周计划无效。')
  return next
}

export function runProgramme(state: Schedule, id: string, action: ProgrammeAction, today?: string): Schedule {
  const plan = programmeById(state, id)
  if (!plan) throw new Error('多周计划已移除。')
  const next = { ...state, dayPlan: { ...state.dayPlan } }
  const current = (state.programme as { id?: string } | undefined)?.id
  if (action === 'delete') deleteProgramme(next, id, today)
  else if (action === 'start') {
    if (!programmeRoutineIds(state, plan).length) throw new Error('请先为计划安排训练。')
    startProgramme(next, id, today)
  } else {
    if (id !== current) throw new Error('当前计划已切换，请返回后重试。')
    if (action === 'pause') pauseProgramme(next, today)
    if (action === 'resume') resumeProgramme(next, today)
    if (action === 'repeat') repeatProgramme(next, today)
    if (action === 'end') endProgramme(next, today)
  }
  return next
}
