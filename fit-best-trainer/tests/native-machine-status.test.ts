import { expect, it } from 'vitest'
import { encodeFrame } from '../src/ble/thinkfit'
import { parsePrivateCardioPacket, privateCardioControl } from '../src/ble/privateCardio'
import { parsePrivateTreadmillData, privateTreadmillControl } from '../src/ble/privateTreadmill'
import { privateMachineSamples } from '../src/ble/privateMachineSamples'

function read(bytes: Uint8Array, treadmill = false) {
  const metrics = treadmill ? parsePrivateTreadmillData(bytes) : parsePrivateCardioPacket(bytes)?.metrics
  return privateMachineSamples(bytes, treadmill, metrics)
}

it.each([[3, 'running'], [4, 'paused'], [0x0a, 'paused']] as const)('decodes treadmill 51/%i', (sub, state) => {
  const frame = encodeFrame(0x51, sub, [30, 0, 12, 0, 20, 0, 80, 0, 19, 0, 90, 0])
  expect(read(frame, true)).toMatchObject({ statusSample: { state }, counterSample: { metrics: { elapsedTime: 12, distance: 20 } } })
  expect(read(frame)).toBeUndefined()
})

it('keeps a stop distinct from zero or delayed totals', () => {
  const stop = { statusSample: { state: 'stopped' } }
  expect(read(encodeFrame(0x51, 0), true)).toEqual(stop)
  expect(read(encodeFrame(0x51, 1, Array(12).fill(0)), true)).toEqual(stop)
  expect(read(encodeFrame(0x42, 0))).toEqual(stop)
  const totals = encodeFrame(0x43, 1, Array(8).fill(0))
  const first = read(totals)
  expect(first?.counterSample?.metrics.elapsedTime).toBe(0)
  expect(first?.counterSample).not.toBe(read(totals)?.counterSample)
  expect({ ...stop, ...first }.statusSample).toBe(stop.statusSample)
})

it('ignores transient statuses, echoes, invalid lengths and failed checksums', () => {
  for (const sub of [1, 2, 3]) expect(read(encodeFrame(0x42, sub, Array(8).fill(0)))).toBeUndefined()
  expect(read(encodeFrame(0x51, 2, [3]), true)).toBeUndefined()
  expect(read(privateTreadmillControl('stop'), true)).toBeUndefined()
  expect(read(privateCardioControl('stop'))).toBeUndefined()
  expect(read(encodeFrame(0x42, 0, [1]))).toBeUndefined()
  const damaged = encodeFrame(0x51, 4, Array(12).fill(0))
  damaged[5] ^= 1
  expect(read(damaged, true)).toBeUndefined()
})
