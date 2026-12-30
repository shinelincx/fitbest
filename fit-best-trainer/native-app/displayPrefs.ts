import { loadJSON, saveJSON } from '../src/utils/storage'

export type HeartRange = { low: number; high: number }
type StoredRange = HeartRange & { enabled?: boolean }
export type DisplayPrefs = { dark: boolean; hour12: boolean; voice: boolean }
const key = 'fitbest:display:v1'
export function readDisplay(): DisplayPrefs {
  const p = loadJSON<Partial<DisplayPrefs> | null>(key, null)
  return { dark: p?.dark === true, hour12: p?.hour12 === true, voice: p?.voice === true }
}
export function changeDisplay(patch: Partial<DisplayPrefs>) {
  const next = { ...readDisplay(), ...patch }
  saveJSON(key, next)
  const saved = loadJSON<DisplayPrefs | null>(key, null)
  if (!saved || saved.dark !== next.dark || saved.hour12 !== next.hour12 || saved.voice !== next.voice) throw Error('storage')
  return saved
}
export function clockLabel(date: Date, hour12 = readDisplay().hour12) {
  const h = date.getHours()
  const pad = (n: number) => String(n).padStart(2, '0')
  return (hour12 ? String(h % 12 || 12) : pad(h)) + ':' + pad(date.getMinutes()) + (hour12 ? h < 12 ? ' AM' : ' PM' : '')
}
export function validRange(value?: HeartRange | null): value is HeartRange {
  return !!value && Number.isInteger(value.low) && Number.isInteger(value.high) &&
    value.low > 0 && value.high <= 255 && value.low < value.high
}
const rangeKey = (owner: string) => 'fitbest:heart-range:' + owner
export function readRange(owner: string) {
  const range = loadJSON<StoredRange | null>(rangeKey(owner), null)
  return validRange(range) ? { low: range.low, high: range.high } : undefined
}
// Ranges written before the switch was added were always active.
export function readHeartAlert(owner: string): boolean {
  const range = loadJSON<StoredRange | null>(rangeKey(owner), null)
  return validRange(range) && range.enabled !== false
}
export function setHeartAlert(owner: string, enabled: boolean) {
  const range = readRange(owner)
  if (!range) {
    if (enabled) throw Error('range')
    return
  }
  saveRange(owner, range, enabled)
}
export function saveRange(owner: string, range: HeartRange | null, enabled = true) {
  if (range && !validRange(range)) throw Error('range')
  saveJSON(rangeKey(owner), range && { low: range.low, high: range.high, enabled })
  // A failed read must not be mistaken for a successfully cleared range.
  const saved = loadJSON<StoredRange | null | undefined>(rangeKey(owner), undefined)
  if (range ? saved?.low !== range.low || saved.high !== range.high || saved.enabled !== enabled : saved !== null) throw Error('storage')
}
export function heartDirection(range: HeartRange | undefined, bpm?: number) {
  if (!range || bpm === undefined || bpm <= 0 || !Number.isFinite(bpm)) return ''
  return bpm < range.low ? '↓' : bpm > range.high ? '↑' : ''
}
export function voiceCue(previous: string, current: string) {
  if (previous === current) return
  if (current === 'running') return previous === 'paused' ? 'resume' : 'start'
  if (current === 'paused' && previous === 'running') return 'paused'
  if (current === 'end' && (previous === 'running' || previous === 'paused')) return 'end'
}
