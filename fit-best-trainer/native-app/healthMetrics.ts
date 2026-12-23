import type { Account } from '../src/utils/auth'
import type { summarizeTraining } from '../src/utils/trainingOverview'
import type { RecordItem } from './recordDetails'

type Week = Pick<ReturnType<typeof summarizeTraining>, 'weekly' | 'dayCounts'>
export const dailyFields = ['calories', 'distanceM', 'durationSec'] as const
export type DailyField = typeof dailyFields[number]

// 没有逐分钟采样数据。按训练开始时的本地日期和小时归集，与训练记录的日期一致。
export function trainingWeekDetails(records: RecordItem[], monday: Date) {
  const days = Array.from({ length: 7 }, (_, offset) => {
    const date = new Date(monday)
    date.setDate(date.getDate() + offset)
    return { date, items: [] as RecordItem[], metrics: dailyFields.map(key => ({
      key, value: 0, progress: 0, hours: Array<number>(24).fill(0),
    })) }
  })
  const end = new Date(monday)
  end.setDate(end.getDate() + 7)
  for (const record of records) {
    const date = new Date(record.date)
    if (!(date >= monday && date < end)) continue
    const day = days[(date.getDay() + 6) % 7]
    day.items.push(record)
    for (const metric of day.metrics) {
      const value = record[metric.key]
      if (!Number.isFinite(value) || value <= 0) continue
      metric.value += value
      metric.hours[date.getHours()] += value
    }
  }
  // 圆环显示实测周总量的每日占比，不为用户推算每日目标。
  for (const index of dailyFields.keys()) {
    const total = days.reduce((sum, day) => sum + day.metrics[index].value, 0)
    for (const { metrics } of days) metrics[index].progress = total ? metrics[index].value / total : 0
  }
  return days
}

// FitBest 的两个可配置目标按周统计。中环表示本周有训练的日期占比。
export function weeklyRings({ weekly, dayCounts }: Week, goals?: Pick<Account, 'goalSessions' | 'goalMinutes'> | null) {
  const days = dayCounts.filter(count => count > 0).length
  return [
    { label: '训练次数', value: weekly.count, target: goals?.goalSessions, unit: '次' },
    { label: '训练天数', value: days, target: dayCounts.length, unit: '天' },
    { label: '训练时长', value: Math.round(weekly.durationSec / 60), target: goals?.goalMinutes, unit: '分钟' },
  ].map(metric => ({
    ...metric,
    progress: metric.target && metric.target > 0 ? Math.min(1, metric.value / metric.target) : 0,
  }))
}
