import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { startCountdown } from '../native-app/startCountdown'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

it('allows a start only after all three foreground seconds', async () => {
  const show = vi.fn()
  const ready = startCountdown(new AbortController().signal, show)
  await vi.advanceTimersByTimeAsync(2999)
  expect(show.mock.calls.flat()).toEqual([3, 2, 1])
  await vi.advanceTimersByTimeAsync(1)
  expect(await ready).toBe(true)
  expect(show).toHaveBeenLastCalledWith(0)
  expect(vi.getTimerCount()).toBe(0)
})

it('cancels immediately and never fires the old start after returning to the app', async () => {
  const controller = new AbortController()
  const show = vi.fn()
  const startDevice = vi.fn()
  const job = startCountdown(controller.signal, show).then(ready => { if (ready) startDevice() })
  await vi.advanceTimersByTimeAsync(1500)
  controller.abort()
  await vi.advanceTimersByTimeAsync(5000)
  await job
  expect(show.mock.calls.flat()).toEqual([3, 2, 0])
  expect(startDevice).not.toHaveBeenCalled()
  expect(await startCountdown(controller.signal, show)).toBe(false)
  expect(vi.getTimerCount()).toBe(0)
})
