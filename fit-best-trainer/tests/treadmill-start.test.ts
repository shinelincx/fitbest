import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { confirmTreadmillStart, type TreadmillStart } from '../src/ble/treadmillStart'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

function setup() {
  const connection: { starting?: TreadmillStart } = {}
  const controller = new AbortController()
  const count = vi.fn()
  let write!: () => void
  const send = vi.fn(() => new Promise<void>(resolve => { write = resolve }))
  const success = vi.fn()
  const result = confirmTreadmillStart(connection, send, count, controller.signal).then(success)
  return { connection, controller, count, send, write, success, result }
}

it.each([true, false])('requires a new running frame and successful write in either order (frame first: %s)', async first => {
  const s = setup()
  const frame = () => s.connection.starting!.report({ privateTreadmillActive: true })
  const [a, b] = first ? [frame, s.write] : [s.write, frame]
  a()
  await vi.advanceTimersByTimeAsync(500)
  expect(s.success).not.toHaveBeenCalled()
  b()
  await s.result
  expect(s.send).toHaveBeenCalledOnce()
  expect(s.success).toHaveBeenCalledOnce()
  expect(s.connection.starting).toBeUndefined()
  expect(vi.getTimerCount()).toBe(0)
})

it('uses only device countdown reports, with no local countdown or inferred start', async () => {
  const s = setup()
  const failed = expect(s.result).rejects.toThrow('unconfirmed')
  s.write()
  for (const value of [3, 2, 3, 1, undefined]) s.connection.starting!.report({ privateTreadmillCountdown: value })
  expect(s.count.mock.calls.flat()).toEqual([3, 2, 1, 0])
  await vi.advanceTimersByTimeAsync(14999)
  expect(s.connection.starting).toBeDefined()
  await vi.advanceTimersByTimeAsync(1)
  await failed
  expect(s.connection.starting).toBeUndefined()
})

it.each(['disconnect', 'abort'])('rejects on %s and ignores late write completion', async reason => {
  const s = setup()
  await expect(confirmTreadmillStart(s.connection, s.send)).rejects.toThrow('unavailable')
  expect(s.send).toHaveBeenCalledOnce()
  if (reason === 'disconnect') s.connection.starting!.cancel()
  else s.controller.abort()
  await expect(s.result).rejects.toThrow('unconfirmed')
  s.write()
  expect(s.success).not.toHaveBeenCalled()
  expect(s.connection.starting).toBeUndefined()
  expect(vi.getTimerCount()).toBe(0)
})

it('releases the pending request on failed write without resending a start command', async () => {
  const connection: { starting?: TreadmillStart } = {}
  const send = vi.fn(async () => { throw new Error('write failed') })
  await expect(confirmTreadmillStart(connection, send)).rejects.toThrow('write failed')
  expect(send).toHaveBeenCalledOnce()
  expect(connection.starting).toBeUndefined()
  expect(vi.getTimerCount()).toBe(0)
})
