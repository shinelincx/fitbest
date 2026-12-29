import { expect, it } from 'vitest'
import { courseProgress, courseTotals, courseWindow, initialStage, parseCourse } from '../native-app/course'
import { classify, checkDictionary, sportLabel } from '../native-app/sportType'
import { sportFields } from '../src/utils/sportFields'
import { goalSettings } from '../native-app/goalTarget'

const stages = [{ by: 'time', target: 60, phase: 'work' }, { by: 'distance', target: 100, phase: 'recovery' }] as const
const item = { kind: 'MODE_TEMPLATE', id: 'a', title: 'A', template: { mode_type: 'interval', stages: [...stages], repeats: 2 } }
const settings = goalSettings('distance', { distance: 2.5, time: 24, calories: 100 })

it('跨轮预告下一段，末段不回绕，长课程进度条限制在 32 段', () => {
  const [course] = parseCourse(item)
  const end = courseWindow(course, 1, 25)
  expect(end.fraction).toBe(.75)
  expect(end.next).toEqual(stages[0])
  expect(courseWindow(course, 3, 1).next).toBeUndefined()
  const last = courseWindow({ ...course, repeats: 100 }, 199, 0)
  expect(last.start).toBe(168)
  expect(last.bars).toHaveLength(32)
  expect(last.fraction).toBe(1)
})

it('课程卡和详情分别累计时间与距离，按轮数计算且不改动原始分段', () => {
  const [course] = parseCourse(item)
  expect(courseTotals(course)).toEqual({ seconds: 120, meters: 200 })
  expect(course.stages).toEqual(stages)
  const [program] = parseCourse({ ...item, template: { mode_type: 'continuous', stages: [stages[0]] } })
  expect(courseTotals(program)).toEqual({ seconds: 60, meters: 0 })
})

it('follows active time, then distance relative to the transition, including repeats', () => {
  const [course] = parseCourse(item)
  const first = courseProgress(course, initialStage, 60, 400)
  expect(first.remaining).toBe(100)
  expect(courseProgress(course, first.cursor, 90, 425).remaining).toBe(75)
  const next = courseProgress(course, first.cursor, 120, 500)
  expect(next.progress).toBe(50)
  const last = courseProgress(course, next.cursor, 180, 850)
  expect(courseProgress(course, last.cursor, 200, 950).reached).toBe(true)
  expect(classify({ ...settings, course })).toEqual({ sportTypeCode: 6 })
})

it('rejects malformed, strength and free templates and classifies continuous programmes', () => {
  for (const patch of [{ sport: 'strength' }, { mode_type: 'free' }, { stages: [] }, { repeats: -1 }]) {
    expect(parseCourse({ ...item, template: { ...item.template, ...patch } })).toEqual([])
  }
  const [course] = parseCourse({ ...item, template: { ...item.template, repeats: 1, mode_type: 'continuous' } })
  expect(classify({ ...settings, course })).toEqual({ sportTypeCode: 5 })
})

it('keeps stable v1 types and converts only original goals, never final telemetry', () => {
  const items = ['quick','target','power','scenic','program','interval','map'].map((key, i) => ({ key, sportTypeCode: i + 1 }))
  expect(checkDictionary({ dictionaryVersion: 1, items: items.reverse() })).toBe(true)
  expect(checkDictionary({ dictionaryVersion: 1, items: [] })).toBe(false)
  expect(classify({ ...settings, mode: 'free' })).toEqual({ sportTypeCode: 1 })
  expect(classify(settings)).toEqual({ sportTypeCode: 2, targetType: 1, targetValue: 2.5 })
  expect(classify({ ...settings, mode: 'time' })).toEqual({ sportTypeCode: 2, targetType: 2, targetValue: 24 })
  expect(classify({ ...settings, calories: 90 })).toEqual({ sportTypeCode: 2, targetType: 3, targetValue: 90 })
  expect(classify({ ...settings, powerWatts: 100 })).toEqual({ sportTypeCode: 3 })
  expect(classify({ ...settings, scenicUrl: 'video' })).toEqual({ sportTypeCode: 4 })
  expect(sportLabel({ sportTypeCode: 7 })).toBe('地图跑')
  expect(sportFields({ sportTypeCode: 2, targetValue: 1 })).toEqual({})
  expect(sportFields({ sportTypeCode: 6, targetValue: 1 })).toEqual({ sportTypeCode: 6 })
})
