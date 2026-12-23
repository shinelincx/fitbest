import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { parseBackup } from '../native-app/backup'
import { fetchSessions, importSessions } from '../src/api'

vi.mock('../src/utils/auth', () => ({
  currentUserId: () => 'guest',
  isCloudAccount: () => false,
  isCloudAuthed: () => false,
}))

const first = { id: 'original', machine: 'bike', date: '2026-11-20T08:00:00Z', durationSec: 122, distanceM: 631 }
const other = { ...first, id: 'new' }
const storage = new Map<string, string>()
beforeEach(() => {
  storage.clear()
  vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null, setItem: storage.set.bind(storage) })
})
afterEach(() => vi.unstubAllGlobals())

it('merges old guest backups without overwriting existing records on repeated imports', async () => {
  storage.set('fitbest:sessions', JSON.stringify([first]))
  const { sessions } = parseBackup(JSON.stringify([{ ...first, distanceM: 0 }, other, other]))
  expect(importSessions(sessions, undefined, 'merge')).toBe(1)
  expect(importSessions(sessions, undefined, 'merge')).toBe(0)
  const merged = await fetchSessions()
  expect(merged).toHaveLength(2)
  expect(merged.find(item => item.id === first.id)?.distanceM).toBe(first.distanceM)
})

it('only restores fields present in the old profile and strips credentials and sync flags', () => {
  const backup = parseBackup(JSON.stringify({
    app: 'fit-best', version: 2, sessions: [{ ...first, syncState: 'failed' }],
    profile: { nickname: '小林', role: 'admin', passwordHash: 'not-a-password', heightCm: 'invalid' },
  }))
  expect(backup.profile).toEqual({ nickname: '小林' })
  expect(backup.sessions[0].syncState).toBeUndefined()
  expect(storage.size).toBe(0)
})

it('rejects a different account or corrupt strength records before writing anything', () => {
  const raw = JSON.stringify({ cloudOwner: 'first', sessions: [first] })
  expect(() => parseBackup(raw)).toThrow('其他云端账号')
  expect(() => parseBackup(raw, 'second')).toThrow('其他云端账号')
  expect(parseBackup(raw, 'first').sessions).toHaveLength(1)
  expect(() => parseBackup(JSON.stringify({ sessions: [first], strengthSessions: [null] }))).toThrow('力量训练记录')
  expect(() => parseBackup('{"app":"other","sessions":[]}')).toThrow('FitBest')
  expect(storage.size).toBe(0)
})
