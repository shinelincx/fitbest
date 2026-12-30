import { loadJSON, saveJSON } from '../src/utils/storage'

// Device display preferences only. Workout targets and records always use metric units.
const unitsKey = 'fitbest:workout-imperial'
const themeKey = 'fitbest:workout-compact'

export function readImperial(): boolean {
  return loadJSON<unknown>(unitsKey, false) === true
}

export function readCompact(): boolean {
  return loadJSON<unknown>(themeKey, false) === true
}

export function saveImperial(value: boolean) {
  saveJSON(unitsKey, value)
  return loadJSON<unknown>(unitsKey, null) === value
}

export function saveCompact(value: boolean) {
  saveJSON(themeKey, value)
  return loadJSON<unknown>(themeKey, null) === value
}
