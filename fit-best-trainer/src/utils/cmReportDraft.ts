import { KeychainAccess, SecureStorage } from '@aparajita/capacitor-secure-storage'
import { Capacitor } from '@capacitor/core'
import { getHttpsApiOrigin } from '../api/client'
import type { CmReportSaveMode } from '../api/cmReportImport'
import { hasFutureCmReportIssueTime, readCmReportPreview } from '../api/cmReportPreview'

export type CmReportDraft = Readonly<{
  draftId: string
  origin: string
  qrPayload: string
  requestId: string
  saveMode: CmReportSaveMode
  ownerId?: string
}>

export class CmReportDraftExpiredError extends Error {
  constructor() {
    super('报告码已失效，请重新出码。')
    this.name = 'CmReportDraftExpiredError'
  }
}

const storageKey = 'fitbest.cm-report-draft.v1'
const collectionKey = 'fitbest.cm-report-drafts.v2'
let browserDrafts: CmReportDraft[] = []
const volatileDrafts = new Map<string, CmReportDraft>()
let pendingOperation = Promise.resolve()

function decodeDraft(value: unknown): CmReportDraft {
  if (!value || typeof value !== 'object') throw new Error('体测报告暂存数据不可用')
  const { qrPayload, requestId, saveMode, ownerId, draftId, origin } = value as Record<string, unknown>
  if (typeof qrPayload !== 'string' || !qrPayload || typeof requestId !== 'string' || !requestId
    || (saveMode !== 'SAVE_FULL' && saveMode !== 'SAVE_WEIGHT_ONLY')
    || (ownerId !== undefined && (typeof ownerId !== 'string' || !ownerId))) {
    throw new Error('体测报告暂存数据不可用')
  }
  return { draftId: typeof draftId === 'string' ? draftId : requestId, origin: typeof origin === 'string' ? origin : currentOrigin(), qrPayload, requestId, saveMode, ...(ownerId === undefined ? {} : { ownerId }) }
}

function sameDraft(left?: CmReportDraft, right?: CmReportDraft) {
  if (!left || !right) return left === right
  return left.requestId === right.requestId && left.qrPayload === right.qrPayload
    && left.saveMode === right.saveMode && left.ownerId === right.ownerId
}

function platform() {
  const name = Capacitor.getPlatform()
  if (name !== 'android' && name !== 'ios' && name !== 'web') throw new Error('当前设备不支持安全暂存')
  return name
}

function serialize<T>(operation: () => Promise<T>): Promise<T> {
  const result = pendingOperation.then(operation)
  pendingOperation = result.then(() => undefined, () => undefined)
  return result
}


function currentOrigin() {
  return getHttpsApiOrigin() ?? window.location.origin
}

async function writeDrafts(drafts: CmReportDraft[]) {
  if (platform() === 'web') browserDrafts = drafts
  else await SecureStorage.set(collectionKey, drafts, false, false, KeychainAccess.whenUnlockedThisDeviceOnly)
}

async function readDrafts(): Promise<CmReportDraft[]> {
  if (platform() === 'web') return browserDrafts
  const stored = await SecureStorage.get(collectionKey, false, false)
  if (Array.isArray(stored)) return stored.map(decodeDraft)
  if (stored !== null) throw new Error('体测报告暂存数据不可用')
  const legacy = await SecureStorage.get(storageKey, false, false)
  if (legacy === null) return []
  const drafts = [decodeDraft(legacy)]
  await writeDrafts(drafts)
  await SecureStorage.remove(storageKey, false).catch(() => false)
  return drafts
}

function expired(draft: CmReportDraft) {
  const preview = readCmReportPreview(draft.qrPayload)
  const now = Date.now()
  return !preview || now >= preview.expiresAt || hasFutureCmReportIssueTime(preview, now)
}

function visible(draft: CmReportDraft, ownerId?: string) {
  return draft.origin === currentOrigin() && (!draft.ownerId || draft.ownerId === ownerId)
}

