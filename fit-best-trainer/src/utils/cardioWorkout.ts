import type { DeviceMetrics } from '../ble/ftms'
import type { MachineSession, MachineType, TrainMode } from '../types'
import { canSaveCardioWorkout } from './trainingGoals'

export function emptySamples() {
  return {
    speed: { sum: 0, count: 0 }, cadence: { sum: 0, count: 0 },
    power: { sum: 0, count: 0 }, heartRate: { sum: 0, count: 0 },
  }
}

type Samples = ReturnType<typeof emptySamples>

// Count repeated readings and real zeroes, except a missing heart-rate signal.
export function sampleCardio(samples: Samples, metrics: DeviceMetrics) {
  for (const key of ['speed', 'cadence', 'power', 'heartRate'] as const) {
    const value = metrics[key]
    if (value === undefined || !Number.isFinite(value) || value < 0 || (key === 'heartRate' && !value)) continue
    samples[key].sum += value
    samples[key].count++
  }
}

function average({ sum, count }: Samples['speed']) {
  return count > 0 ? Math.round((sum / count) * 10) / 10 : 0
}

// 跑步机步数扩展和楼梯机的两种计数格式。划次、踏频及椭圆机步幅不是步数。
export function machineSteps(machine: MachineType, metrics: DeviceMetrics): number | undefined {
  if (machine !== 'treadmill' && machine !== 'stair') return
  const steps = metrics.strokeCount ?? (machine === 'stair' ? metrics.strideCount : undefined)
  return steps !== undefined && Number.isSafeInteger(steps) && steps >= 0 ? steps : undefined
}

interface FinishOptions {
  workout: { id: string; startedAt: string; deviceId?: string; bluetoothName?: string }
  machine: MachineType
  mode: TrainMode
  elapsed: number
  metrics: DeviceMetrics
  samples: Samples
  target: number
  rounds: number
  reached: boolean
  pendingRecord?: MachineSession | null
  stoppedByDevice?: boolean
  minimum?: Parameters<typeof canSaveCardioWorkout>[4]
  device?: { connected: boolean; deviceId?: string }
  stopDevice: (machine: MachineType, pause: false, expectedDeviceId: string) => Promise<void>
}

export async function finishCardioWorkout({
  workout, machine, mode, elapsed, metrics, samples, target, rounds, reached, pendingRecord, device, stopDevice, stoppedByDevice, minimum,
}: FinishOptions) {
  // A local write retry must not stop a machine again or change the original record.
  if (pendingRecord) return { record: pendingRecord, stopUnconfirmed: false }

  const distance = metrics.distance ?? 0
  const energy = metrics.calories
  const reported = energy !== undefined && Number.isFinite(energy) && energy >= 0
  const calories = reported ? Math.round(energy) : 0
  const record: MachineSession | undefined = canSaveCardioWorkout(machine, elapsed, distance, metrics, minimum) ? {
    id: workout.id, date: workout.startedAt, endedAt: new Date().toISOString(), machine, mode,
    bluetoothName: workout.bluetoothName,
    durationSec: elapsed, distanceM: Math.round(distance), steps: machineSteps(machine, metrics),
    avgSpeed: distance > 0 && elapsed > 0 ? average({ sum: distance * 3.6, count: elapsed }) : average(samples.speed),
    cadence: Math.round(average(samples.cadence)), power: Math.round(average(samples.power)),
    calories, caloriesReported: calories === 0 ? reported : undefined,
    avgHr: Math.round(average(samples.heartRate)),
    target: mode === 'free' ? undefined : mode === 'interval' ? rounds : target,
    // A calorie goal uses free mode locally and must not be sent as a distance or time.
    completed: reached || (mode === 'free' && !target),
  } : undefined

  // A confirmed hardware stop has already ended this session.
  if (stoppedByDevice) return { record, stopUnconfirmed: false }
  // Always attempt STOP on the original machine, including workouts too short to save.
  if (!device?.connected || !workout.deviceId || device.deviceId !== workout.deviceId) {
    return { record, stopUnconfirmed: true }
  }
  try {
    await stopDevice(machine, false, workout.deviceId)
    return { record, stopUnconfirmed: false }
  } catch {
    return { record, stopUnconfirmed: true }
  }
}
