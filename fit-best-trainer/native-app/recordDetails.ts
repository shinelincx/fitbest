import { distanceLabel } from './measurement'
import { readImperial } from './workoutPreferences'
import { clockLabel } from './displayPrefs'
import type { TFunction } from 'i18next'
import type { MachineSession, MachineType } from '../src/types'
import { formatTime } from '../src/utils/format'
import type { summarizeTraining } from '../src/utils/trainingOverview'

export type RecordItem = ReturnType<typeof summarizeTraining>['all'][number]
export type RaceRecord = Extract<RecordItem, { app: 'hyrox' | 'btwe' }>
export type RecordFilter = 'all' | 'strength' | 'race' | MachineType

export function isRaceRecord(record?: RecordItem): record is RaceRecord {
  return record?.app === 'hyrox' || record?.app === 'btwe'
}

export function recordKey(item: RecordItem) {
  return `${item.app}:${item.id}`
}

export function recordDuration(seconds: number) {
  const time = formatTime(seconds)
  return seconds < 3600 ? '0:' + time : time
}

const two = (value: number) => String(value).padStart(2, '0')
export function recordDate(date: Date) {
  return `${date.getFullYear()}.${two(date.getMonth() + 1)}.${two(date.getDate())}`
}

export function recordDateTime(iso: string) {
  const date = new Date(iso)
  return `${recordDate(date)} ${clockLabel(date)}`
}

// FitBest stores one average per session. Compare actual sessions without inventing
// a peak speed or interpolating a time series within a workout.
export function speedComparison(session: MachineSession, history: readonly MachineSession[]) {
  const when = Date.parse(session.date)
  const valid = (item: MachineSession) => !item.a1Acceptance && item.machine === session.machine
    && Number.isFinite(item.avgSpeed) && item.avgSpeed > 0
  if (!valid(session) || !Number.isFinite(when)) return
  const previous = history.filter(item => item.id !== session.id && valid(item) && Date.parse(item.date) < when)
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date))
  if (!previous.length) return
  return {
    fastest: previous.reduce((best, item) => Math.max(best, item.avgSpeed), session.avgSpeed),
    recent: [...previous.slice(-6), session],
  }
}

// 旧版器械入口只传原始 ID。列表键始终带来源，避免同名的力量或赛事记录串到器械页。
export function initialRecordKey(id?: string) {
  if (!id) return undefined
  return /^(cardio|strength|hyrox|btwe):/.test(id) ? id : `cardio:${id}`
}

export function matchesFilter(record: RecordItem, filter: RecordFilter) {
  if (filter === 'all') return true
  if (filter === 'strength') return record.app === 'strength'
  if (filter === 'race') return isRaceRecord(record)
  return record.app === 'cardio' && record.machine === filter
}

export function workoutTarget(s: MachineSession, t: TFunction) {
  // The structured target is in km, minutes or kcal. Older distance targets are in metres.
  if (s.sportTypeCode === 2 && s.targetValue && s.targetValue > 0 && Number.isFinite(s.targetValue)) {
    const goal = t('目标') + ' '
    if (s.targetType === 1) return goal + distanceLabel(Math.round(s.targetValue * 1000), readImperial())
    if (s.targetType === 2) return goal + Number(s.targetValue.toFixed(2)) + ' ' + t('分钟').trim()
    if (s.targetType === 3) return goal + s.targetValue + ' ' + t('千卡').trim()
  }
  if (s.mode === 'free') return t('自由训练')
  if (!s.target) return ''
  if (s.mode === 'time') return t('目标 {{time}}', { time: formatTime(s.target) })
  if (s.mode === 'distance') return readImperial() ? t('目标') + ' ' + distanceLabel(s.target, true) : t('目标 {{distance}} km', { distance: s.target / 1000 })
  return t('{{count}} 组间歇', { count: s.target })
}
