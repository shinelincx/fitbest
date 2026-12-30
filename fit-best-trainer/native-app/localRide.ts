import type { IntervalConfig } from '../src/types'
import { courseProgress, initialStage, type Course } from './course'
import type { CustomProgram } from './customProgram'

function phaseFor(kind: string) {
  switch (kind) {
    case '热身': return 'warmup'
    case '恢复':
    case '恢复阶段':
    case '休息阶段': return 'recovery'
    case '冷却':
    case '冷却阶段': return 'cooldown'
    default: return 'work'
  }
}

// Presentation only. Keep the original workout settings for commands, goal timing and records.
export function localRideCourse(program?: CustomProgram, interval?: IntervalConfig): Course | undefined {
  if (program?.segments.length) {
    const machine = program.machine
    const metric = machine === 'treadmill' ? 'speed_kmh'
      : machine === 'rower' || machine === 'ski' ? 'stroke_rate' : 'cadence_rpm'
    return {
      kind: 'program', title: program.name, id: program.id, repeats: 1,
      stages: program.segments.map(segment => {
        // Stair programs store cadence second. Never turn a resistance percentage into a machine level.
        const value = machine === 'stair' ? segment.secondary : segment.primary
        return { phase: phaseFor(segment.kind), by: 'time', target: segment.seconds,
          intensity: { metric, min: value, max: value } }
      }),
    }
  }
  if (!interval || interval.work <= 0 || interval.rounds <= 0) return
  const stages: Course['stages'] = [{ by: 'time', target: interval.work, phase: 'work' }]
  if (interval.rest > 0) stages.push({ by: 'time', target: interval.rest, phase: 'recovery' })
  return { kind: 'interval', title: '间歇训练', id: 'local-interval', repeats: interval.rounds, stages }
}

export function localRideProgress(course: Course, elapsed: number) {
  if (course.repeats === 1) return courseProgress(course, initialStage, elapsed, 0)
  // A one-second interval may repeat 86,400 times. Skip whole cycles on each display update.
  const cycle = course.stages.reduce((sum, stage) => sum + stage.target, 0)
  const completed = Math.min(course.repeats, Math.floor(Math.max(0, elapsed) / cycle))
  return courseProgress(course, {
    index: completed * course.stages.length, seconds: completed * cycle, meters: 0,
  }, elapsed, 0)
}
