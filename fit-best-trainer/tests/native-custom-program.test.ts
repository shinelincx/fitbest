import { localRideCourse, localRideProgress } from '../native-app/localRide'
import { courseWindow } from '../native-app/course'
import { intervalProgress } from '../src/utils/trainingGoals'
import type { TFunction } from 'i18next'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { localData } from '../src/platform/localData'
import { trainingGoal } from '../src/utils/trainingGoals'
import { programKey } from '../native-app/intervalPrograms'
import {
  customProgramKey, firstSegment, isCustomProgram, loadPrograms, programProfiles, programProgress,
  programSettings, programTargetText, reorder, savePrograms, totalSeconds, type CustomProgram,
} from '../native-app/customProgram'

const program: CustomProgram = {
  id: 'easy', name: '午间骑行', machine: 'spin',
  segments: [
    { kind: '热身', seconds: 20, primary: 50, secondary: 0 },
    { kind: '冲刺', seconds: 25, primary: 95, secondary: 60 },
    { kind: '冷却阶段', seconds: 15, primary: 55, secondary: 10 },
  ],
}
const key = customProgramKey('owner', 'spin')
const data = new Map<string, string>()
beforeEach(() => {
  data.clear()
  vi.spyOn(localData, 'getItem').mockImplementation(key => data.get(key) ?? null)
  vi.spyOn(localData, 'setItem').mockImplementation((key, value) => { data.set(key, value) })
})
afterEach(() => { vi.restoreAllMocks() })

it.each([
  // 机型、可选动作、最短秒数、第一项起点/上限/步长、第二项起点/上限/步长。
  ['spin', '坐姿', 15, 50, 120, 5, 0, 100, 10],
  ['bike', '站姿', 15, 50, 120, 5, 0, 100, 10],
  ['upright', '冲刺', 15, 50, 120, 5, 0, 100, 10],
  ['treadmill', '训练', 60, 1, 25, 0.1, 0, 20, 1],
  ['stair', '恢复', 15, 0, 20, 1, 30, 80, 10],
  ['rower', '划行', 15, 18, 46, 2, 0, 100, 10],
  ['ski', '冷却', 15, 18, 46, 2, 0, 100, 10],
  ['elliptical', '慢跑', 15, 40, 90, 5, 0, 100, 10],
] as const)('%s 从热身开始，并校验本机型的动作、时间、目标上下限和步长',
  (machine, kind, seconds, primary, primaryMax, primaryStep, secondary, secondaryMax, secondaryStep) => {
    const initial = firstSegment(programProfiles[machine])
    expect(initial).toEqual({ kind: '热身', seconds, primary, secondary })
    const valid = (patch: Partial<typeof initial>) => isCustomProgram({
      ...program, machine, segments: [{ ...initial, kind, ...patch }],
    }, machine)
    expect(valid({})).toBe(true)
    expect(valid({ seconds: seconds + 5, primary: primary + primaryStep, secondary: secondary + secondaryStep })).toBe(true)
    expect(valid({ seconds: 86400, primary: primaryMax, secondary: secondaryMax })).toBe(true)
    for (const patch of [
      { kind: '未配置' }, { seconds: seconds - 5 }, { seconds: seconds + 1 }, { seconds: 86405 },
      { primary: primary - primaryStep }, { primary: primaryMax + primaryStep }, { primary: primary + primaryStep / 2 },
      { secondary: secondary - secondaryStep }, { secondary: secondaryMax + secondaryStep }, { secondary: secondary + secondaryStep / 2 },
    ]) expect(valid(patch)).toBe(false)
  })