export function readCmReportDraftState(ownerId?: string, draftId?: string) {
  return serialize(async () => {
    let stored: CmReportDraft[]
    try {
      stored = await readDrafts()
    } catch (error) {
      if (!draftId || !volatileDrafts.has(draftId)) throw error
      stored = []
    }
    const all = new Map(stored.map(draft => [draft.draftId, draft]))
    for (const [id, draft] of volatileDrafts) all.set(id, draft)
    const selected = draftId ? all.get(draftId) : undefined
    const drafts = [...all.values()].filter(draft => visible(draft, ownerId) && !expired(draft))
    const retained = stored.filter(draft => !expired(draft))
    if (retained.length !== stored.length) await writeDrafts(retained).catch(() => undefined)
    for (const [id, draft] of volatileDrafts) if (expired(draft)) volatileDrafts.delete(id)
    return {
      drafts,
      draft: drafts.find(draft => draft.draftId === draftId),
      expired: Boolean(selected && visible(selected, ownerId) && expired(selected)),
      temporary: Boolean(draftId && volatileDrafts.has(draftId)),
    }
  })
}

export function stageCmReportDraft(qrPayload: string, ownerId?: string) {
  return serialize(async () => {
    const next: CmReportDraft = {
      draftId: crypto.randomUUID(), requestId: crypto.randomUUID(),
      origin: currentOrigin(), qrPayload, ownerId, saveMode: 'SAVE_FULL',
    }
    if (expired(next)) throw new CmReportDraftExpiredError()
    try {
      const stored = await readDrafts()
      const existing = stored.find(draft => visible(draft, ownerId) && draft.qrPayload === qrPayload)
      if (existing) return existing.draftId
      await writeDrafts([next, ...stored.filter(draft => !expired(draft))])
    } catch {
      const existing = [...volatileDrafts.values()].find(draft => visible(draft, ownerId) && draft.qrPayload === qrPayload)
      if (existing) return existing.draftId
      volatileDrafts.set(next.draftId, next)
    }
    return next.draftId
  })
}

export function saveCmReportDraft(next: CmReportDraft, expected: CmReportDraft): Promise<boolean> {
  return serialize(async () => {
    if (expired(next)) throw new CmReportDraftExpiredError()
    const temporary = volatileDrafts.get(expected.draftId)
    const stored = await readDrafts().catch(error => {
      if (!temporary) throw error
      return null
    })
    if (!sameDraft(temporary ?? stored?.find(draft => draft.draftId === expected.draftId), expected)) return false
    try {
      if (!stored) throw new Error('无法读取暂存的体测报告')
      await writeDrafts([next, ...stored.filter(draft => draft.draftId !== expected.draftId)])
      volatileDrafts.delete(expected.draftId)
    } catch (error) {
      if (!temporary) throw error
      volatileDrafts.set(next.draftId, next)
    }
    return true
  })
}

export function clearCmReportDraft(expected: CmReportDraft): Promise<boolean> {
  return serialize(async () => {
    const temporary = volatileDrafts.get(expected.draftId)
    if (temporary) return sameDraft(temporary, expected) && volatileDrafts.delete(expected.draftId)
    const stored = await readDrafts()
    if (!sameDraft(stored.find(draft => draft.draftId === expected.draftId), expected)) return false
    await writeDrafts(stored.filter(draft => draft.draftId !== expected.draftId))
    return true
  })
}

export function clearCmReportDraftOnLogout(ownerId: string): Promise<boolean> {
  return serialize(async () => {
    for (const [id, draft] of volatileDrafts) if (!draft.ownerId || draft.ownerId === ownerId) volatileDrafts.delete(id)
    const stored = await readDrafts()
    const retained = stored.filter(draft => draft.ownerId && draft.ownerId !== ownerId)
    if (retained.length === stored.length) return false
    await writeDrafts(retained)
    return true
  })
}