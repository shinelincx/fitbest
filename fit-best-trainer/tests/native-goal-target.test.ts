import { describe, expect, it } from 'vitest'
import { calorieProgress, goalOptions, goalSettings, parseCustomGoal } from '../native-app/goalTarget'
import { MACHINES } from '../src/mock/data'

describe('Machine training goals', () => {
  it('waits for a valid calorie counter and caps progress at the local goal', () => {
    for (const value of [undefined, NaN, Infinity, -1]) {
      expect(calorieProgress(300, value)).toEqual({ target: 300, progress: 0, reached: false })
    }
    expect(calorieProgress(300, 150)).toEqual({ target: 300, progress: 50, reached: false })
    expect(calorieProgress(300, 300).reached).toBe(true)
    expect(calorieProgress(300, 312)).toMatchObject({ progress: 100, reached: true })
  })

  it('keeps all defaults selectable and all wheels sorted', () => {
    for (const { type } of MACHINES) {
      const options = goalOptions(type)
      for (const key of ['distance', 'time', 'calories'] as const) {
        const values = options[key]
        expect(values).toContain(options.defaults[key])
        expect(values).toEqual([...new Set(values)].sort((a, b) => a - b))
      }
    }
  })

  it('starts cycling at 15 km, 30 minutes and 300 kcal with the neighbouring wheel values in order', () => {
    const { distance, time, calories, defaults } = goalOptions('spin')
    expect(defaults).toEqual({ distance: 15, time: 30, calories: 300 })
    const around = (list: number[], value: number) => list.slice(list.indexOf(value) - 2, list.indexOf(value) + 3)
    expect(around(distance, defaults.distance)).toEqual([5, 10, 15, 20, 30])
    expect(around(time, defaults.time)).toEqual([15, 20, 30, 40, 50])
    expect(around(calories, defaults.calories)).toEqual([200, 250, 300, 350, 400])
  })

  it('rejects invalid values and accepts comma and dot distance input down to metres', () => {
    for (const invalid of ['', '0', '-2', '9e8', 'NaN', '2m', '0.0001']) {
      expect(parseCustomGoal('distance', invalid)).toBeUndefined()
    }
    expect(parseCustomGoal('distance', '1,005')).toBe(1.005)
    expect(parseCustomGoal('distance', '.05')).toBe(0.05)
    expect(parseCustomGoal('distance', '2147484')).toBeUndefined()
    expect(parseCustomGoal('time', '35791395')).toBeUndefined()
    for (const kind of ['time', 'calories'] as const) {
      expect(parseCustomGoal(kind, '1.2')).toBeUndefined()
      expect(parseCustomGoal(kind, '0')).toBeUndefined()
      expect(parseCustomGoal(kind, '42')).toBe(42)
    }
  })

  it('converts the chosen units and sends calories only for a local free-mode target', () => {
    const values = { distance: 1.005, time: 15, calories: 175 }
    expect(goalSettings('distance', values)).toMatchObject({ mode: 'distance', distance: 1005 })
    expect(goalSettings('time', values)).toMatchObject({ mode: 'time', seconds: 900 })
    expect(goalSettings('time', values)).not.toHaveProperty('calories')
    expect(goalSettings('distance', values)).not.toHaveProperty('calories')
    expect(goalSettings('calories', values)).toMatchObject({ mode: 'free', calories: 175 })
  })
})
