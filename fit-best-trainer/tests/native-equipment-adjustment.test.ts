import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { trackAdjustment } from '../native-app/equipmentAdjustment'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

it('写入速度后仍等待速度回报，期间不能并发调节坡度', async () => {
  const update = vi.fn()
  const warn = vi.fn()
  const tracker = trackAdjustment(update, warn)
  const send = vi.fn(async () => undefined)
  const speed = { field: 'speed', value: 5.5 } as const
  await tracker.apply(speed, send)
  tracker.report({ incline: 5.5, speed: 5.4 })
  await tracker.apply({ field: 'incline', value: 3 }, send)
  expect(send).toHaveBeenCalledOnce()
  expect(update).toHaveBeenCalledExactlyOnceWith(speed)
  tracker.report({ speed: 5.501 })
  expect(update).toHaveBeenLastCalledWith()
  vi.advanceTimersByTime(5000)
  expect(warn).not.toHaveBeenCalled()
})

it('当设备先回报坡度时，写入完成后才允许下次调节', async () => {
  const update = vi.fn()
  const tracker = trackAdjustment(update, vi.fn())
  const write = Promise.withResolvers<void>()
  const target = { field: 'incline', value: 0 } as const
  const pending = tracker.apply(target, () => write.promise)
  tracker.report({ incline: 0 })
  expect(update).toHaveBeenCalledExactlyOnceWith(target)
  write.resolve()
  await pending
  expect(update).toHaveBeenLastCalledWith()
})

it('等待阻力回报满 5 秒才提示未确认，允许重试，写失败只提示一次', async () => {
  const warn = vi.fn()
  const tracker = trackAdjustment(vi.fn(), warn)
  const target = { field: 'resistance', value: 8 } as const
  await tracker.apply(target, async () => undefined)
  tracker.report({ resistance: 7 })
  vi.advanceTimersByTime(4999)
  expect(warn).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1)
  expect(warn).toHaveBeenCalledExactlyOnceWith('timeout')
  await tracker.apply(target, async () => { throw new Error('rejected') })
  vi.advanceTimersByTime(5000)
  expect(warn.mock.calls).toEqual([['timeout'], ['failed']])
})

it('取消旧连接上的写入后，迟到的失败不干扰新连接', async () => {
  const update = vi.fn()
  const warn = vi.fn()
  const tracker = trackAdjustment(update, warn)
  const write = Promise.withResolvers<void>()
  const target = { field: 'speed', value: 4 } as const
  const previous = tracker.apply(target, () => write.promise)
  tracker.cancel()
  await tracker.apply(target, async () => undefined)
  write.reject(new Error('disconnected'))
  await previous
  expect(update).toHaveBeenLastCalledWith(target)
  tracker.cancel()
  vi.advanceTimersByTime(5000)
  expect(warn).not.toHaveBeenCalled()
})

it('底层写入超时后不与下一次写入重叠，也不重复提示', async () => {
  const write = Promise.withResolvers<void>()
  const send = vi.fn(() => write.promise)
  const warn = vi.fn()
  const tracker = trackAdjustment(vi.fn(), warn)
  const target = { field: 'resistance', value: 2 } as const
  const previous = tracker.apply(target, send)
  vi.advanceTimersByTime(5000)
  await tracker.apply(target, send)
  expect(send).toHaveBeenCalledOnce()
  write.reject(new Error('late failure'))
  await previous
  expect(warn).toHaveBeenCalledExactlyOnceWith('timeout')
})

it('跑步机连点同一项只记末档，先等写入和实测同时确认才发送，不排队另一项', async () => {
  const tracker = trackAdjustment(vi.fn())
  const first = Promise.withResolvers<void>()
  const sent: number[] = []
  const adjust = (value: number) => tracker.apply({ field: 'speed', value }, async () => {
    sent.push(value)
    if (sent.length === 1) await first.promise
  })
  const start = adjust(5.1)
  await adjust(5.2)
  await adjust(5.3)
  const incline = vi.fn()
  await tracker.apply({ field: 'incline', value: 1 }, incline)
  expect(tracker.target()).toEqual({ field: 'speed', value: 5.3 })
  tracker.report({ speed: 5.1 })
  expect(sent).toEqual([5.1])
  first.resolve()
  await start
  expect(sent).toEqual([5.1, 5.3])
  expect(incline).not.toHaveBeenCalled()
  tracker.report({ speed: 5.3 })
  expect(tracker.target()).toBeUndefined()
})

it.each(['expiry', 'suspend', 'cancel', 'reverse'])('速度连点在 %s 后不追发旧值', async reason => {
  const tracker = trackAdjustment(vi.fn())
  const send = vi.fn(async () => {})
  const first = { field: 'speed', value: 4.2 } as const
  await tracker.apply(first, send)
  await tracker.apply({ ...first, value: 4.3 }, send)
  if (reason === 'expiry') vi.advanceTimersByTime(1201)
  if (reason === 'suspend') tracker.suspend()
  if (reason === 'cancel') tracker.cancel()
  if (reason === 'reverse') await tracker.apply(first, send)
  tracker.report({ speed: 4.2 })
  expect(send).toHaveBeenCalledOnce()
  expect(tracker.target()).toBeUndefined()
})

it('跑步机未确认不重试，关闭面板使尚未出队的写入失效', async () => {
  const tracker = trackAdjustment(vi.fn())
  const send = vi.fn(async (_canSend: () => boolean) => {})
  await tracker.apply({ field: 'incline', value: 3 }, send)
  await tracker.apply({ field: 'incline', value: 4 }, send)
  const allowed = send.mock.calls[0][0]
  expect(allowed()).toBe(true)
  tracker.suspend()
  expect(allowed()).toBe(false)
  vi.advanceTimersByTime(5100)
  expect(send).toHaveBeenCalledOnce()
  expect(tracker.target()).toBeUndefined()
})
