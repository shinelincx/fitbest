import { afterEach, expect, it, vi } from 'vitest'
import { advertisesHeartRate, heartRateExpiry, subscribeHeartRate } from '../src/ble/heartRate'
import type { BleConnection } from '../src/platform/ble/types'

function sensor(notify = true) {
  let receive!: (bytes: Uint8Array) => void
  let fail!: (error: Error) => void
  const stop = vi.fn()
  const startNotifications = vi.fn(async (onData, onError) => {
    receive = onData
    fail = onError
    return stop
  })
  const connection: BleConnection = {
    device: { id: 'sensor' },
    hasService: uuid => uuid === '180d',
    listCharacteristics: async () => [{ uuid: '00002A37-0000-1000-8000-00805F9B34FB', properties: { notify } }],
    getCharacteristic: vi.fn(async () => ({ startNotifications })),
    isConnected: async () => true, disconnect: async () => {},
  }
  return { connection, stop, send: (...data: number[]) => receive(Uint8Array.from(data)), fail: () => fail(Error('lost')) }
}

afterEach(() => vi.useRealTimers())

it('expires the machine pulse even if other metrics keep arriving, and cancels on disconnect', () => {
  vi.useFakeTimers()
  const expire = vi.fn()
  const expiry = heartRateExpiry(expire)
  expiry.update(87)
  vi.advanceTimersByTime(9000)
  expiry.update(undefined)
  vi.advanceTimersByTime(1000)
  expect(expire).toHaveBeenCalledOnce()
  expiry.update(83)
  expiry.stop()
  vi.advanceTimersByTime(10000)
  expect(expire).toHaveBeenCalledOnce()
})

it('recognizes HRS independently of brand, but not a fitness machine alone', () => {
  for (const uuid of ['180d', '0x180D', '0000180D-0000-1000-8000-00805F9B34FB']) {
    expect(advertisesHeartRate(['1826', uuid])).toBe(true)
  }
  expect(advertisesHeartRate(['1826', '2a37'])).toBe(false)
})

it('requires a notifiable standard measurement before reporting a connection', async () => {
  const { connection } = sensor(false)
  await expect(subscribeHeartRate(connection, vi.fn(), vi.fn())).rejects.toThrow('notifications')
  connection.hasService = () => false
  await expect(subscribeHeartRate(connection, vi.fn(), vi.fn())).rejects.toThrow('Service')
  expect(connection.getCharacteristic).not.toHaveBeenCalled()
})

it('handles changing widths, optional fields, contact loss, zero and partial packets', async () => {
  const { connection, send, stop } = sensor()
  const publish = vi.fn()
  const unsubscribe = await subscribeHeartRate(connection, publish, vi.fn())
  expect(connection.getCharacteristic).toHaveBeenCalledWith('180d', '2a37')
  send(0x00, 86)
  send(0x1f, 16, 1, 60, 0, 0, 4)
  send(0x04, 85)
  send(0x01, 78)
  send(0x02, 89)
  send(0x00, 0)
  unsubscribe()
  send(0x00, 95)
  expect(publish.mock.calls.flat()).toEqual([86, 272, undefined, 89, undefined])
  expect(stop).toHaveBeenCalledOnce()
})

it('expires stale readings and drops late events after monitor failure', async () => {
  vi.useFakeTimers()
  const { connection, send, fail } = sensor()
  const publish = vi.fn(), failed = vi.fn()
  const unsubscribe = await subscribeHeartRate(connection, publish, failed)
  send(0x06, 90)
  vi.advanceTimersByTime(9000)
  send(0x06, 88)
  vi.advanceTimersByTime(9999)
  expect(publish).toHaveBeenLastCalledWith(88)
  vi.advanceTimersByTime(1)
  expect(publish).toHaveBeenLastCalledWith(undefined)
  send(0x06, 93)
  fail()
  fail()
  send(0x06, 80)
  expect(failed).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
  expect(publish).toHaveBeenLastCalledWith(93)
  unsubscribe()
})
