import { describe, expect, it } from 'vitest'
import type { MachineSession } from '../types'
import { comparableWorkouts } from './comparableWorkouts'

const result: MachineSession = {
  id: 'current', date: '2026-12-10T08:00:00Z', machine: 'spin', mode: 'distance',
  target: 1000, completed: true, durationSec: 120, distanceM: 1000,
  avgSpeed: 30, cadence: 90, power: 125, calories: 25, avgHr: 120,
}

function earlier(id: string, patch: Partial<MachineSession> = {}): MachineSession {
  return { ...result, id, date: '2026-12-09T08:00:00Z', ...patch }
}

describe('comparableWorkouts', () => {
  it('uses only earlier completed records from the same machine, mode and target', () => {
    const history = [
      earlier('older', { date: '2026-12-08T08:00:00Z' }), earlier('latest'),
      earlier('incomplete', { completed: false }), earlier('other-machine', { machine: 'bike' }),
      earlier('other-mode', { mode: 'time' }), earlier('other-target', { target: 2000 }),
      earlier('future', { date: '2026-12-11T08:00:00Z' }), result,
    ]
    expect(comparableWorkouts(history, result).map(record => record.id)).toEqual(['latest', 'older'])
  })

  it('skips interval targets shared by more than one preset', () => {
    const session = earlier('previous', { mode: 'interval', target: 8 })
    expect(comparableWorkouts([session], { ...result, mode: 'interval', target: 8 })).toEqual([])
  })

  it('does not compare workouts ended before the target was reached', () => {
    expect(comparableWorkouts([earlier('previous')], { ...result, completed: false })).toEqual([])
  })
})
