import { beforeEach, expect, it, vi } from 'vitest'
import { ApiError } from '../src/api/client'
import { CmReportImportError } from '../src/api/cmReportImport'
import { CmReportDraftExpiredError, readCmReportDraftState, stageCmReportDraft } from '../src/utils/cmReportDraft'
import { archiveReport, importOptions } from '../native-app/reportDraftActions'

const state = vi.hoisted(() => ({
  owner: 'a', request: vi.fn(), data: new Map<string, unknown>(), expired: false,
}))
vi.mock('../src/platform/reportDraftStore', () => ({
  useSecureDraftStore: () => true,
  reportDraftStore: {
    get: async (key: string) => state.data.get(key) ?? null,
    set: async (key: string, value: unknown) => state.data.set(key, value),
    uuid: () => crypto.randomUUID(),
  },
}))
vi.mock('../src/api/client', () => ({
  getHttpsApiOrigin: () => 'https://example.test',
  hasAccessFor: (id: string) => state.owner === id,
  request: state.request,
  ApiError: class extends Error {
    code: number
    details: unknown
    constructor(code: number, message: string, details: unknown) { super(message); this.code = code; this.details = details }
  },
}))
vi.mock('../src/utils/auth', () => ({ isCloudAuthed: () => Boolean(state.owner) }))
vi.mock('../src/api/cmReportPreview', () => ({
  readCmReportPreview: (payload: string) => ({
    resultType: payload === 'weight' ? 'weight_only' : 'composition',
    expiresAt: state.expired ? 1 : Date.now() + 60_000,
  }),
  hasFutureCmReportIssueTime: () => false,
}))

beforeEach(() => {
  state.owner = 'a'
  state.data.clear()
  state.request.mockReset()
  state.expired = false
})

const signal = new AbortController().signal
const reportId = crypto.randomUUID()
async function stage(payload = 'main', owner?: string) {
  const id = await stageCmReportDraft(payload, owner)
  return (await readCmReportDraftState(owner, id)).draft!
}

it('游客登录后确认归属，断网重试使用同一请求编号，成功仅移除当前报告', async () => {
  const original = await stage()
  const other = await stage('other', 'a')
  state.request.mockRejectedValueOnce(new Error('offline'))
  const failed = await archiveReport(original, 'SAVE_FULL', 'a', signal)
  expect(failed?.requestId).toBe(original.requestId)
  const pending = (await readCmReportDraftState('a', original.draftId)).draft!
  expect(pending.ownerId).toBe('a')
  expect((await readCmReportDraftState('b')).drafts).toHaveLength(0)
  state.request.mockResolvedValueOnce({ reportId, resultType: 'composition', alreadyImported: true })
  expect(await archiveReport(pending, 'SAVE_FULL', 'a', signal)).toMatchObject({ reportId })
  expect(state.request.mock.calls.map(([, options]) => options.body.requestId)).toEqual([original.requestId, original.requestId])
  expect((await readCmReportDraftState('a')).drafts).toEqual([other])
})

it('旧预览、过期报告或切换账号后不发起导入', async () => {
  const draft = await stage('main', 'a')
  await expect(archiveReport({ ...draft, requestId: 'stale' }, 'SAVE_FULL', 'a', signal)).rejects.toThrow('变更')
  state.owner = 'b'
  expect(await archiveReport(draft, 'SAVE_FULL', 'a', signal)).toBeUndefined()
  await expect(archiveReport(draft, 'SAVE_FULL', 'b', signal)).rejects.toThrow('变更')
  state.owner = 'a'
  state.expired = true
  await expect(archiveReport(draft, 'SAVE_FULL', 'a', signal)).rejects.toBeInstanceOf(CmReportDraftExpiredError)
  expect(state.request).not.toHaveBeenCalled()
  expect((await readCmReportDraftState('a')).drafts).toHaveLength(0)
})

it('另一账号登录后不展示迟到的导入结果，也不替旧账号移除待导入报告', async () => {
  const draft = await stage('main', 'a')
  state.request.mockImplementationOnce(async () => {
    state.owner = 'b'
    return { reportId, resultType: 'composition', alreadyImported: false }
  })
  expect(await archiveReport(draft, 'SAVE_FULL', 'a', signal)).toBeUndefined()
  expect((await readCmReportDraftState('a', draft.draftId)).draft).toEqual(draft)
})

it('服务端判定过期后清理该条，资料冲突与仅称重不允许完整保存', async () => {
  const draft = await stage('main', 'a')
  const weight = await stage('weight', 'a')
  expect(importOptions(new CmReportImportError(409, 'PROFILE_REVIEW_REQUIRED'), draft)).toMatchObject({ full: false, weight: true })
  expect(importOptions(undefined, weight)).toMatchObject({ full: false, weight: true })
  await expect(archiveReport(weight, 'SAVE_FULL', 'a', signal)).rejects.toThrow('只能保存体重')
  state.request.mockRejectedValueOnce(new ApiError(410, 'expired', { code: 'REPORT_CODE_EXPIRED' }))
  await expect(archiveReport(draft, 'SAVE_FULL', 'a', signal)).rejects.toBeInstanceOf(CmReportDraftExpiredError)
  expect((await readCmReportDraftState('a')).drafts).toEqual([weight])
})

it('只保存体重使用新请求编号，重试与前一次同模式的请求保持一致', async () => {
  const draft = await stage('main', 'a')
  state.request.mockRejectedValueOnce(new Error('offline'))
  const failed = await archiveReport(draft, 'SAVE_WEIGHT_ONLY', 'a', signal)
  const retry = (await readCmReportDraftState('a', draft.draftId)).draft!
  expect(retry.requestId).not.toBe(draft.requestId)
  expect(retry.requestId).toBe(failed?.requestId)
  state.request.mockResolvedValueOnce({ reportId, resultType: 'weight_only', alreadyImported: false })
  expect(await archiveReport(retry, 'SAVE_WEIGHT_ONLY', 'a', signal)).toMatchObject({ reportId, message: '体重已保存' })
  expect(state.request.mock.calls.map(([, options]) => options.body.requestId)).toEqual([retry.requestId, retry.requestId])
})
