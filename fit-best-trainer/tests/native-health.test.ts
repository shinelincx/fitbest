import { expect, it } from 'vitest'
import { trainingWeekDetails, weeklyRings } from '../native-app/healthMetrics'
import type { RecordItem } from '../native-app/recordDetails'

const week = {
  weekly: { count: 5, durationSec: 3721, calories: 520, distanceM: 1000 },
  dayCounts: [2, 0, 1, 0, 2, 0, 0],
}

it('健康周环分别显示训练次数、去重日期数和分钟数，超额时只限制圆环进度', () => {
  const metrics = weeklyRings(week, { goalSessions: 4, goalMinutes: 100 })
  expect(metrics.map(item => item.value)).toEqual([5, 3, 62])
  expect(metrics.map(item => item.progress)).toEqual([1, 3 / 7, 0.62])
})

it('访客未设目标或清空目标时不显示虚构的训练目标进度', () => {
  for (const goals of [null, { goalSessions: 0, goalMinutes: 0 }]) {
    expect(weeklyRings(week, goals).map(item => item.progress)).toEqual([0, 3 / 7, 0])
  }
})

function event(monday: Date, offset: number, hour: number, units: number): RecordItem {
  const date = new Date(monday)
  date.setDate(date.getDate() + offset)
  date.setHours(hour, 35)
  return {
    app: 'hyrox', uid: 'owner', id: [offset, hour, units].join('-'), date: date.toISOString(),
    durationSec: units * 120, calories: units * 2, distanceM: units * 300,
  }
}

it.each([new Date(2026, 2, 2), new Date(2026, 9, 26), new Date(2026, 11, 28)])(
  '按设备本地周一归集七天，排除上周末和下周初的记录 %s', monday => {
    const days = trainingWeekDetails([
      event(monday, -1, 23, 2), event(monday, 0, 0, 2), event(monday, 0, 0, 3),
      event(monday, 0, 23, 1), event(monday, 6, 23, 4), event(monday, 7, 0, 4),
    ], monday)
    expect(days.map(day => day.date.getDay())).toEqual([1, 2, 3, 4, 5, 6, 0])
    expect(days.map(day => day.items.length)).toEqual([3, 0, 0, 0, 0, 0, 1])
    expect(days[0].metrics.map(item => item.value)).toEqual([12, 1800, 720])
    expect(days[0].metrics.map(item => item.progress)).toEqual([0.6, 0.6, 0.6])
    expect(days[0].metrics.map(item => item.hours[0])).toEqual([10, 1500, 600])
    expect(days[6].metrics.map(item => item.hours[23])).toEqual([8, 1200, 480])
  },
)

it('没有有效消耗和距离时各自保持空环，训练时长仍展示真实周占比', () => {
  const monday = new Date(2026, 11, 21)
  const session = { ...event(monday, 1, 10, 2), distanceM: -1, calories: NaN }
  const days = trainingWeekDetails([session, { ...session, date: 'invalid' }], monday)
  expect(days[1].metrics.map(item => item.value)).toEqual([0, 0, 240])
  expect(days[1].metrics.map(item => item.progress)).toEqual([0, 0, 1])
  expect(days[1].items).toEqual([session])
  expect(trainingWeekDetails([], monday).every(day => day.metrics.every(item => item.progress === 0))).toBe(true)
})
