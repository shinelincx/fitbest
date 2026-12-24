import type { TreadmillRange } from '../src/ble/privateTreadmill'

// Pick four positive, reachable levels. Keep zero available through the stepper.
export function resistancePresets({ min, max, step }: TreadmillRange): number[] {
  if (!step || ![min, max, step].every(Number.isFinite) || min < 0 || step <= 0) return []
  const first = min === 0 ? step : min
  const steps = Math.floor((max - first) / step + 1e-6)
  if (steps < 3) return []
  return [0, 1, 2, 3].map(index => Number((first + Math.round(index * steps / 3) * step).toFixed(2)))
}

export function speedLabel(kmh: number, imperial: boolean) {
  if (imperial) return (kmh / 1.609344).toFixed(2)
  return Number.isInteger(kmh) ? kmh.toFixed(1) : String(kmh)
}
