import type { DeviceMetrics } from '../src/ble/ftms'
import type { MachineType } from '../src/types'
import { cadenceDisplay } from '../src/utils/cadence'
import { machineSteps } from '../src/utils/cardioWorkout'
import { formatTime } from '../src/utils/format'

const milesPerKm = 1 / 1.609344
const missing = '—'

export function defaultReadings(machine: MachineType, target = false): string[] {
  if (machine === 'treadmill' && target) return ['distance', 'calories', 'steps', 'speed', 'pace']
  if (machine === 'treadmill') return ['time', 'speed', 'averageSpeed', 'pace', 'distance']
  if (machine === 'rower' || machine === 'ski') return ['time', 'distance', 'calories', 'strokes', 'cadence']
  if (machine === 'stair') return ['time', 'steps', 'calories', 'floors', 'cadence']
  return ['time', 'distance', 'calories', 'resistance', 'cadence']
}

function valid(value?: number): value is number {
  return value !== undefined && Number.isFinite(value) && value >= 0
}

function pace(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return missing
  const total = Math.round(seconds)
  return Math.floor(total / 60) + '′' + String(total % 60).padStart(2, '0') + '″'
}

function number(value?: number, decimals = 0) {
  return valid(value) ? value.toFixed(decimals) : missing
}

type Readings = { elapsed: number; metrics: DeviceMetrics; liveHeartRate?: number }
export type Reading = { key: string; label: string; unit: string; value: string }

export function workoutReadings(machine: MachineType, { elapsed, metrics, liveHeartRate }: Readings, imperial: boolean,
  pinned: readonly string[] = []) {
  const rowing = machine === 'rower' || machine === 'ski'
  const treadmill = machine === 'treadmill'
  const factor = imperial ? milesPerKm : 1
  const unit = imperial ? 'mi' : 'km'
  const distance = valid(metrics.distance) ? metrics.distance / 1000 * factor : NaN
  const speed = valid(metrics.speed) ? metrics.speed * factor : NaN
  const average = elapsed > 0 ? distance * 3600 / elapsed : NaN
  const cadence = cadenceDisplay(machine)
  const steps = machineSteps(machine, metrics)
  const count = rowing ? metrics.strokeCount : steps
  const readings: Reading[] = []
  function add(key: string, label: string, value: string, unit = '') {
    readings.push({ key, label, value, unit })
  }

  // Keep the first few metres visible without rounding a short workout up to 0.01 km.
  const distanceLabel = distance > 0 && distance < .01
    ? number(Math.floor(distance * 1000) / 1000, 3) : number(distance, 2)
  add('distance', '距离', distanceLabel, treadmill ? unit : imperial ? '英里' : '公里')
  add('time', '时长', valid(elapsed) ? formatTime(elapsed) : missing)
  add('calories', '热量', number(metrics.calories, 1), treadmill ? 'kcal' : '千卡')
  add('speed', '速度', number(speed, 2), unit + '/h')
  add('averageSpeed', '平均速度', number(average, 1), unit + '/h')
  if (treadmill || machine === 'elliptical') {
    add('incline', '坡度', Number.isFinite(metrics.incline) ? String(metrics.incline) : missing, '%')
  }
  if (treadmill || rowing) {
    // Rowing uses the instrument's 500 m split even in imperial display mode.
    const split = rowing ? 1800 * factor : 3600
    const paceUnit = rowing ? '/500m' : '/' + unit
    if (treadmill) add('pace', '配速', pace(3600 / speed), paceUnit)
    add('averagePace', '平均配速', pace(split / average), paceUnit)
  }
  if (rowing) add('strokes', '桨数', number(count))
  if (treadmill || machine === 'stair') add('steps', '步数', number(steps))
  if (!treadmill) {
    add('cadence', cadence.label, number(metrics.cadence), cadence.unit)
    add('resistance', '阻力', number(metrics.resistance), '级')
  }
  if (treadmill || rowing || machine === 'stair') {
    const rate = valid(count) && elapsed > 0 ? count * 60 / elapsed : undefined
    add('averageCadence', rowing ? '平均桨频' : '平均步频', number(rate), 'spm')
  }
  if (machine === 'stair') add('floors', '楼层', number(metrics.floors))
  if (machine === 'elliptical') add('strides', '累计步幅', number(metrics.strideCount))
  // Keep a selected optional reading in its slot while the machine isn't reporting it.
  if (!treadmill && !rowing || valid(metrics.power) || pinned.includes('power')) add('power', '功率', number(metrics.power), 'W')
  add('heart', '心率', liveHeartRate ? number(liveHeartRate) : missing, 'bpm')
  return readings
}
