import type { MachineType } from '../src/types'
import { currentUserId } from '../src/utils/auth'
import { loadJSON, saveJSON } from '../src/utils/storage'
import { defaultReadings, workoutReadings, type Reading } from './workoutReadingValues'

export const readingCount = 5

export function toggleReading(keys: string[], key: string) {
  if (keys.includes(key)) return keys.filter(item => item !== key)
  return keys.length < readingCount ? [...keys, key] : keys
}

function complete(keys: readonly string[], readings: readonly Reading[]) {
  return keys.length === readingCount && new Set(keys).size === readingCount
    && keys.every(key => readings.some(item => item.key === key))
}

export function selectedReadings(machine: MachineType, target: boolean, keys: readonly string[], readings: readonly Reading[]) {
  return complete(keys, readings) ? keys : defaultReadings(machine, target)
}

function validPreference(machine: MachineType, keys: unknown): keys is string[] {
  return Array.isArray(keys) && complete(keys, workoutReadings(machine, { elapsed: 0, metrics: {} }, false, keys))
}

function storageKey(machine: MachineType) {
  const owner = currentUserId()
  return owner ? 'fitbest:workout-readings:' + owner + ':' + machine : undefined
}

export function readReadingSelection(machine: MachineType): string[] {
  const key = storageKey(machine)
  const keys = key && loadJSON<unknown>(key, null)
  // Empty means the workout's own defaults, including the target-specific treadmill layout.
  return validPreference(machine, keys) ? keys : []
}

export function saveReadingSelection(machine: MachineType, keys: string[]) {
  const key = storageKey(machine)
  if (key && validPreference(machine, keys)) saveJSON(key, keys)
}
