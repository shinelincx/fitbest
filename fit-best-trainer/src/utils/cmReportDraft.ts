import { KeychainAccess, SecureStorage } from '@aparajita/capacitor-secure-storage'
import { Capacitor } from '@capacitor/core'
import type { CmReportSaveMode } from '../api/cmReportImport'
import { hasFutureCmReportIssueTime, readCmReportPreview } from '../api/cmReportPreview'

export type CmReportDraft = Readonly<{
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
let browserDraft: CmReportDraft | undefined
let pendingOperation = Promise.resolve()

function decodeDraft(value: unknown): CmReportDraft {
  if (!value || typeof value !== 'object') throw new Error('体测报告暂存数据不可用')
  const { qrPayload, requestId, saveMode, ownerId } = value as Record<string, unknown>
  if (typeof qrPayload !== 'string' || !qrPayload || typeof requestId !== 'string' || !requestId
    || (saveMode !== 'SAVE_FULL' && saveMode !== 'SAVE_WEIGHT_ONLY')
    || (ownerId !== undefined && (typeof ownerId !== 'string' || !ownerId))) {
    throw new Error('体测报告暂存数据不可用')
  }
  return { qrPayload, requestId, saveMode, ...(ownerId === undefined ? {} : { ownerId }) }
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

async function readDraft(): Promise<CmReportDraft | undefined> {
  // SecureStorage's Web implementation uses localStorage. Keep browser drafts only in memory.
  if (platform() === 'web') return browserDraft && { ...browserDraft }
  try {
    const value = await SecureStorage.get(storageKey, false, false)
    return value === null ? undefined : decodeDraft(value)
  } catch {
    throw new Error('无法读取暂存的体测报告')
  }
}

async function removeDraft(): Promise<boolean> {
  if (platform() === 'web') {
    browserDraft = undefined
    return true
  }
  try {
    return await SecureStorage.remove(storageKey, false)
  } catch {
    throw new Error('无法清除暂存的体测报告')
  }
}

function isOutsideRetentionWindow(draft: CmReportDraft) {
  const preview = readCmReportPreview(draft.qrPayload)
  const now = Date.now()
  return !!preview && (now >= preview.expiresAt || hasFutureCmReportIssueTime(preview, now))
}

async function readDraftState(): Promise<{ draft: CmReportDraft | undefined; expired: boolean }> {
  const draft = await readDraft()
  if (!draft || !isOutsideRetentionWindow(draft)) return { draft, expired: false }
  await removeDraft()
  return { draft: undefined, expired: true }
}

/** Exposes an expiry result without returning the expired report payload. */
export function readCmReportDraftState() {
  return serialize(readDraftState)
}

/** Pass the last observed draft to replace or update it. With no expected draft, save only to an empty slot. */
export function saveCmReportDraft(draft: CmReportDraft, expected?: CmReportDraft): Promise<boolean> {
  return serialize(async () => {
    const { draft: current } = await readDraftState()
    const next = decodeDraft(draft)
    if (isOutsideRetentionWindow(next)) throw new CmReportDraftExpiredError()
    if (!sameDraft(current, expected)) return false
    if (platform() === 'web') {
      browserDraft = next
    } else {
      try {
        await SecureStorage.set(storageKey, { ...next }, false, false, KeychainAccess.whenUnlockedThisDeviceOnly)
      } catch {
        throw new Error('无法暂存体测报告')
      }
    }
    return true
  })
}

/** A late completion must not remove a report changed or replaced while its request was in flight. */
export function clearCmReportDraft(expected: CmReportDraft): Promise<boolean> {
  return serialize(async () => {
    const current = await readDraft()
    if (!sameDraft(current, expected)) return false
    return removeDraft()
  })
}

/** Explicit logout clears this owner's draft and a draft awaiting its first owner. */
export function clearCmReportDraftOnLogout(ownerId: string): Promise<boolean> {
  return serialize(async () => {
    const current = await readDraft()
    if (!current || (current.ownerId !== undefined && current.ownerId !== ownerId)) return false
    return removeDraft()
  })
}
