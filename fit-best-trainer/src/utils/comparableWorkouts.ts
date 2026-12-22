import type { MachineSession } from '../types'
import { INTERVAL_PRESETS } from './trainingGoals'

export function comparableWorkouts(
  history: MachineSession[],
  workout: Pick<MachineSession, 'machine' | 'mode' | 'target'> &
    Partial<Pick<MachineSession, 'id' | 'date' | 'completed'>>,
) {
  if (workout.completed === false || workout.mode === 'free' || !(workout.target && workout.target > 0)) return []
  // Legacy records identify an interval preset by its round count.
  if (workout.mode === 'interval' && INTERVAL_PRESETS.filter(({ rounds }) => rounds === workout.target).length !== 1) return []
  return history
    .filter(session => session.completed === true && session.id !== workout.id &&
      session.machine === workout.machine && session.mode === workout.mode &&
      session.target === workout.target && session.durationSec > 0 &&
      (!workout.date || Date.parse(session.date) < Date.parse(workout.date)))
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
}
