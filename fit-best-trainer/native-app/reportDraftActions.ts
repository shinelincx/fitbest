import { hasAccessFor } from '../src/api/client'
import { CmReportImportError, importCmReport, type CmReportSaveMode } from '../src/api/cmReportImport'
import { readCmReportPreview } from '../src/api/cmReportPreview'
import { reportDraftStore } from '../src/platform/reportDraftStore'
import { isCloudAuthed } from '../src/utils/auth'
import {
  clearCmReportDraft, CmReportDraftExpiredError, readCmReportDraftState, saveCmReportDraft, type CmReportDraft,
} from '../src/utils/cmReportDraft'

export const expiredMessage = '体测报告码已失效，请在秤端重新出码。'

/** 重新读取后再提交，避免使用已被移除、切换账号或跨环境的旧预览。 */
export async function archiveReport(draft: CmReportDraft, mode: CmReportSaveMode, owner: string, signal: AbortSignal) {
  const valid = () => !signal.aborted && isCloudAuthed() && hasAccessFor(owner)
  if (!valid()) return
  const current = await readCmReportDraftState(owner, draft.draftId)
  if (!valid()) return
  if (current.expired) throw new CmReportDraftExpiredError()
  const saved = current.draft
  if (!saved || saved.qrPayload !== draft.qrPayload || saved.requestId !== draft.requestId ||
    saved.saveMode !== draft.saveMode || saved.ownerId !== draft.ownerId) {
    throw new Error('待导入的报告已变更，请返回后重新打开。')
  }
  if (mode === 'SAVE_FULL' && readCmReportPreview(saved.qrPayload)?.resultType !== 'composition') {
    throw new Error('这份报告只能保存体重。')
  }
  const prepared = {
    ...saved, ownerId: owner, saveMode: mode,
    requestId: saved.saveMode === mode ? saved.requestId : reportDraftStore.uuid(),
  }
  if (!await saveCmReportDraft(prepared, saved)) throw new Error('待导入的报告已变更，请返回后重新打开。')
  if (!valid()) return
  try {
    const result = await importCmReport(prepared, owner, signal)
    if (!valid()) return
    const cleared = await clearCmReportDraft(prepared).catch(() => false)
    if (!valid()) return
    return {
      reportId: result.reportId,
      message: !cleared ? '报告已保存，待导入记录暂未清理。' : result.alreadyImported
        ? '这份体测报告已保存' : result.resultType === 'weight_only' ? '体重已保存' : '体测报告已保存',
    }
  } catch (reason) {
    if (!valid()) return
    if (!(reason instanceof CmReportImportError)) throw reason
    if (reason.code === 'REPORT_CODE_EXPIRED' || (reason.status === 410 && reason.code !== 'REPORT_DELETED')) {
      await clearCmReportDraft(prepared).catch(() => false)
      throw new CmReportDraftExpiredError()
    }
    return { failure: reason, requestId: prepared.requestId }
  }
}

export function importOptions(error: CmReportImportError | undefined, draft: CmReportDraft) {
  const review = error?.code === 'PROFILE_REVIEW_REQUIRED'
  const incomplete = error?.status === 422 || error?.code === 'REPORT_DATA_INCOMPLETE'
  const blocked = error && !review && !incomplete && [400, 401, 403, 409, 410, 413].includes(error.status)
  return {
    full: !blocked && !review && !incomplete && readCmReportPreview(draft.qrPayload)?.resultType === 'composition',
    weight: !blocked && !(incomplete && draft.saveMode === 'SAVE_WEIGHT_ONLY'),
    message: review ? '测量时的资料与当前档案有差异。请修正资料后保存完整报告，或仅保存体重。'
      : incomplete ? '这份报告缺少所选保存方式需要的数据。'
        : error?.code === 'REPORT_DELETED' ? '这份体测记录已删除，请重新测量。'
          : error?.code === 'REPORT_ALREADY_CLAIMED' ? '这份报告已归档，请在秤端核对报告。'
            : error?.message,
  }
}
