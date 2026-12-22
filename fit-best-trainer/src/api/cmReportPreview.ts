import { fromByteArray, toByteArray } from 'base64-js'

export type CmReportPreview = {
  resultType: 'composition' | 'weight_only'
  measuredAt: number
  measurementLocalDate: string
  issuedAt: number
  expiresAt: number
  weightKg: number
  sex?: 0 | 1
  ageAtMeasurement?: number
  heightCm?: number
  metrics: {
    bmi?: number
    fat?: number
    muscleKg?: number
    heartRate?: number
  }
}

const maxQrLength = 2800
const v1Envelope = /^FB-CM-REPORT:v1\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{86})$/
const hourMs = 3_600_000
const dayMs = 24 * hourMs
const maxInstant = 253402300799999
const allowedClockSkewMs = 5 * 60_000

export function hasFutureCmReportIssueTime(preview: CmReportPreview, now: number) {
  return preview.issuedAt > now + allowedClockSkewMs
}

function decodeSegment(segment: string) {
  const base64 = segment.replace(/-/g, '+').replace(/_/g, '/')
  const bytes = toByteArray(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))
  return fromByteArray(bytes).replace(/=+$/, '') === base64 ? bytes : null
}

function asObject(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
}

function inRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && value >= min && value <= max
}

function integerInRange(value: unknown, min: number, max: number): value is number {
  return inRange(value, min, max) && Number.isInteger(value)
}

function validLocalDate(value: unknown, measuredAt: number): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const timestamp = Date.parse(value)
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== value) return false
  const day = timestamp / dayMs
  return day >= Math.floor((measuredAt - 12 * hourMs) / dayMs)
    && day <= Math.floor((measuredAt + 14 * hourMs) / dayMs)
}

/** 仅预览待核验的扫码数据。提交仍使用原码，由服务端验签和决定是否归档。 */
export function readCmReportPreview(qrPayload: string): CmReportPreview | null {
  if (qrPayload.length > maxQrLength) return null
  const envelope = v1Envelope.exec(qrPayload)
  if (!envelope || envelope[0] !== qrPayload) return null
  let decoded: unknown
  try {
    const payload = decodeSegment(envelope[1])
    if (!payload || decodeSegment(envelope[2])?.length !== 64) return null
    const encoded = Array.from(payload, byte => '%' + byte.toString(16).padStart(2, '0')).join('')
    decoded = JSON.parse(decodeURIComponent(encoded))
  } catch {
    return null
  }

  const body = asObject(decoded)
  if (!body || body.kind !== 'CM_REPORT' || body.version !== 1
    || (body.sourceRole !== 'GUEST' && body.sourceRole !== 'LOCAL_PROFILE')
    || (body.resultType !== 'composition' && body.resultType !== 'weight_only')) return null

  const { measuredAt, measurementLocalDate, weightKg, issuedAt, expiresAt } = body
  if (!integerInRange(measuredAt, 1, maxInstant) || !validLocalDate(measurementLocalDate, measuredAt)
    || !integerInRange(issuedAt, measuredAt, maxInstant) || !integerInRange(expiresAt, issuedAt + 1, maxInstant)
    || expiresAt - issuedAt > 7 * dayMs || !inRange(weightKg, Number.MIN_VALUE, 500)) return null

  const { sex, ageAtMeasurement, heightCm } = body
  if (sex !== undefined && sex !== 0 && sex !== 1
    || ageAtMeasurement !== undefined && !integerInRange(ageAtMeasurement, 10, 99)
    || heightCm !== undefined && !integerInRange(heightCm, 90, 220)) return null

  const metrics = asObject(body.metrics)
  return {
    resultType: body.resultType,
    measuredAt,
    measurementLocalDate,
    issuedAt,
    expiresAt,
    weightKg,
    sex: sex === 0 || sex === 1 ? sex : undefined,
    ageAtMeasurement: integerInRange(ageAtMeasurement, 10, 99) ? ageAtMeasurement : undefined,
    heightCm: integerInRange(heightCm, 90, 220) ? heightCm : undefined,
    metrics: {
      bmi: inRange(metrics?.bmi, 0, 200) ? metrics.bmi : undefined,
      fat: inRange(metrics?.fat, 0, 100) ? metrics.fat : undefined,
      muscleKg: inRange(metrics?.muscleKg, 0, 500) ? metrics.muscleKg : undefined,
      heartRate: integerInRange(metrics?.heartRate, 1, 300) ? metrics.heartRate : undefined,
    },
  }
}