it('按账号和器械隔离程序，重命名和删除不影响独立间歇方案', () => {
  expect(key).not.toBe(programKey('owner', 'spin'))
  expect(savePrograms(key, 'spin', [program])).toBe(true)
  expect(loadPrograms(customProgramKey('other', 'spin'), 'spin')).toEqual([])
  expect(loadPrograms(customProgramKey('owner', 'bike'), 'bike')).toEqual([])
  expect(loadPrograms(key, 'bike')).toEqual([])
  expect(loadPrograms(key, 'spin')).toEqual([program])
  const updated = { ...program, name: '晚间骑行', segments: program.segments.slice(1) }
  expect(savePrograms(key, 'spin', [updated])).toBe(true)
  expect(loadPrograms(key, 'spin')).toEqual([updated])
  expect(savePrograms(key, 'spin', [])).toBe(true)
  expect(loadPrograms(key, 'spin')).toEqual([])
})

it('过滤损坏数据，空标题、错误机型和写入失败均不会替换已保存的程序', () => {
  data.set(key, JSON.stringify([null, {}, { ...program, id: ' ' }, { ...program, segments: [] },
    { ...program, segments: [null] }, program]))
  expect(loadPrograms(key, 'spin')).toEqual([program])
  expect(savePrograms(key, 'spin', [{ ...program, name: '   ' }])).toBe(false)
  expect(savePrograms(key, 'spin', [{ ...program, machine: 'bike' }])).toBe(false)
  expect(localData.setItem).not.toHaveBeenCalled()
  vi.mocked(localData.setItem).mockImplementation(() => { throw new Error('full') })
  expect(savePrograms(key, 'spin', [])).toBe(false)
  expect(loadPrograms(key, 'spin')).toEqual([program])
})

it('允许总时长达到记录上限 24 小时，超过后拒绝保存', () => {
  const segments = Array.from({ length: 24 }, () => ({ ...program.segments[0], seconds: 3600 }))
  expect(isCustomProgram({ ...program, segments }, 'spin')).toBe(true)
  expect(savePrograms(key, 'spin', [{ ...program, segments: [...segments, program.segments[0]] }])).toBe(false)
})

it('分段可双向排序，越界不改变原稿，保存后按新顺序计时', () => {
  const original = program.segments
  const sorted = reorder(original, 0, 2)
  expect(sorted.map(s => s.kind)).toEqual(['冲刺', '冷却阶段', '热身'])
  expect(original.map(s => s.kind)).toEqual(['热身', '冲刺', '冷却阶段'])
  expect(reorder(sorted, 2, 0)).toEqual(original)
  expect(reorder(sorted, -1, 0)).toBe(sorted)
  expect(reorder(sorted, 1, 3)).toBe(sorted)
  expect(savePrograms(key, 'spin', [{ ...program, segments: sorted }])).toBe(true)
  const [saved] = loadPrograms(key, 'spin')
  expect(programProgress(saved, 25)).toMatchObject({ segment: { kind: '冷却阶段' }, remaining: 15 })
  expect(programSettings(saved)).toMatchObject({ mode: 'time', seconds: 60, program: { segments: sorted } })
})

it('实际累计秒数决定分段，最后一段结束时倒计时归零并达到训练目标', () => {
  expect(totalSeconds(program.segments)).toBe(60)
  expect(programProgress(program, 0)).toMatchObject({ index: 0, remaining: 20, count: 3 })
  expect(programProgress(program, 19.9)).toMatchObject({ index: 0, remaining: 1 })
  expect(programProgress(program, 20)).toMatchObject({ index: 1, remaining: 25, segment: { kind: '冲刺' } })
  expect(programProgress(program, 45)).toMatchObject({ index: 2, remaining: 15 })
  expect(programProgress(program, 62)).toMatchObject({ index: 2, remaining: 0 })
  const settings = programSettings(program)
  expect(settings).toMatchObject({ mode: 'time', program, seconds: 60 })
  expect(trainingGoal(settings.mode, 59, 500, settings.seconds, 0, 0).reached).toBe(false)
  expect(trainingGoal(settings.mode, 60, 500, settings.seconds, 0, 0).reached).toBe(true)
})

