import { describe, expect, it } from 'vitest'
import { planAgenda } from '../native-app/planAgenda'

const push = { id: 'a', name: 'Push', ex: [] }
const pull = { id: 'b', name: 'Pull', ex: [] }
const routines = [push, pull]
const monday = '2026-12-21'
const record = { id: 'w', entries: [], d: monday, name: 'Workout', start: 1000, end: 12000 }

describe('native plan overview', () => {
  it('matches combined workouts once per scheduled slot and counts one real session', () => {
    const result = planAgenda({ routines, week: { 1: ['a', 'a', 'b'], 3: 'a' } },
      [{ ...record, routineIds: ['a', 'b'] }], monday)
    expect(result.slots.map(item => item.workout?.id)).toEqual(['w', 'w', undefined])
    expect(result.week).toHaveLength(1)
    expect(result.done).toBe(2)
    expect(result.other).toEqual([])
  })
  it('respects specific dates, rest overrides and the legacy routineId field', () => {
    const state = { routines, week: { 1: 'a', 2: 'a', 3: 'missing' }, dayPlan: { [monday]: 'b', '2026-12-22': 'rest' } }
    const result = planAgenda(state, [{ ...record, routineId: 'b' }], monday)
    expect(result.slots.map(item => item.routine)).toEqual([pull])
    expect(result.other).toEqual([push])
    expect(result.done).toBe(1)
  })
  it('excludes other weeks with a Sunday week start and does not invent planned days', () => {
    const result = planAgenda({ weekStart: 0, routines }, [record, { ...record, d: '2026-12-27' }], monday)
    expect([result.first, result.last]).toEqual(['2026-12-20', '2026-12-26'])
    expect(result.slots).toHaveLength(0)
    expect(result.other).toEqual(routines)
    expect(result.week).toEqual([record])
    expect(planAgenda({}, [], monday).other).toEqual([])
  })
  it('places the next queued routine only on its assigned date', () => {
    const result = planAgenda({ routines, queue: { ids: ['a', 'b'], since: 0, startsOn: monday },
      dayPlan: { '2026-12-23': 'a' } }, [], monday)
    expect(result.slots.map(slot => [slot.date, slot.routine.id])).toEqual([[monday, 'b'], ['2026-12-23', 'a']])
  })
})
