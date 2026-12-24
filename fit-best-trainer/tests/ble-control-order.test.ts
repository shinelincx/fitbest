import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { sendFtmsControl } from '../src/ble/ftmsControl'
import { privateCardioControl, privateCardioResistance } from '../src/ble/privateCardio'
import { TF_PACKET_GAP_MS, ThinkFitConsole } from '../src/ble/thinkfit'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

function controlPoint(ready = Promise.resolve()) {
  let notify: (bytes: Uint8Array) => void
  const unsubscribe = vi.fn()
  const control = {
    startNotifications: vi.fn(async (listener: typeof notify) => {
      notify = listener
      await ready
      return unsubscribe
    }),
    stopNotifications: vi.fn(async () => {}),
    writeWithResponse: vi.fn(async (_bytes: Uint8Array) => {}),
    writeWithoutResponse: vi.fn(async () => {}),
  }
  return {
    control, unsubscribe,
    writes: () => control.writeWithResponse.mock.calls.map(([bytes]) => Array.from(bytes)),
    confirm: (opcode: number) => notify(Uint8Array.of(0x80, opcode, 1)),
  }
}

it('私有阻力在排队延迟结束时复查目标，撤销后不延误暂停或补发', async () => {
  const write = vi.fn(async (_bytes: Uint8Array) => {})
  const client = new ThinkFitConsole({ subscribe: async () => () => {}, writeWithoutResponse: write })
  await client.send(privateCardioResistance(3))
  let allowed = true
  const cancelled = expect(client.send(privateCardioResistance(4), () => allowed)).rejects.toThrow('cancelled')
  await vi.advanceTimersByTimeAsync(TF_PACKET_GAP_MS - 1)
  allowed = false
  const paused = client.send(privateCardioControl('pause'))
  await vi.advanceTimersByTimeAsync(1)
  await Promise.all([cancelled, paused])
  expect(write.mock.calls.map(([bytes]) => bytes)).toEqual([privateCardioResistance(3), privateCardioControl('pause')])
  client.dispose()
  expect(vi.getTimerCount()).toBe(0)
})

it('FTMS 在订阅完成后复查连接与目标，已失效时不发送', async () => {
  const ready = Promise.withResolvers<void>()
  const { control, unsubscribe } = controlPoint(ready.promise)
  let connected = true
  const result = sendFtmsControl(control, [[4, 40, 0]], () => connected)
  connected = false
  ready.resolve()
  await expect(result).rejects.toThrow('cancelled')
  expect(control.writeWithResponse).not.toHaveBeenCalled()
  expect(unsubscribe).toHaveBeenCalledOnce()
  expect(control.stopNotifications).toHaveBeenCalledOnce()
})

it.each([1, 2])('FTMS 停止或暂停 %i 抢占调档等待，忽略迟到的阻力应答并保留新监听', async action => {
  const { control, writes, confirm, unsubscribe } = controlPoint()
  const adjusted = expect(sendFtmsControl(control, [[4, 40, 0]])).rejects.toThrow('interrupted')
  await vi.advanceTimersByTimeAsync(0)
  const stopped = sendFtmsControl(control, [[8, action]])
  await vi.advanceTimersByTimeAsync(0)
  await adjusted
  expect(writes()).toEqual([[4, 40, 0], [8, action]])
  expect(control.startNotifications).toHaveBeenCalledOnce()
  confirm(4)
  await vi.advanceTimersByTimeAsync(1)
  expect(unsubscribe).not.toHaveBeenCalled()
  expect(control.stopNotifications).not.toHaveBeenCalled()
  await expect(sendFtmsControl(control, [[4, 50, 0]])).rejects.toThrow('busy')
  confirm(8)
  await stopped
  expect(unsubscribe).toHaveBeenCalledOnce()
  expect(control.stopNotifications).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
})

it('FTMS 订阅尚未完成时收到暂停，只写暂停指令', async () => {
  const ready = Promise.withResolvers<void>()
  const { control, writes, confirm } = controlPoint(ready.promise)
  const adjusted = expect(sendFtmsControl(control, [[4, 40, 0]])).rejects.toThrow('cancelled')
  const stopped = sendFtmsControl(control, [[8, 2]])
  ready.resolve()
  await vi.advanceTimersByTimeAsync(0)
  await adjusted
  expect(writes()).toEqual([[8, 2]])
  confirm(8)
  await stopped
  expect(control.stopNotifications).toHaveBeenCalledOnce()
})

it('FTMS 调档超时不自动补发，释放控制点后可以再次操作', async () => {
  const { control, writes, confirm } = controlPoint()
  const adjusted = expect(sendFtmsControl(control, [[4, 40, 0]])).rejects.toThrow('timed out')
  await vi.advanceTimersByTimeAsync(3000)
  await adjusted
  const result = sendFtmsControl(control, [[4, 50, 0]])
  await vi.advanceTimersByTimeAsync(0)
  expect(writes()).toEqual([[4, 40, 0], [4, 50, 0]])
  confirm(4)
  await result
  expect(control.stopNotifications).toHaveBeenCalledTimes(2)
})
