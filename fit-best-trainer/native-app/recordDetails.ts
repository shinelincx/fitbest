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
  if (s.mode === 'free') return t('自由训练')
  if (!s.target) return ''
  if (s.mode === 'time') return t('目标 {{time}}', { time: formatTime(s.target) })
  if (s.mode === 'distance') return t('目标 {{distance}} km', { distance: s.target / 1000 })
  return t('{{count}} 组间歇', { count: s.target })
}
