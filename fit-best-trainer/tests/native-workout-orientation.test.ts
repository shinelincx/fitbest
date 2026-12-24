import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  createOrientationController, isPhoneScreen, shouldWaitForPortrait, showWorkoutConsole,
} from '../native-app/workoutOrientation'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const flush = () => vi.advanceTimersByTimeAsync(0)
const idle = { active: false, countdown: 0, waitingForStart: false }
const portrait = { width: 390, height: 844 }
const landscape = { width: 844, height: 390 }

it('倒计时、等待 START、运动与暂停保持控制台，取消、结束和失效退出', () => {
  const phases = [
    { ...idle, countdown: 3 },
    { ...idle, waitingForStart: true },
    { ...idle, countdown: 2, waitingForStart: true },
    { ...idle, active: true },
  ]
  expect(showWorkoutConsole(idle, false)).toBe(false)
  for (const phase of phases) {
    expect(showWorkoutConsole(phase, false)).toBe(true)
    expect(showWorkoutConsole(phase, true)).toBe(false)
  }
})

it('仅手机退出控制台且窗口仍横屏时等待竖屏布局', () => {
  expect(isPhoneScreen(portrait, false)).toBe(true)
  expect(isPhoneScreen(landscape, false)).toBe(true)
  expect(isPhoneScreen({ width: 600, height: 960 }, false)).toBe(false)
  expect(isPhoneScreen(landscape, true)).toBe(false)
  expect(shouldWaitForPortrait(true, false, true, landscape)).toBe(true)
  expect(shouldWaitForPortrait(true, false, true, portrait)).toBe(false)
  expect(shouldWaitForPortrait(false, false, true, landscape)).toBe(false)
  expect(shouldWaitForPortrait(true, true, true, landscape)).toBe(false)
  expect(shouldWaitForPortrait(true, false, false, landscape)).toBe(false)
})

it.each([true, false])('前台恢复时沿用当前训练状态，退出后恢复手机竖屏或平板默认策略，手机 %s', async phone => {
  const lock = vi.fn(async (_direction: string) => {})
  const controller = createOrientationController(lock)
  const normal = phone ? 'portrait' : 'default'
  controller.refresh(phone)
  await flush()
  const exit = controller.enterWorkout()
  await flush()
  controller.refresh(phone)
  await flush()
  exit()
  await flush()
  expect(lock.mock.calls.flat()).toEqual([normal, 'landscape', 'landscape', normal])
})

it('正在锁横屏时取消，等当前请求结束再锁竖屏', async () => {
  const first = Promise.withResolvers<void>()
  const lock = vi.fn(async (_direction: string) => {}).mockReturnValueOnce(first.promise)
  const controller = createOrientationController(lock)
  controller.refresh(true)
  const exit = controller.enterWorkout()
  await flush()
  exit()
  await flush()
  expect(lock).toHaveBeenCalledExactlyOnceWith('landscape')
  first.resolve()
  await flush()
  expect(lock.mock.calls.flat()).toEqual(['landscape', 'portrait'])
})

it('快速退出再进入，过期的恢复请求和旧控制台清理不覆盖新训练', async () => {
  const lock = vi.fn(async (_direction: string) => {})
  const controller = createOrientationController(lock)
  controller.refresh(true)
  const oldExit = controller.enterWorkout()
  await flush()
  oldExit()
  const exit = controller.enterWorkout()
  oldExit()
  await flush()
  expect(lock.mock.calls.flat()).toEqual(['landscape', 'landscape'])
  exit()
  await flush()
  expect(lock).toHaveBeenLastCalledWith('portrait')
})

it('原生方向请求失败后仍可在回前台时重新切换', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const lock = vi.fn(async (_direction: string) => {}).mockRejectedValueOnce(new Error('activity unavailable'))
  const controller = createOrientationController(lock)
  controller.refresh(true)
  await flush()
  expect(warn).toHaveBeenCalledOnce()
  controller.refresh(true)
  await flush()
  expect(lock.mock.calls.flat()).toEqual(['portrait', 'portrait'])
})
