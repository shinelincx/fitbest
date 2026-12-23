import { expect, it } from 'vitest'
import type { PinPacket } from '../src/ble/pin'
import { PIN_MACHINE_MAP } from '../src/mock/pinMachines'
import { canClosePinSet, EMPTY_PIN, resetPinSet, trackPinPacket } from '../src/utils/pinSet'
import { summarizeStrength } from '../src/utils/strength'

const chest = PIN_MACHINE_MAP['pin-chest-press']
const legs = PIN_MACHINE_MAP['pin-leg-press']
function frame(reps: number, plate = 4, distanceMm = 0, speedCmS = 0): PinPacket {
  return { plate, reps, distanceMm, speedCmS, battery: 83 }
}

it('通用插销入口选定器械后才按实际配重计次，忽略连接前的计数和无效档位', () => {
  let data = trackPinPacket(EMPTY_PIN, frame(20), null, 100)
  data = trackPinPacket(data, frame(21), null, 200)
  expect(data).toMatchObject({ weight: 0, reps: 0, sets: [] })
  data = trackPinPacket(data, frame(22), legs, 300)
  expect(data).toMatchObject({ weight: 40, reps: 1, sets: [{ weight: 40, reps: 1 }] })
  data = trackPinPacket(data, frame(23, 0), legs, 400)
  data = trackPinPacket(data, frame(24, legs.plates + 1), legs, 500)
  expect(data).toMatchObject({ weight: 0, reps: 1 })
  data = trackPinPacket(data, frame(25), legs, 600)
  expect(data.sets).toMatchObject([{ weight: 40, reps: 2 }])
})

it('手动结组后保留设备累计值，重复上报不重算，设备重置后从新值起算', () => {
  const first = trackPinPacket(EMPTY_PIN, frame(33), chest, 0)
  const done = trackPinPacket(first, frame(43, 4, 327), chest, 1000)
  expect(done.sets).toMatchObject([{ weight: 20, reps: 10, romCm: 32.7 }])
  const next = trackPinPacket(resetPinSet(done), frame(43), chest, 2000)
  expect(next).toMatchObject({ reps: 0, sets: [], romCm: 0 })
  expect(trackPinPacket(next, frame(1), chest, 3000).reps).toBe(1)
  expect(trackPinPacket(next, frame(44), chest, 3000).reps).toBe(1)
})

it('自动结组要求至少三次且最后一次运动后静止六秒', () => {
  let data = trackPinPacket(EMPTY_PIN, frame(0), chest, 0)
  data = trackPinPacket(data, frame(2), chest, 1000)
  expect(canClosePinSet(data, 8000)).toBe(false)
  data = trackPinPacket(data, frame(3), chest, 9000)
  data = trackPinPacket(data, frame(3, 4, 200, 10), chest, 12000)
  expect(canClosePinSet(data, 20000)).toBe(false)
  data = trackPinPacket(data, frame(3), chest, 13000)
  data = trackPinPacket(data, frame(3), chest, 13100)
  expect(canClosePinSet(data, 18999)).toBe(false)
  expect(canClosePinSet(data, 19000)).toBe(true)
  expect(canClosePinSet(resetPinSet(data), 19000)).toBe(false)
})

it('移动插销不追溯修改已完成重量，按实际换片分组汇总，拔销和断连后仍可保存', () => {
  let data = trackPinPacket(EMPTY_PIN, frame(0), chest, 0)
  data = trackPinPacket(data, frame(8, 5), chest, 1000)
  data = trackPinPacket(data, frame(8, 6), chest, 2000)
  expect(data.sets).toMatchObject([{ weight: 25, reps: 8 }])
  data = trackPinPacket(data, frame(14, 6), chest, 3000)
  const interrupted = trackPinPacket(data, frame(14, 0), chest, 4000).sets
  const reconnected = trackPinPacket(EMPTY_PIN, frame(14, 6), chest, 5000)
  const session = summarizeStrength({
    kind: 'strength', id: 's1', date: new Date(0).toISOString(), exerciseId: chest.exerciseId,
    exerciseName: chest.name, equipment: 'machine', machineId: chest.id, source: 'pin',
    sets: [...interrupted, ...reconnected.sets], durationSec: 5, completed: true,
  })
  expect(session.sets).toHaveLength(2)
  expect(session).toMatchObject({ volumeKg: 380, totalReps: 14, e1rm: 36, bestSet: { weight: 30, reps: 6 } })
})