it('训练目标与器械参数列对应，跑步机可显示英制速度', () => {
  const t = ((key: string) => key) as TFunction
  const run = { kind: '训练', seconds: 65, primary: 10, secondary: 3 }
  expect(programTargetText('treadmill', run, false, t)).toBe('训练 · 10.0 km/h · 倾斜 3')
  expect(programTargetText('treadmill', run, true, t)).toBe('训练 · 6.2 mph · 倾斜 3')
  expect(programTargetText('stair', { ...run, secondary: 40 }, false, t)).toBe('训练 · 倾斜 10 · 40 rpm')
  expect(programTargetText('rower', { ...run, kind: '划行', primary: 20, secondary: 10 }, false, t))
    .toBe('划行 · 20 spm · 阻力 10%')
})

it('共用课程时间轴仍按本机各动作的时长切换，保留下一段，结束不循环', () => {
  const course = localRideCourse(program)!
  expect(course.stages.map(item => [item.phase, item.target, item.intensity?.max]))
    .toEqual([['warmup', 20, 50], ['work', 25, 95], ['cooldown', 15, 55]])
  for (const elapsed of [0, 15, 19.9, 20, 22, 44, 45, 59]) {
    const before = programProgress(program, elapsed)
    const now = localRideProgress(course, elapsed)
    expect(now.cursor.index).toBe(before.index)
    expect(Math.ceil(now.remaining)).toBe(before.remaining)
    expect(courseWindow(course, now.cursor.index, now.remaining).next?.target)
      .toBe(program.segments[before.index + 1]?.seconds)
  }
  expect(localRideProgress(course, 60)).toMatchObject({ reached: true, remaining: 0, stage: undefined })
  expect(localRideProgress(course, 70).stage).toBeUndefined()
  expect(programSettings(program)).not.toHaveProperty('course')
})

it.each([
  ['spin','cadence_rpm'], ['bike','cadence_rpm'], ['upright','cadence_rpm'], ['elliptical','cadence_rpm'],
  ['treadmill','speed_kmh'], ['stair','cadence_rpm'], ['rower','stroke_rate'], ['ski','stroke_rate'],
] as const)('%s 自定义仪表使用对应实时读数，阻力百分比和倾斜不转档位指令', (machine, metric) => {
  const segment = firstSegment(programProfiles[machine])
  const target = machine === 'stair' ? segment.secondary : segment.primary
  const course = localRideCourse({ ...program, machine, segments: [segment] })!
  expect(course.stages[0].intensity).toEqual({ metric, min: target, max: target })
  expect(localRideProgress(course, segment.seconds).reached).toBe(true)
})

it.each([0, 10])('休息 %i 秒的本机间歇与计时器对齐，单轮末尾不插入额外步骤', rest => {
  const interval = { work: 20, rest, rounds: 3 }
  const course = localRideCourse(undefined, interval)!
  expect(course.stages).toHaveLength(rest === 0 ? 1 : 2)
  for (let elapsed = 0; elapsed <= (20 + rest) * interval.rounds; elapsed++) {
    const clock = intervalProgress(elapsed, interval)
    const now = localRideProgress(course, elapsed)
    expect(now.remaining).toBe(clock.remain)
    if (elapsed < clock.total) {
      expect(Math.floor(now.cursor.index / course.stages.length) + 1).toBe(clock.round)
      expect(now.stage?.phase).toBe(clock.phase === 'work' ? 'work' : 'recovery')
    } else expect(now.reached).toBe(true)
  }
})
it('长间歇仅生成一轮，最后一秒仍展示正确窗口', () => {
  const course = localRideCourse(undefined, { work: 1, rest: 0, rounds: 86400 })!
  const last = localRideProgress(course, 86399)
  expect(last.cursor.index).toBe(86399)
  expect(courseWindow(course, last.cursor.index, last.remaining).bars).toHaveLength(32)
  expect(localRideProgress(course, 86400).reached).toBe(true)
})
