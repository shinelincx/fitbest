import type { Account, ProfilePatch } from '../src/utils/auth'
import { bodyNumbers } from '../src/utils/profileNumbers'

export const identityFields = {
  avatar: '头像', nickname: '昵称', age: '年龄', gender: '性别', birthDate: '生日', heightCm: '身高', weightKg: '体重',
} as const
export type IdentityField = keyof typeof identityFields
export const genderLabels = { male: '男', female: '女', other: '保密' } as const

export function birthdayValue(value: string) {
  return value ? new Date(value + 'T12:00:00') : new Date(2000, 0, 1)
}

export function localBirthday(date: Date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(part => String(part).padStart(2, '0')).join('-')
}

// /me uses the Shanghai calendar date for birth dates. Keep the native picker on the same day.
export function profileToday() {
  const now = new Date(Date.now() + 8 * 3600_000)
  return new Date(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 12)
}

function beforeBirthday(account: Account, today: Date) {
  return account.birthDate && account.birthDate.slice(5) > localBirthday(today).slice(5) ? 1 : 0
}

export function profileAge(account: Account, today: Date): number | undefined {
  const year = account.birthDate ? Number(account.birthDate.slice(0, 4)) : account.birthYear
  if (!year || year < 1900 || year > today.getFullYear()) return
  return today.getFullYear() - year - beforeBirthday(account, today)
}

// Only submit the edited field. Sending an unchanged weight would update its entry time.
export function identityChange(account: Account, field: IdentityField, draft: string, today: Date):
  { patch?: ProfilePatch; error?: string; range?: string } {
  const value = draft.trim()
  if (field === 'age') {
    const age = Number(value)
    if (age === profileAge(account, today) && value) return {}
    if (!Number.isInteger(age) || age < 8 || age > 80) return { error: '年龄', range: ' · 8–80' }
    const year = today.getFullYear() - age - beforeBirthday(account, today)
    if (!account.birthDate) return { patch: { birthYear: year } }
    // A birthYear-only update clears an existing full birthday on the server.
    const birthDate = String(year) + account.birthDate.slice(4)
    if (localBirthday(birthdayValue(birthDate)) !== birthDate) return { error: '请确认新的出生日期' }
    return { patch: { birthDate } }
  }
  if (value === String(account[field] ?? '')) return {}
  if (field === 'nickname') {
    return !value || value.length > 20 ? { error: '昵称长度为 1 至 20 位' } : { patch: { nickname: value } }
  }
  if (field === 'avatar') return value ? { patch: { avatar: value } } : { error: '图片处理失败' }
  if (!value) return { patch: { clear: [field] } }
  if (field === 'gender') {
    return value === 'male' || value === 'female' || value === 'other'
      ? { patch: { gender: value } } : { error: '保存失败，请重试' }
  }
  if (field === 'birthDate') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '1900-01-01' || value > localBirthday(today)
      || localBirthday(birthdayValue(value)) !== value) return { error: '请填写有效的出生日期' }
    return { patch: { birthDate: value } }
  }
  const rule = bodyNumbers.find(item => item.id === field)!
  const raw = value.normalize('NFKC').replace(',', '.')
  const number = Number(raw)
  if (!/^\d+(?:\.\d)?$/.test(raw) || number < rule.min || number > rule.max) {
    return { error: rule.label, range: ' · ' + rule.min + '–' + rule.max }
  }
  return number === account[field] ? {} : { patch: { [field]: number } }
}

type BodyField = 'heightCm' | 'weightKg'
const metricPerUnit = { heightCm: 30.48, weightKg: 0.45359237 } as const

// Keep profile changes in cm and kg. Only convert at the picker and label boundaries.
export function profileUnitValue(field: BodyField, metric: number, imperial: boolean) {
  if (imperial) return (metric / metricPerUnit[field]).toFixed(1)
  return field === 'weightKg' ? metric.toFixed(1) : String(metric)
}

export function profileMetricValue(field: BodyField, display: number, imperial: boolean) {
  const value = imperial ? display * metricPerUnit[field] : display
  const rule = bodyNumbers.find(item => item.id === field)!
  return Math.min(rule.max, Math.max(rule.min, Math.round(value * 10) / 10))
}
