import type { SportFields } from '../src/types'
import type { TrainingSettings } from './useMachineWorkout'

const keys = ['quick', 'target', 'power', 'scenic', 'program', 'interval', 'map'] as const
const names = ['快速开始', '设定目标', '功率训练', '风景视频', '程式模式', '间歇训练', '地图跑']
export function sportGoal(record: SportFields) {
  if (record.sportTypeCode !== 2 || !record.targetType || !record.targetValue) return undefined
  return record.targetValue + ' ' + ['km', 'min', 'kcal'][record.targetType - 1]
}

export function sportLabel(record: SportFields) {
  return record.sportTypeCode && names[record.sportTypeCode - 1]
}

// Only use the supported v1 mapping. Offline sessions use the same stable codes.
export function checkDictionary(data: { dictionaryVersion: number; items: { key: string; sportTypeCode: number }[] }) {
  return data?.dictionaryVersion === 1 && Array.isArray(data.items)
    && keys.every((key, index) => data.items.some(row => row.key === key && row.sportTypeCode === index + 1))
}

export function classify(settings: TrainingSettings): SportFields {
  if (settings.scenicUrl) return { sportTypeCode: 4 }
  if (settings.course) return { sportTypeCode: settings.course.kind === 'interval' ? 6 : 5 }
  if (settings.program) return {}
  if (settings.powerWatts) return { sportTypeCode: 3 }
  if (settings.calories) return { sportTypeCode: 2, targetType: 3, targetValue: settings.calories }
  if (settings.mode === 'distance') return { sportTypeCode: 2, targetType: 1, targetValue: settings.distance / 1000 }
  if (settings.mode === 'time') return { sportTypeCode: 2, targetType: 2, targetValue: settings.seconds / 60 }
  return { sportTypeCode: settings.mode === 'interval' ? 6 : 1 }
}
