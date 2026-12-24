import { isoOf, startOfWeek, todayISO, weekStartOf } from '../src/openfit/upstream/frontend/src/lib/format.js'
import { effectiveRoutineIds } from '../src/openfit/upstream/frontend/src/lib/history.js'
import type { Routine, Schedule, Workout } from './planModel'

export type SavedWorkout = Workout & { routineIds?: string[]; routineId?: string }
type Slot = { date: string; routine: Routine; workout?: SavedWorkout }

// Use the same local dates, rest overrides and rotating queues as the OpenFit planner.
export function planAgenda(state: Schedule, workouts: SavedWorkout[], today = todayISO()) {
  const cursor = startOfWeek(today, weekStartOf(state))
  const first = isoOf(cursor)
  const routines = state.routines ?? []
  const source = { ...state, routines, workouts, dayPlan: state.dayPlan ?? {}, week: state.week ?? {} }
  const byId = new Map(routines.map(routine => [routine.id, routine]))
  const slots: Slot[] = []
  for (let offset = 0; offset < 7; offset++) {
    if (offset) cursor.setDate(cursor.getDate() + 1)
    const date = isoOf(cursor)
    const ids: string[] = effectiveRoutineIds(source, date, today)
    for (const id of new Set(ids)) {
      const routine = byId.get(id)
      if (routine) slots.push({ date, routine })
    }
  }
  const last = isoOf(cursor)
  const week = workouts.filter(item => item.d >= first && item.d <= last)
  // A combined workout can cover several scheduled routines but counts once in the metrics.
  for (const slot of slots) {
    slot.workout = week.find(item => item.d === slot.date && (
      Array.isArray(item.routineIds) ? item.routineIds.includes(slot.routine.id) : item.routineId === slot.routine.id
    ))
  }
  const planned = new Set(slots.map(slot => slot.routine.id))
  return {
    first, last, week, slots,
    done: slots.filter(slot => slot.workout).length,
    other: routines.filter(item => !planned.has(item.id)),
  }
}
