import type { MachineType } from '../src/types'
import { nativeCardioMinimum } from '../src/utils/trainingGoals'

export type WorkoutPanel = 'controls' | 'settings' | 'controlSettings' | 'readings' | 'locked' | 'confirm' | undefined
type Action = 'controls' | 'settings' | 'readings' | 'lock' | 'unlock' | 'confirm' | 'close' | 'back'

// Keep all touch and Android back routes behind the same lock.
export function workoutPanel(panel: WorkoutPanel, action: Action): WorkoutPanel {
  if (panel === 'locked') return action === 'unlock' ? undefined : 'locked'
  if (action === 'back' || action === 'close') {
    if (panel === 'confirm' || panel === 'controlSettings') return 'controls'
    return !panel && action === 'back' ? 'controls' : undefined
  }
  if (panel === 'controls') {
    if (action === 'lock') return 'locked'
    if (action === 'settings') return 'controlSettings'
    if (action === 'confirm') return 'confirm'
  }
  if (!panel && (action === 'controls' || action === 'settings' || action === 'readings')) return action
  return panel
}

export function shortWorkoutMessage(machine: MachineType, distance: number) {
  if (machine === 'rower' || machine === 'ski' || machine === 'stair') return '未达到最低记录条件，本次训练未保存'
  return distance < nativeCardioMinimum.meters ? '运动距离过短，本次数据将不保存' : '运动时间过短，本次数据将不保存'
}
