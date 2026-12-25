import { afterEach, expect, it, vi } from 'vitest'
import { defaultReadings, workoutReadings } from '../native-app/workoutReadingValues'
import { readReadingSelection, saveReadingSelection, selectedReadings, toggleReading } from '../native-app/readingSelection'
import { currentUserId } from '../src/utils/auth'
import { localData } from '../src/platform/localData'
import type { MachineType } from '../src/types'

vi.mock('../src/utils/auth', () => ({ currentUserId: vi.fn() }))
afterEach(() => { vi.restoreAllMocks() })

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

it.each([[0, '0.00'], [5, '0.005'], [9.99, '0.009'], [10, '0.01']] as const)(
  '运动距离 %s 米在门槛附近不会提前显示为 0.01 公里', (distance, expected) => {
    const items = workoutReadings('spin', { elapsed: 20, metrics: { distance } }, false)
    expect(items.find(item => item.key === 'distance')?.value).toBe(expected)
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

it('edits a separate draft in tap order, with five unique slots and no implicit replacement', () => {
  const saved = defaultReadings('spin')
  const start = [...saved]
  expect(toggleReading(start, 'power')).toBe(start)
  const shorter = toggleReading(start, 'distance')
  expect(shorter).toEqual(['time', 'calories', 'resistance', 'cadence'])
  expect(toggleReading(shorter, 'distance')).toEqual(['time', 'calories', 'resistance', 'cadence', 'distance'])
  expect(toggleReading(shorter, 'power')).toEqual(['time', 'calories', 'resistance', 'cadence', 'power'])
  expect(start).toEqual(saved)
})

it('uses the correct five defaults when an old selection is incomplete, duplicated or for another machine', () => {
  const options = workoutReadings('treadmill', data, false)
  const defaults = defaultReadings('treadmill', true)
  for (const keys of [[], ['time'], [...defaults, 'heart'], ['time', 'time', 'time', 'time', 'time'], defaultReadings('rower')]) {
    expect(selectedReadings('treadmill', true, keys, options)).toEqual(defaults)
  }
  const preferred = ['steps', 'distance', 'time', 'incline', 'heart']
  expect(selectedReadings('treadmill', true, preferred, options)).toEqual(preferred)
})

it('keeps a selected power reading in the same slot across gaps in telemetry and unit changes', () => {
  const keys = ['time', 'power', 'distance', 'strokes', 'heart']
  for (const power of [120, undefined, 0]) {
    const options = workoutReadings('rower', { ...data, metrics: { ...data.metrics, power } }, !power, keys)
    expect(options.find(item => item.key === 'power')?.value).toBe(power === undefined ? '—' : String(power))
    expect(selectedReadings('rower', false, keys, options)).toEqual(keys)
  }
})

it('persists only complete selections for the signed-in account and machine, ignoring damaged storage', () => {
  const store = new Map<string, string>()
  vi.spyOn(localData, 'getItem').mockImplementation(key => store.get(key) ?? null)
  vi.spyOn(localData, 'setItem').mockImplementation((key, value) => { store.set(key, value) })
  const owner = vi.mocked(currentUserId)
  owner.mockReturnValue('member-a')
  const keys = ['time', 'power', 'distance', 'strokes', 'heart']
  expect(readReadingSelection('rower')).toEqual([])
  saveReadingSelection('rower', keys)
  saveReadingSelection('rower', keys.slice(1))
  saveReadingSelection('rower', [...keys.slice(0, 4), 'incline'])
  expect(readReadingSelection('rower')).toEqual(keys)
  expect(readReadingSelection('ski')).toEqual([])
  owner.mockReturnValue('member-b')
  expect(readReadingSelection('rower')).toEqual([])
  saveReadingSelection('rower', [...keys].reverse())
  owner.mockReturnValue(null)
  saveReadingSelection('rower', keys)
  expect(readReadingSelection('rower')).toEqual([])
  expect(store.size).toBe(2)
  owner.mockReturnValue('member-a')
  expect(readReadingSelection('rower')).toEqual(keys)
  for (const invalid of ['[', '{}', 'null', '[null,"time","time","time",2]']) {
    vi.mocked(localData.getItem).mockReturnValueOnce(invalid)
    expect(readReadingSelection('rower')).toEqual([])
  }
})
