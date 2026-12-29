import type { MachineType } from '../src/types'
import { formatTime } from '../src/utils/format'

export function isCyclingMachine(machine?: MachineType): machine is 'spin' | 'bike' | 'upright' {
  return machine === 'spin' || machine === 'bike' || machine === 'upright'
}

export function fixedPace(machine: MachineType) {
  return machine === 'treadmill' || machine === 'stair'
}

export function powerReading(target: number, watts: number | undefined, seconds: number, elapsed: number) {
  const value = watts != null && Number.isFinite(watts) && watts >= 0 ? watts : undefined
  const delta = value === undefined ? undefined : value - target
  const clock = (elapsed > seconds ? '+' : '') + formatTime(Math.abs(seconds - elapsed))
  if (delta === undefined) return { amount: '—', label: '暂无功率', color: '#c5cad2', clock }
  const [label, color] = delta > 10 ? ['功率偏高', '#ff626e']
    : delta < -10 ? ['功率偏低', '#ffbf54'] : ['目标区间', '#50deab']
  return { amount: String(Math.round(watts!)), label, color, clock }
}
