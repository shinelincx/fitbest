import { expect, it } from 'vitest'
import { workoutHeartRate } from '../native-app/workoutHeartRate'

function source(heartRate?: number, connected = true) {
  return { connected, metrics: { heartRate } }
}

it('prefers a live HRS measurement and falls back to a live machine after disconnect', () => {
  expect(workoutHeartRate(source(125), source(110))).toBe(125)
  expect(workoutHeartRate(source(125, false), source(110))).toBe(110)
  expect(workoutHeartRate(source(125, false), source(110, false))).toBeUndefined()
  expect(workoutHeartRate(source(125))).toBe(125)
})

it.each([undefined, 0, -1, NaN, Infinity])('ignores missing or invalid %s bpm from either source', bpm => {
  expect(workoutHeartRate(source(bpm), source(109))).toBe(109)
  expect(workoutHeartRate(source(bpm), source(bpm))).toBeUndefined()
})
