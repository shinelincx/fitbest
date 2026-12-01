import { expect, it } from 'vitest'
import { allExercises, EXIDX, registerPlatformExercises } from '../src/openfit/upstream/frontend/src/lib/exercises.js'

it('retains archived platform actions by ID and restores the built-in catalogue when an override is withdrawn', () => {
  const id = 'official-11111111-1111-4111-8111-111111111111'
  const original = EXIDX['0025']
  const platform = { id, active: true, data: { name: '有氧测试', bodyPart: 'cardio', equipment: 'body weight' } }
  const override = { id: '0025', active: true, data: { name: '平台卧推', bodyPart: 'cardio', equipment: 'cable' } }
  try {
    registerPlatformExercises([platform, override])
    expect(allExercises({}).some(action => action.id === id)).toBe(true)
    expect(EXIDX['0025']).toMatchObject({ platformName: '平台卧推', bp: original.bp, eq: original.eq })
    registerPlatformExercises([{ ...platform, active: false }])
    expect(allExercises({}).some(action => action.id === id)).toBe(false)
    expect(EXIDX[id].n).toBe('有氧测试')
    expect(EXIDX['0025']).toBe(original)
  } finally {
    registerPlatformExercises([])
  }
})
