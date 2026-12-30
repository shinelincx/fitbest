import type { MachineType } from '../src/types'
import type { Segment } from './exploreCatalog'
import type { Course } from './course'

export function scenicStage(machine: MachineType, segments: Segment[] | undefined, elapsed: number) {
  if (!segments || !Number.isFinite(elapsed) || elapsed < 0) return
  let seconds = 0
  for (const [index, item] of segments.entries()) {
    if (!Number.isSafeInteger(item.seconds) || item.seconds <= 0) return
    const end = seconds + item.seconds
    if (elapsed < end) {
      const belt = machine === 'treadmill'
      const value = belt ? item.speedKph : item.targets?.resistanceLevel
      const intensity = typeof value === 'number' && Number.isFinite(value) &&
        (belt ? value > 0 && value <= 25 : Number.isInteger(value) && value >= 0)
        ? { metric: belt ? 'speed_kmh' : 'level', min: value, max: value } : undefined
      const stage: Course['stages'][number] = { by: 'time', target: item.seconds, phase: 'work', intensity }
      return { cursor: { index, seconds, meters: 0 }, stage, title: item.title, remaining: Math.ceil(end - elapsed) }
    }
    seconds = end
  }
}
