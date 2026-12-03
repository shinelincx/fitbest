import { afterEach, expect, it, vi } from 'vitest'
import { connectPrivate } from '../../hyrox-trainer/src/context/privateBle'

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

it.each([true, false])('订阅私有设备、探测回包、控制及断开清理 treadmill=%s', async treadmill => {
  vi.useFakeTimers()
  vi.stubGlobal('window', globalThis)
  const rx = Object.assign(new EventTarget(), {
    uuid: 'fff1', properties: { notify: true }, startNotifications: async () => {}, value: new DataView(new ArrayBuffer(0)),
  })
  function notify(bytes: number[]) {
    const checksum = bytes.reduce((a, b) => a ^ b, 0)
    rx.value = new DataView(Uint8Array.from([2, ...bytes, checksum, 3]).buffer)
    rx.dispatchEvent(new Event('characteristicvaluechanged'))
  }
  const write = vi.fn(async (bytes: Uint8Array) => {
    if (bytes[1] === 0x51) notify([0x51, 3, 20, 0, 10, 0, 15, 0, 0, 0, 0, 0, 80, 0])
    if (bytes[1] === 0x42) notify([0x42, 2, 200, 0, 1, 40, 0, 80, 100, 0])
  })
  const tx = { uuid: 'fff2', properties: { write: true }, writeValueWithResponse: write }
  const server = { connected: true, getPrimaryService: async () => ({ getCharacteristics: async () => [rx, tx] }) }
  const receive = vi.fn()
  const session = await connectPrivate(server as unknown as BluetoothRemoteGATTServer, treadmill, receive)
  expect(receive).toHaveBeenCalledWith(expect.objectContaining({ speed: 2, heartRate: 80 }))
  const start = session.control('start')
  await vi.advanceTimersByTimeAsync(220)
  await start
  expect(write.mock.calls.at(-1)?.[0][1]).toBe(treadmill ? 0x53 : 0x44)
  session.dispose()
  const count = write.mock.calls.length
  await vi.advanceTimersByTimeAsync(1000)
  expect(write).toHaveBeenCalledTimes(count)
})
