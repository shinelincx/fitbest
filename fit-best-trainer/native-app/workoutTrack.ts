import type { DeviceMetrics } from '../src/ble/ftms'
import type { MachineType } from '../src/types'
import { cadenceDisplay } from '../src/utils/cadence'
import { machineSteps } from '../src/utils/cardioWorkout'

export function lapMeters(machine: MachineType) {
  if (machine === 'spin' || machine === 'bike' || machine === 'upright') return 1000
  if (machine === 'rower' || machine === 'ski' || machine === 'elliptical' || machine === 'stair') return 500
  return 400
}

// A lap is a visual distance scale only. Never feed it into the goal or device counters.
export function lapProgress(distance?: number, machine: MachineType = 'treadmill') {
  if (distance === undefined || !Number.isFinite(distance) || distance < 0) return
  const lap = lapMeters(machine)
  return { laps: Math.floor(distance / lap), fraction: (distance % lap) / lap }
}

export const trackPath = 'M89 7H294A57 57 0 0 1 294 121H64A57 57 0 0 1 64 7Z'

// Ignore transient empty measurements during rotation. Sub-pixel layout noise
// must not change the size of the native SVG bitmap on every layout pass.
export function trackSize(previous: { width: number; height: number }, width: number, height: number) {
  width = Math.round(width)
  height = Math.round(height)
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return previous
  if (previous.width === width && previous.height === height) return previous
  return { width, height }
}

// The chequered line is 90 units before the middle of the top straight.
export function trackPoint(fraction: number) {
  const radius = 57
  const half = 115
  const arc = Math.PI * radius
  const length = 4 * half + 2 * arc
  const position = Math.max(0, Math.min(1, fraction)) * length
  const shifted = (position + length - 90) % length
  const side = shifted >= length / 2 ? -1 : 1
  const offset = shifted % (length / 2)
  const angle = (offset - half) / radius
  const x = offset < half ? offset : offset < half + arc ? half + Math.sin(angle) * radius : length / 2 - offset
  const y = offset < half ? -radius : offset < half + arc ? -Math.cos(angle) * radius : radius
  return { x: 179 + x * side, y: 64 + y * side, length, position }
}

// Animate the cumulative lap count. Wrapping only the display coordinate keeps
// a crossing such as 0.99 -> 1.01 moving forward through the start line.
export function animateLap(from: number, to: number, running: boolean) {
  return running && to > from && to - from < .1
}

// Sample the oval once. Linear interpolation between adjacent samples stays
// within 0.1 viewBox units of the circular end caps.
export const lapRange = Array.from({ length: 129 }, (_, i) => i / 128)
const points = lapRange.map(trackPoint)
export function lapCoordinates(scale: number) {
  return {
    x: points.map(point => point.x * scale),
    y: points.map(point => point.y * scale),
  }
}

export function dialPoint(fraction: number, radius = 88) {
  const angle = (135 + 270 * Math.max(0, Math.min(1, fraction))) * Math.PI / 180
  return { x: 100 + radius * Math.cos(angle), y: 94 + radius * Math.sin(angle) }
}

export function dialArc(progress: number) {
  if (!Number.isFinite(progress) || progress <= 0) return
  const start = dialPoint(0)
  const end = dialPoint(progress / 100)
  return `M${start.x} ${start.y}A88 88 0 ${progress > 200 / 3 ? 1 : 0} 1 ${end.x} ${end.y}`
}

export function movementCount(machine: MachineType, metrics: DeviceMetrics) {
  if (machine === 'rower' || machine === 'ski') return { label: '划次', value: metrics.strokeCount }
  if (machine === 'elliptical') return { label: '累计步幅', value: metrics.strideCount }
  return { label: '步数', value: machineSteps(machine, metrics) }
}

export function extraReadings(machine: MachineType, metrics: DeviceMetrics) {
  const cadence = cadenceDisplay(machine)
  return [
    { label: cadence.label, value: metrics.cadence, unit: cadence.unit },
    { label: '功率', value: metrics.power, unit: 'W' },
    { label: '阻力', value: metrics.resistance, unit: '' },
    { label: '坡度', value: metrics.incline, unit: '%' },
    { ...movementCount(machine, metrics), unit: '' },
    { label: '楼层', value: metrics.floors, unit: '' },
    { label: '爬升', value: metrics.elevationGain, unit: 'm' },
  ].filter(item => Number.isFinite(item.value))
}
