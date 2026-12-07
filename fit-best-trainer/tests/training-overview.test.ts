import { expect, it, vi } from 'vitest'
import { summarizeTraining } from '../src/utils/trainingOverview'
import type { MachineSession, StrengthSession } from '../src/types'
import type { ActivityEntry } from '../src/utils/activity'
import { afterLoginPath, loginReturn } from '../src/utils/loginReturn'

vi.mock('../src/i18n', () => ({ default: { t: (text: string) => text } }))

it('统一周界、训练分类、去重与秒数合计', () => {
  const now = new Date(2026, 10, 18, 19)
  const monday = new Date(2026, 10, 16, 0, 0).toISOString()
  const sunday = new Date(2026, 10, 15, 23, 59).toISOString()
  const strength: StrengthSession = {
    kind: 'strength', id: 'weight', date: monday, durationSec: 899, completed: false,
    exerciseId: 'test', exerciseName: '划船', equipment: 'machine', sets: [], volumeKg: 10,
    totalReps: 1, bestSet: null, e1rm: 0,
  }
  const races: ActivityEntry[] = [
    { id: 'race', app: 'hyrox', uid: 'test', date: monday, durationSec: 888, distanceM: 1000 },
    { id: 'race', app: 'hyrox', uid: 'test', date: monday, durationSec: 898, distanceM: 1100 },
    { id: 'race', app: 'btwe', uid: 'test', date: now.toISOString(), durationSec: 902, distanceM: 900 },
    { id: 'previous-week', app: 'btwe', uid: 'test', date: sunday, durationSec: 90, distanceM: 50 },
  ]
  const acceptance: MachineSession = {
    id: 'a1', machine: 'treadmill', mode: 'free', date: now.toISOString(),
    durationSec: 60, distanceM: 100, avgSpeed: 6, avgHr: 0, calories: 5,
    cadence: 0, power: 0, completed: true, a1Acceptance: true,
  }
  const result = summarizeTraining([acceptance], [strength], races, now)
  expect(result.all.some((item) => item.id === acceptance.id)).toBe(true)
  expect(result.counted.some((item) => item.id === acceptance.id)).toBe(false)
  expect(result.weekly).toMatchObject({ count: 3, durationSec: 2699, distanceM: 2000 })
  expect(Math.round(result.weekly.durationSec / 60)).toBe(45)
  expect(result.dayCounts).toEqual([2, 0, 1, 0, 0, 0, 0])
  expect(result.lifetime.count).toBe(4)
  expect(result.trainedToday).toBe(true)
})

it('登录后只能回到已知的账号页', () => {
  expect(loginReturn('/profile/goals')).toBe('/profile/goals')
  const gyms = '/profile/store-reservations?view=gyms'
  expect(loginReturn('/profile/store-reservations', '?view=gyms')).toBe(gyms)
  expect(loginReturn(gyms)).toBe(gyms)
  expect(loginReturn('/profile/store-reservations', '?view=other')).toBe('/profile/store-reservations')
  expect(loginReturn('//example.test')).toBe('/')
  expect(loginReturn('/s/example')).toBe('/')
})

it('普通登录回首页，预约等业务入口按原目的地继续', () => {
  for (const previous of [undefined, '/', '/profile/settings', '/profile/security']) {
    expect(afterLoginPath(previous)).toBe('/')
  }
  expect(afterLoginPath('/profile/membership')).toBe('/profile/membership')
  expect(afterLoginPath('/profile/store-reservations?view=gyms')).toBe('/profile/store-reservations?view=gyms')
})
