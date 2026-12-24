import type { MachineSession, MachineType } from '../src/types'
import { startOfWeek } from '../src/utils/stats'
import { activityValue } from './dailyGoalPreview'

export type ReportPeriod = 'week' | 'month' | 'year'

// All boundaries are local calendar dates. Moving by 24 hours breaks weeks across DST.
export function reportStart(period: ReportPeriod, date: Date, offset = 0) {
  const year = date.getFullYear()
  if (period === 'year') return new Date(year + offset, 0, 1)
  if (period === 'month') return new Date(year, date.getMonth() + offset, 1)
  const monday = startOfWeek(date)
  monday.setDate(monday.getDate() + offset * 7)
  return monday
}

function emptyTotals() {
  return { distanceM: 0, durationSec: 0, calories: 0, count: 0, days: 0 }
}

export type ReportMetric = keyof ReturnType<typeof emptyTotals>

// The caller passes the current owner's counted machine sessions from useSportOverview.
export function reportMetrics(records: readonly MachineSession[], machine: MachineType | undefined,
  period: ReportPeriod, date: Date) {
  const start = reportStart(period, date)
  const end = reportStart(period, date, 1)
  const size = period === 'week' ? 7 : period === 'year' ? 12 : new Date(end.getTime() - 1).getDate()
  const bins = Array.from({ length: size }, () => ({
    ...emptyTotals(), steps: undefined as number | undefined, hasCalories: false,
  }))
  const totals = emptyTotals()
  const active = new Set<string>()
  const sessions: MachineSession[] = []
  const modes = { free: 0, interval: 0, goal: 0 }
  for (const entry of records) {
    if (entry.machine !== machine || entry.a1Acceptance) continue
    const when = new Date(entry.date)
    if (!(when >= start && when < end)) continue
    sessions.push(entry)
    const key = when.toDateString()
    const index = period === 'year' ? when.getMonth() : period === 'month' ? when.getDate() - 1 : (when.getDay() + 6) % 7
    const bin = bins[index]
    const steps = activityValue(entry, 'steps')
    if (steps !== undefined) bin.steps = (bin.steps ?? 0) + steps
    const calories = activityValue(entry, 'calories')
    if (calories !== undefined) bin.hasCalories = true
    for (const row of [totals, bin]) {
      if (!active.has(key)) row.days++
      row.count++
      row.calories += calories ?? 0
      for (const field of ['distanceM', 'durationSec'] as const) {
        if (Number.isFinite(entry[field]) && entry[field] > 0) row[field] += entry[field]
      }
    }
    active.add(key)
    if (entry.mode === 'distance' || entry.mode === 'time') modes.goal++
    else if (entry.mode === 'free' || entry.mode === 'interval') modes[entry.mode]++
  }
  return { totals, bins, modes, start, sessions, hasCalories: !totals.count || bins.some(day => day.hasCalories) }
}
