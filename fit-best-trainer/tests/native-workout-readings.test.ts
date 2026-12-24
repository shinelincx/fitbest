import { expect, it } from 'vitest'
import { defaultReadings, workoutReadings } from '../native-app/workoutReadingValues'
import type { MachineType } from '../src/types'

const data = {
  elapsed: 600,
  metrics: { distance: 1500, speed: 12, calories: 101.3, strokeCount: 300, cadence: 28, resistance: 2 },
}

function readings(machine: MachineType, imperial = false) {
  return Object.fromEntries(workoutReadings(machine, data, imperial).map(item => [item.key, item]))
}

it.each(['treadmill', 'rower', 'ski', 'spin', 'bike', 'upright', 'elliptical', 'stair'] as const)(
  'offers every default value in the %s picker even before telemetry', machine => {
    const entries = workoutReadings(machine, { elapsed: 0, metrics: {} }, false)
    expect(new Set(defaultReadings(machine)).size).toBe(5)
    for (const key of defaultReadings(machine)) {
      expect(entries.find(entry => entry.key === key)?.value).toBe(key === 'time' ? '00:00' : '—')
    }
  })

it('moves the timer to the dial and includes steps and calories in a targeted treadmill workout', () => {
  const items = readings('treadmill')
  expect(defaultReadings('treadmill', true).map(key => items[key].label)).toEqual(['距离', '热量', '步数', '速度', '配速'])
})

it('keeps instantaneous pace separate from elapsed-time averages', () => {
  const run = readings('treadmill')
  expect(run.speed.value).toBe('12.00')
  expect(run.averageSpeed.value).toBe('9.0')
  expect(run.pace.value).toBe('5′00″')
  expect(run.averagePace.value).toBe('6′40″')
  expect(readings('treadmill', true).distance.value).toBe('0.93')
  expect(readings('treadmill', true).pace.value).toBe('8′03″')
  expect(data.metrics.distance).toBe(1500)
})

it('shows rowing counts and frequency, preserving the 500 m split when units change', () => {
  const rower = readings('rower')
  expect(defaultReadings('rower').map(key => rower[key].label)).toEqual(['时长', '距离', '热量', '桨数', '桨频'])
  expect(rower.cadence).toMatchObject({ value: '28', unit: 'spm' })
  expect(rower.strokes.value).toBe('300')
  expect(rower.averageCadence.value).toBe('30')
  expect(readings('rower', true).averagePace.value).toBe('3′20″')
})

it('uses actual resistance and rpm on a spin bike', () => {
  const spin = readings('spin')
  expect(defaultReadings('spin').map(key => spin[key].label)).toEqual(['时长', '距离', '热量', '阻力', '踏频'])
  expect(spin.resistance.value).toBe('2')
  expect(spin.cadence.unit).toBe('rpm')
})
