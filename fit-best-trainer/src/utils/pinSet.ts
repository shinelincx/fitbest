import type { PinPacket } from '../ble/pin'
import { plateToWeight } from '../mock/pinMachines'
import type { PinMachine, StrengthSet } from '../types'

export interface PinLive {
  plate: number
  weight: number
  reps: number
  phase: 'idle' | 'pull' | 'return'
  romCm: number
  posCm: number
  speedCmS: number
  tempoSec: number
  battery: number
  sensorOnline: boolean
}

interface PinReading extends PinLive {
  previous?: number
  lastMotionAt: number
  lastRepAt: number
  sets: StrengthSet[]
}

export const EMPTY_PIN: PinReading = {
  plate: 0, weight: 0, reps: 0, phase: 'idle', romCm: 0, posCm: 0, speedCmS: 0,
  tempoSec: 0, battery: 0, sensorOnline: false, lastMotionAt: 0, lastRepAt: 0, sets: [],
}

/** 结组时保留插销累计读数，下一条上报只计算增量。 */
export function resetPinSet(reading: PinReading): PinReading {
  return { ...reading, reps: 0, romCm: 0, tempoSec: 0, lastMotionAt: 0, lastRepAt: 0, sets: [] }
}

export function canClosePinSet(reading: PinReading, now: number): boolean {
  return reading.reps >= 3 && reading.phase === 'idle' && now - reading.lastMotionAt >= 6000
}

/** 只按有增量时的实际配重入账，换片后下一次动作另起一组。 */
export function trackPinPacket(prev: PinReading, packet: PinPacket, machine: PinMachine | null, now: number): PinReading {
  const { plate, reps: raw, distanceMm, speedCmS } = packet
  const weight = machine && plate > 0 && plate <= machine.plates ? plateToWeight(machine, plate) : 0
  const delta = !weight || prev.previous === undefined ? 0 : raw < prev.previous ? raw : raw - prev.previous
  const posCm = distanceMm / 10
  const moving = speedCmS > 0 || posCm !== prev.posCm
  const phase = !moving ? 'idle' : posCm < prev.posCm ? 'return' : 'pull'
  const last = prev.sets.at(-1)
  const changed = !!last && weight > 0 && last.weight !== weight
  const tempoSec = changed ? 0 : delta && prev.lastRepAt
    ? Math.round((now - prev.lastRepAt) / delta / 100) / 10 : prev.tempoSec
  const romCm = Math.max(weight === prev.weight ? prev.romCm : 0, posCm)
  let sets = prev.sets
  if (delta) {
    const same = last && !changed
    const set: StrengthSet = {
      weight, reps: (same ? last.reps : 0) + delta, at: now,
      romCm: romCm || undefined, tempoSec: tempoSec || undefined,
    }
    sets = same ? [...sets.slice(0, -1), set] : [...sets, set]
  }
  return {
    plate, weight, reps: prev.reps + delta, phase, posCm, speedCmS, romCm, tempoSec, sets,
    battery: Math.min(100, packet.battery), sensorOnline: true, previous: raw,
    lastRepAt: delta ? now : prev.lastRepAt,
    lastMotionAt: moving || delta ? now : prev.lastMotionAt,
  }
}
