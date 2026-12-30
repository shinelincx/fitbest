import { beforeEach, expect, it, vi } from 'vitest'
import { changeDisplay, clockLabel, heartDirection, readDisplay, readHeartAlert, readRange, saveRange, setHeartAlert, voiceCue } from '../native-app/displayPrefs'
import { readImperial, saveImperial } from '../native-app/workoutPreferences'

const storage = vi.hoisted(() => new Map<string, string>())
vi.mock('../src/platform/localData', () => ({ localData: {
  getItem: (key: string) => storage.get(key),
  setItem: (key: string, value: string) => storage.set(key, value),
} }))
beforeEach(() => storage.clear())

it('persists display choices without resetting other switches', () => {
  expect(readDisplay()).toEqual({ dark: false, voice: false, hour12: false })
  changeDisplay({ dark: true })
  changeDisplay({ voice: true })
  saveImperial(true)
  expect(readImperial()).toBe(true)
  expect(readDisplay()).toEqual({ dark: true, voice: true, hour12: false })
})
it('displays midnight, noon and afternoon without changing duration values', () => {
  const date = new Date(2026, 1, 3, 0, 5)
  expect(clockLabel(date)).toBe('00:05')
  changeDisplay({ hour12: true })
  expect(clockLabel(date)).toBe('12:05 AM')
  date.setHours(12)
  expect(clockLabel(date)).toBe('12:05 PM')
  date.setHours(17)
  expect(clockLabel(date)).toBe('5:05 PM')
})
it('keeps ranges per account and ignores absent readings', () => {
  const range = { low: 100, high: 130 }
  expect(() => saveRange('a', { low: 130, high: 100 })).toThrow()
  saveRange('a', range)
  expect(readRange('a')).toEqual(range)
  expect(readRange('b')).toBeUndefined()
  expect([undefined, 0, 99, 100, 130, 131].map(n => heartDirection(range, n))).toEqual(['', '', '↓', '', '', '↑'])
  saveRange('a', null)
  expect(readRange('a')).toBeUndefined()
})
it('announces only transitions and never repeats per telemetry frame', () => {
  const phases = ['idle', 'running', 'running', 'paused', 'running', 'end', 'end']
  expect(phases.slice(1).map((s, i) => voiceCue(phases[i], s)).filter(Boolean)).toEqual(['start','paused','resume','end'])
})
it('旧心率区间沿用提醒，编辑保留显式关闭状态，清空后不能单独开启', () => {
  const range = { low: 90, high: 135 }
  storage.set('fitbest:heart-range:a', JSON.stringify(range))
  expect(readHeartAlert('a')).toBe(true)
  setHeartAlert('a', false)
  expect(readRange('a')).toEqual(range)
  expect(readHeartAlert('a')).toBe(false)
  saveRange('a', { ...range, high: 140 }, false)
  expect(readHeartAlert('a')).toBe(false)
  saveRange('b', range)
  expect(readHeartAlert('b')).toBe(true)
  expect(readHeartAlert('a')).toBe(false)
  saveRange('a', null)
  expect(() => setHeartAlert('a', true)).toThrow('range')
  saveRange('a', range)
  expect(readHeartAlert('a')).toBe(true)
})
