import { beforeEach, expect, it, vi } from 'vitest'

const storage = vi.hoisted(() => new Map<string, unknown>())
vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => 'android' } }))
vi.mock('@aparajita/capacitor-secure-storage', () => ({
  KeychainAccess: { whenUnlockedThisDeviceOnly: 1 },
  SecureStorage: {
    get: async (key: string) => storage.get(key) ?? null,
    set: async (key: string, value: unknown) => { storage.set(key, value) },
    remove: async (key: string) => storage.delete(key),
  },
}))
vi.mock('../src/api/client', () => ({ getHttpsApiOrigin: () => 'https://example.test' }))
vi.mock('../src/api/cmReportPreview', () => ({
  readCmReportPreview: () => ({ expiresAt: Date.now() + 60_000 }),
  hasFutureCmReportIssueTime: () => false,
}))

import { SecureStorage } from '@aparajita/capacitor-secure-storage'
import { clearCmReportDraft, readCmReportDraftState, saveCmReportDraft, stageCmReportDraft } from '../src/utils/cmReportDraft'
import { afterLoginPath, CM_REPORT_IMPORT_PATH } from '../src/utils/loginReturn'

beforeEach(() => storage.clear())

it('迁移旧草稿，选中新报告，并仅清理被选中的草稿', async () => {
  storage.set('fitbest.cm-report-draft.v1', {
    qrPayload: 'old', ownerId: 'user-a', requestId: crypto.randomUUID(), saveMode: 'SAVE_WEIGHT_ONLY',
  })
  const newId = await stageCmReportDraft('new', 'user-a')
  const { draft, drafts } = await readCmReportDraftState('user-a', newId)
  expect(draft?.qrPayload).toBe('new')
  expect(drafts.map(item => item.qrPayload)).toEqual(['new', 'old'])
  expect(await stageCmReportDraft('new', 'user-a')).toBe(newId)
  expect((await readCmReportDraftState('user-b', newId)).draft).toBeUndefined()
  expect(storage.has('fitbest.cm-report-draft.v1')).toBe(false)
  expect(afterLoginPath(CM_REPORT_IMPORT_PATH + '?draft=' + newId)).toContain(newId)
  expect(await clearCmReportDraft(draft!)).toBe(true)
  expect((await readCmReportDraftState('user-a')).drafts[0]?.saveMode).toBe('SAVE_WEIGHT_ONLY')
})

it('原生暂存失败时仍能选中本次报告，并在重试时安全写入', async () => {
  const write = vi.spyOn(SecureStorage, 'set').mockRejectedValueOnce(new Error('storage unavailable'))
  try {
    const id = await stageCmReportDraft('offline', 'user-a')
    const { draft, temporary } = await readCmReportDraftState('user-a', id)
    expect(draft?.qrPayload).toBe('offline')
    expect(temporary).toBe(true)
    expect((await readCmReportDraftState('user-b', id)).draft).toBeUndefined()
    expect(await saveCmReportDraft(draft!, draft!)).toBe(true)
    expect((await readCmReportDraftState('user-a', id)).temporary).toBe(false)
  } finally {
    write.mockRestore()
  }
})