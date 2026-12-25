import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { HOLD_DELAY, repeatEquipmentStep } from '../native-app/equipmentHold'
import { trackAdjustment } from '../native-app/equipmentAdjustment'
import { createResistanceQueue } from '../native-app/resistanceQueue'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

it('长按 450 毫秒成立后立即写阻力，每 200 毫秒递进，松手不追加或补发', async () => {
  expect(HOLD_DELAY).toBe(450)
  const queue = createResistanceQueue(vi.fn())
  const sent: number[] = []
  const hold = repeatEquipmentStep(gesture => {
    queue.request((queue.target() ?? 4) + 1, 4, async value => { sent.push(value) }, gesture)
  })
  expect(sent).toEqual([5])
  await vi.advanceTimersByTimeAsync(199)
  expect(sent).toEqual([5])
  await vi.advanceTimersByTimeAsync(1)
  expect(sent).toEqual([5, 6])
  await vi.advanceTimersByTimeAsync(200)
  expect(sent).toEqual([5, 6, 7])
  hold.stop()
  await vi.advanceTimersByTimeAsync(600)
  queue.report({ value: 4, privateCardio: true })
  await vi.advanceTimersByTimeAsync(3000)
  expect(sent).toEqual([5, 6, 7])
  expect(queue.target()).toBeUndefined()
})

it('慢写期间跳过长按节拍，松手使已排队但尚未真正写入的阻力指令失效', async () => {
  const queue = createResistanceQueue(vi.fn())
  const sent: number[] = []
  const hold = repeatEquipmentStep(gesture => {
    queue.request((queue.target() ?? 3) - 1, 3, async (value, allowed) => {
      await new Promise(resolve => setTimeout(resolve, 350))
      if (allowed()) sent.push(value)
    }, gesture)
  })
  await vi.advanceTimersByTimeAsync(610)
  expect(sent).toEqual([2])
  hold.stop()
  await vi.advanceTimersByTimeAsync(1200)
  expect(sent).toEqual([2])
})

it.each(['speed', 'incline'] as const)('长按 %s 等待回报后逐步写入，松手后迟到的确认不能触发下一步', async field => {
  const tracker = trackAdjustment(vi.fn())
  const sent: number[] = []
  let actual = 4
  const hold = repeatEquipmentStep(gesture => {
    const value = actual + 1
    void tracker.apply({ field, value }, async () => { sent.push(value) }, gesture)
  })
  await vi.advanceTimersByTimeAsync(760)
  expect(sent).toEqual([5])
  actual = 5
  tracker.report({ [field]: actual })
  await vi.advanceTimersByTimeAsync(250)
  expect(sent).toEqual([5, 6])
  await vi.advanceTimersByTimeAsync(800)
  hold.stop()
  tracker.report({ [field]: 6 })
  await vi.advanceTimersByTimeAsync(1000)
  expect(sent).toEqual([5, 6])
  expect(tracker.target()).toBeUndefined()
})

it('长按速度收到 230 毫秒回报后无需再等一拍，过快的回报不突破 200 毫秒间隔', async () => {
  const tracker = trackAdjustment(vi.fn())
  const sent: number[] = []
  let actual = 5
  const hold = repeatEquipmentStep(gesture => {
    void tracker.apply({ field: 'speed', value: actual + .01 }, async () => { sent.push(Date.now()) }, gesture)
  })
  await vi.advanceTimersByTimeAsync(220)
  tracker.report({ speed: 5 })
  await vi.advanceTimersByTimeAsync(10)
  expect(sent).toHaveLength(1)
  actual = 5.01
  tracker.report({ speed: actual })
  await vi.advanceTimersByTimeAsync(1)
  expect(sent[1] - sent[0]).toBe(230)
  actual = 5.02
  tracker.report({ speed: actual })
  await vi.advanceTimersByTimeAsync(198)
  expect(sent).toHaveLength(2)
  await vi.advanceTimersByTimeAsync(1)
  expect(sent[2] - sent[1]).toBe(200)
  hold.stop()
})

it('跑步机松手后写入前的最后一次检查拒绝迟到的加速', async () => {
  const tracker = trackAdjustment(vi.fn())
  const send = vi.fn()
  const hold = repeatEquipmentStep(gesture => {
    void tracker.apply({ field: 'speed', value: 5.1 }, async allowed => {
      await new Promise(resolve => setTimeout(resolve, 300))
      if (allowed()) send()
    }, gesture)
  })
  await vi.advanceTimersByTimeAsync(100)
  hold.stop()
  await vi.advanceTimersByTimeAsync(1000)
  expect(send).not.toHaveBeenCalled()
})

it('蓝牙拒绝或未确认时中止长按，不能持续加速', async () => {
  const tracker = trackAdjustment(vi.fn())
  const send = vi.fn(async () => {})
  const hold = repeatEquipmentStep(gesture => {
    void tracker.apply({ field: 'speed', value: 5.1 }, send, gesture)
  })
  await vi.advanceTimersByTimeAsync(6700)
  expect(send).toHaveBeenCalledOnce()
  expect(hold.active()).toBe(false)
  const queue = createResistanceQueue(vi.fn())
  const reject = vi.fn(async () => { throw Error('control rejected') })
  const held = repeatEquipmentStep(gesture => { queue.request(4, 3, reject, gesture) })
  await vi.advanceTimersByTimeAsync(1000)
  expect(reject).toHaveBeenCalledOnce()
  expect(held.active()).toBe(false)
})
