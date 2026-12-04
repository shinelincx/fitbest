import { ApiError, getHttpsApiOrigin, request } from './client'

const reportPrefix = 'FB-CM-REPORT:'
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const p256Envelope = /^FB-CM-REPORT:v1\.[0-9a-f]{64}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/
const viewType = 'fitbest.cm-report-view'
const viewMarker = /"type"\s*:\s*"fitbest\.cm-report-view"/
const maxQrLength = 2800

function isReportId(value: unknown): value is string {
  return typeof value === 'string' && value.length === 36 && uuid.test(value)
}

type CmReportQr =
  | { kind: 'unrecognized' }
  | { kind: 'unsupported' }
  | { kind: 'unsupported-p256' }
  | { kind: 'invalid' }
  | { kind: 'report'; qrPayload: string }

export function parseCmReportQr(raw: string): CmReportQr {
  if (!raw.startsWith(reportPrefix)) return { kind: 'unrecognized' }

  const versionEnd = raw.indexOf('.', reportPrefix.length)
  const version = raw.slice(reportPrefix.length, versionEnd)
  if (versionEnd < 0 || !/^v[0-9]+$/.test(version) || !raw.slice(versionEnd + 1).trim() || raw.length > maxQrLength) {
    return { kind: 'invalid' }
  }
  if (version !== 'v1') return { kind: 'unsupported' }
  if (raw.split('.').length === 4) {
    return raw.length <= 1200 && p256Envelope.exec(raw)?.[0] === raw
      ? { kind: 'unsupported-p256' } : { kind: 'invalid' }
  }

  // 验签使用原始载荷。
  return { kind: 'report', qrPayload: raw }
}

type CmReportViewQr =
  | { kind: 'unrecognized' }
  | { kind: 'invalid' }
  | { kind: 'wrong-audience' }
  | { kind: 'view'; reportId: string }

export function parseCmReportViewQr(raw: string): CmReportViewQr {
  if (!raw.trimStart().startsWith('{')) return { kind: 'unrecognized' }
  let body: Record<string, unknown> | undefined
  try {
    if (raw.length <= maxQrLength) body = record(JSON.parse(raw))
  } catch {
    // 只有明确标记为体测查看码的 JSON 才归入格式错误。
  }
  if (!body) return { kind: viewMarker.test(raw.slice(0, maxQrLength)) ? 'invalid' : 'unrecognized' }
  if (body.type !== viewType) return { kind: 'unrecognized' }

  const { audience, reportId } = body
  if (body.version !== 1 || !isReportId(reportId) || typeof audience !== 'string') {
    return { kind: 'invalid' }
  }
  try {
    const url = new URL(audience)
    if (url.protocol !== 'https:' || url.origin !== audience) return { kind: 'invalid' }
  } catch {
    return { kind: 'invalid' }
  }
  return audience === getHttpsApiOrigin() ? { kind: 'view', reportId } : { kind: 'wrong-audience' }
}

export type CmReportSaveMode = 'SAVE_FULL' | 'SAVE_WEIGHT_ONLY'

export type CmReportConflict = {
  field: 'heightCm' | 'ageAtMeasurement' | 'sex'
  measurementValue: string | number | null
  profileValue: string | number | null
  reason: string
}

type ImportInput = {
  qrPayload: string
  saveMode: CmReportSaveMode
  requestId: string
}

type ImportResult = {
  reportId: string
  resultType: 'composition' | 'weight_only'
  alreadyImported: boolean
}

const fallbackMessages: Record<number, string> = {
  0: '网络异常，请联网后重试。',
  400: '报告码格式无效，请重新扫码。',
  401: '请重新登录后继续导入。',
  403: '这份报告暂不可导入。',
  404: '体测报告导入服务尚未开通。',
  409: '这份报告暂无法保存。',
  410: '报告码已失效，请重新出码。',
  422: '体测报告数据不完整。',
}

export class CmReportImportError extends Error {
  status: number
  code?: string
  conflicts: CmReportConflict[]

  constructor(status: number, code?: string, conflicts: CmReportConflict[] = []) {
    super(fallbackMessages[status] ?? '暂时无法保存体测报告，请稍后重试。')
    this.name = 'CmReportImportError'
    this.status = status
    this.code = code
    this.conflicts = conflicts
  }
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : undefined
}

function conflictValue(value: unknown): value is CmReportConflict['measurementValue'] {
  return value === null || typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))
}

function isConflict(value: unknown): value is CmReportConflict {
  const item = record(value)
  return !!item
    && (item.field === 'heightCm' || item.field === 'ageAtMeasurement' || item.field === 'sex')
    && conflictValue(item.measurementValue)
    && conflictValue(item.profileValue)
    && typeof item.reason === 'string'
}

export async function importCmReport(input: ImportInput, userId: string, signal?: AbortSignal): Promise<ImportResult> {
  let raw: unknown
  try {
    raw = await request('/me/body-measurements/import', {
      method: 'POST',
      body: { qrPayload: input.qrPayload, saveMode: input.saveMode, requestId: input.requestId },
      userId,
      signal,
      includeErrorDetails: true,
    })
  } catch (error) {
    signal?.throwIfAborted()
    if (error instanceof ApiError) {
      const details = record(error.details)
      const code = typeof details?.code === 'string' ? details.code : undefined
      const conflicts = error.code === 409 && code === 'PROFILE_REVIEW_REQUIRED' && Array.isArray(details?.conflicts)
        ? details.conflicts.filter(isConflict)
        : []
      throw new CmReportImportError(error.code, code, conflicts)
    }
    if (error instanceof SyntaxError) throw new CmReportImportError(502, 'INVALID_IMPORT_RESPONSE')
    throw new CmReportImportError(0)
  }
  signal?.throwIfAborted()
  const result = record(raw)
  if (!result || !isReportId(result.reportId)
    || (result.resultType !== 'composition' && result.resultType !== 'weight_only')
    || typeof result.alreadyImported !== 'boolean') {
    throw new CmReportImportError(502, 'INVALID_IMPORT_RESPONSE')
  }
  return { reportId: result.reportId, resultType: result.resultType, alreadyImported: result.alreadyImported }
}
