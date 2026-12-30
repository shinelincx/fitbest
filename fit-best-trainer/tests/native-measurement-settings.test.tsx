import { localDateTime, hourCycle } from '../native-app/localDateTime'
import { time as reservationTime } from '../src/api/storeReservationModel'
import type { ComponentProps, ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { stageLabel } from '../native-app/course'
import { changeDisplay } from '../native-app/displayPrefs'
import { targetMetrics } from '../native-app/exploreCatalog'
import { goalOptions, goalSettings, parseCustomGoal } from '../native-app/goalTarget'
import { distanceLabel } from '../native-app/measurement'
import { recordDateTime, workoutTarget } from '../native-app/recordDetails'
import { PaletteContext, paletteFor } from '../native-app/appTheme'
import { RecordSheet, SheetOption } from '../native-app/RecordChart'
import { Radar, ReportChart } from '../native-app/ReportCharts'
import { YearRecords } from '../native-app/ReportYear'
import { reportMetrics } from '../native-app/reportMetrics'
import { readImperial, saveImperial } from '../native-app/workoutPreferences'
import type { MachineSession } from '../src/types'

const storage = vi.hoisted(() => new Map<string, string>())
vi.mock('../src/platform/localData', () => ({
  localData: { getItem: (key: string) => storage.get(key), setItem: (key: string, value: string) => storage.set(key, value) },
}))
vi.mock('../src/api/clientPlatform', () => ({ apiBase: '', fetchApi: vi.fn() }))
vi.mock('../native-app/session', () => ({ authenticatedOwner: () => 'tester' }))
vi.mock('../native-app/ProfileAwards', () => ({ Medal: () => null }))
vi.mock('../native-app/Records', () => ({ RecordDetail: () => null }))
vi.mock('../native-app/BottomSheet', () => ({
  BottomSheet: ({ children, style }: { children: (close: () => void) => ReactNode; style: { backgroundColor: string } }) =>
    <section data-color={style.backgroundColor}>{children(() => {})}</section>,
}))
vi.mock('../native-app/dailyGoalSettings', () => ({ readDailyGoals: vi.fn() }))
vi.mock('../src/i18n', () => ({ default: { t: (s: string) => s } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (s: string) => s }) }))
vi.mock('lucide-react-native/icons/check', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/arrow-left', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/chevron-down', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/chevron-right', () => ({ default: () => null }))
vi.mock('react-native-svg', () => ({ default: () => null, Circle: 'circle', Polygon: 'polygon', Line: 'line', Path: 'path' }))
vi.mock('react-native', () => {
  const wrap = ({ children }: { children: ReactNode }) => children
  return { View: wrap, Text: wrap, Pressable: wrap, ScrollView: wrap, StyleSheet: { create: (s: object) => s },
    useWindowDimensions: () => ({ width: 410, height: 900 }) }
})

beforeEach(() => storage.clear())

it('英制自定义距离按英里输入，目标仅在建课时换成整数米，时间和热量不变', () => {
  saveImperial(true)
  const imperial = readImperial()
  const options = goalOptions('bike', imperial)
  expect(options.distance).toContain(options.defaults.distance)
  expect(parseCustomGoal('distance', '1,25', imperial)).toBe(1.25)
  expect(parseCustomGoal('distance', '1400000', imperial)).toBeUndefined()
  const values = { distance: 1.25, time: 20, calories: 150 }
  expect(goalSettings('distance', values, imperial)).toMatchObject({ distance: 2012, seconds: 1200 })
  expect(goalSettings('calories', values, imperial)).toMatchObject({ calories: 150 })
  expect(distanceLabel(2012, imperial)).toBe('1.25 mi')
  expect(workoutTarget({ mode: 'distance', target: 2012 } as MachineSession, ((key: string) => key) as Parameters<typeof workoutTarget>[1])).toBe('目标 1.25 mi')
  saveImperial(false)
  expect(goalSettings('distance', values, readImperial()).distance).toBe(1250)
  expect(distanceLabel(1250, readImperial())).toBe('1.25 km')
})

it('课表速度、配速、剩余距离和视频目标随单位切换，划船的固定 500 米配速保留', () => {
  const stage = { by: 'distance' as const, target: 500, phase: 'work' }
  const label = (metric: string, min: number, max: number) =>
    stageLabel({ ...stage, intensity: { metric, min, max } }, s => s, 304.8, readImperial())
  const segment = { title: '热身', seconds: 60, speedKph: 16.09344, inclinePercent: 2 }
  expect(label('speed_kmh', 8, 16)).toBe('训练 · 305 m · 8–16 km/h')
  saveImperial(true)
  expect(label('speed_kmh', 8, 16)).toBe('训练 · 1000 ft · 5–9.9 mph')
  expect(label('pace_s_km', 300, 360)).toContain('482.8–579.4 s/mi')
  expect(label('pace_s_500m', 120, 150)).toContain('120–150 s/500m')
  expect(targetMetrics('treadmill', segment)).toEqual([
    { label: '速度', value: 10, unit: 'mph' }, { label: '坡度', value: 2, unit: '%' },
  ])
  expect(segment.speedKph).toBe(16.09344)
})

it('运动报告雷达图和周图同步换算，不改变统计原始值', () => {
  const now = new Date(2026, 5, 18, 13, 5)
  const current = reportMetrics([{ date: now.toISOString(), distanceM: 1609, durationSec: 60, mode: 'free' } as MachineSession], undefined, 'week', now)
  const props = { current, previous: reportMetrics([], undefined, 'week', now), color: 'red', loading: false }
  const render = () => renderToStaticMarkup(<><Radar {...props}/><ReportChart {...props} period="week"/></>)
  expect(render()).toContain('距离(km)1.61')
  expect(render()).toContain('1.61公里')
  saveImperial(true)
  expect(render()).toContain('距离(mi)1.00')
  expect(render()).toContain('1.00英里')
  expect(current.totals.distanceM).toBe(1609)
})

it('运动记录日期时间按本地 12 或 24 小时显示', () => {
  const local = new Date(2026, 5, 18, 13, 5).toISOString()
  expect(recordDateTime(local)).toBe('2026.06.18 13:05')
  expect(localDateTime(new Date(local), 'en-US')).toContain('13:05:00')
  expect(reservationTime('2026-06-18T00:05:00Z', 'UTC', hourCycle())).toContain('00:05')
  changeDisplay({ hour12: true })
  expect(recordDateTime(local)).toBe('2026.06.18 1:05 PM')
  expect(localDateTime(new Date(local), 'en-US')).toContain('1:05:00 PM')
  expect(reservationTime('2026-06-18T00:05:00Z', 'UTC', hourCycle())).toContain('12:05')
  expect(recordDateTime(new Date(2026, 5, 18, 0, 5).toISOString())).toBe('2026.06.18 12:05 AM')
})

it('深色模式的记录筛选弹层和年度报告使用当前主题，英制换算最长距离和成就门槛', () => {
  const now = new Date(2026, 5, 18, 13, 5)
  const current = reportMetrics([{ date: now.toISOString(), distanceM: 16093, durationSec: 600, mode: 'free' } as MachineSession], undefined, 'year', now)
  const overview = { time: now } as ComponentProps<typeof YearRecords>['overview']
  saveImperial(true)
  const dark = paletteFor(true)
  const html = renderToStaticMarkup(<PaletteContext.Provider value={dark}>
    <RecordSheet title="设备类型" onClose={vi.fn()}>{() => <SheetOption label="跑步机" checked />}</RecordSheet>
    <YearRecords current={current} overview={overview} loading={false} />
  </PaletteContext.Provider>)
  expect(html).toContain(dark.card)
  expect(html).toContain('跑步机')
  expect(html).toContain('10.00 英里')
  expect(html).toContain('10.0 英里/次')
  expect(html).toContain('6.21 英里')
  expect(html).not.toContain('公里')
})
