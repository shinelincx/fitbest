import { expect, it } from 'vitest'
import { resistancePresets, speedLabel } from '../native-app/equipmentDisplay'

it('chooses four positive levels aligned to the actual resistance range', () => {
  expect(resistancePresets({ min: 0, max: 25, step: 1 })).toEqual([1, 9, 17, 25])
  expect(resistancePresets({ min: 1, max: 10, step: 1 })).toEqual([1, 4, 7, 10])
  expect(resistancePresets({ min: 2, max: 15, step: 2 })).toEqual([2, 6, 10, 14])
  expect(resistancePresets({ min: 0.1, max: 0.7, step: 0.1 })).toEqual([0.1, 0.3, 0.5, 0.7])
})

it('leaves only the stepper for unavailable, invalid or narrow preset ranges', () => {
  expect(resistancePresets({ min: 0, max: 20 })).toEqual([])
  expect(resistancePresets({ min: 0, max: 20, step: 0 })).toEqual([])
  expect(resistancePresets({ min: 1, max: 3, step: 1 })).toEqual([])
  expect(resistancePresets({ min: -5, max: 25, step: 1 })).toEqual([])
})

it('formats metric speeds and preserves visibly distinct tenth-km/h adjustments in mph', () => {
  expect(speedLabel(8, false)).toBe('8.0')
  expect(speedLabel(8.25, false)).toBe('8.25')
  expect(speedLabel(8, true)).toBe('4.97')
  expect(speedLabel(8.1, true)).toBe('5.03')
})
