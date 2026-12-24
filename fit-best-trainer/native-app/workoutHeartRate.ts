import type { DeviceState } from '../src/context/DeviceContext'

type Source = Pick<DeviceState, 'connected' | 'metrics'>

function reading(source?: Source) {
  const bpm = source?.metrics.heartRate
  return source?.connected && bpm !== undefined && Number.isFinite(bpm) && bpm > 0 ? bpm : undefined
}

export function workoutHeartRate(sensor: Source, machine?: Source) {
  return reading(sensor) ?? reading(machine)
}
