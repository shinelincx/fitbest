import { expect, it, vi } from 'vitest'
import { createInstance } from 'i18next'
import type { MachineSession, StrengthSession } from '../src/types'
import {
  initialRecordKey, isRaceRecord, matchesFilter, recordDateTime, recordDuration, recordKey, speedComparison, workoutTarget, type RecordItem,
} from '../native-app/recordDetails'
import { parseShareLink } from '../native-app/shareLink'
import { recordBluetoothName } from '../src/utils/recordBluetoothName'
import { summarizeTraining } from '../src/utils/trainingOverview'
import { summarizeStrength } from '../src/utils/strength'
import {
  buildShareData, buildStrengthShareData, buildWeeklyData, decodeShare, encodeShare, shareFragment,
} from '../src/utils/sharePayload'

vi.mock('../src/i18n', () => ({ default: { t: (text: string) => text } }))

const date = new Date(2026, 11, 21, 12)
const machine: MachineSession = {
  id: '共同/记录+1', date: date.toISOString(), machine: 'treadmill', mode: 'distance', durationSec: 600,
  distanceM: 1000, avgSpeed: 6, cadence: 86, power: 163, calories: 75, avgHr: 137,
  target: 1000, completed: true, machineSerialNo: 'sn-private', syncState: 'pending',
}
const strength: StrengthSession = summarizeStrength({
  id: machine.id, date: date.toISOString(), kind: 'strength', equipment: 'machine', exerciseId: 'press',
  exerciseName: '坐姿推胸', source: 'pin', completed: true, durationSec: 200,
  sets: [{ weight: 25, reps: 12, at: date.getTime(), romCm: 37, rpe: 5, tempoSec: 2.3 }],
})
const cardio = buildShareData(machine, {
  machineName: '跑步机', subtitle: '第 1 次 🏃', showHeartRate: false, avatar: 'private-avatar',
})
const lift = buildStrengthShareData(strength, { subtitle: '智能插销' })

it('记录卡片固定小时列，详情使用设备本地日期与分钟', () => {
  expect(recordDuration(0)).toBe('0:00:00')
  expect(recordDuration(386)).toBe('0:06:26')
  expect(recordDuration(3600)).toBe('1:00:00')
  expect(recordDateTime(new Date(2026, 1, 5, 1, 9, 40).toISOString())).toBe('2026.02.05 01:09')
})

it('速度对比仅使用截至本次训练的同型器械真实均速，排除验收、未来、零值和异常数据', () => {
  const past = { ...machine, id: 'previous', date: new Date(date.getTime() - 1000).toISOString(), avgSpeed: 7 }
  const other = { ...past, id: 'other', avgSpeed: 99 }
  const invalid: MachineSession[] = [
    { ...other, machine: 'rower' }, { ...other, a1Acceptance: true }, { ...other, avgSpeed: 0 },
    { ...other, avgSpeed: NaN }, { ...other, date: 'invalid' }, { ...other, date: new Date(date.getTime() + 1).toISOString() },
  ]
  expect(speedComparison(machine, [machine, past, ...invalid])).toEqual({ fastest: 7, recent: [past, machine] })
  expect(speedComparison(machine, [machine, ...invalid])).toBeUndefined()
  expect(speedComparison({ ...machine, a1Acceptance: true }, [past])).toBeUndefined()
  expect(speedComparison({ ...machine, avgSpeed: 0 }, [past])).toBeUndefined()
})

it('对比条按时间呈现最近七次，最快均速取全部可比历史', () => {
  const sessions = Array.from({ length: 12 }, (_, i) => ({ ...machine, id: String(i),
    date: new Date(date.getTime() - (i + 1) * 1000).toISOString(), avgSpeed: 5 + i,
  }))
  const comparison = speedComparison(machine, sessions)
  expect(comparison?.fastest).toBe(16)
  expect(comparison?.recent.map(item => item.id)).toEqual(['5', '4', '3', '2', '1', '0', machine.id])
  expect(speedComparison({ ...machine, avgSpeed: 20 }, sessions)?.fastest).toBe(20)
})

it('有氧、力量及两种赛事即使 ID 相同，详情和筛选也能区分训练来源', () => {
  const race = { uid: 'user', date: date.toISOString(), id: machine.id, distanceM: 1, durationSec: 8 }
  const { all } = summarizeTraining([machine], [strength], [{ ...race, app: 'hyrox' }, { ...race, app: 'btwe' }], date)
  const byKey = new Map(all.map(item => [recordKey(item), item]))
  expect(byKey.size).toBe(4)
  expect(byKey.get(initialRecordKey(machine.id)!)?.app).toBe('cardio')
  expect(byKey.get(initialRecordKey('strength:' + strength.id)!)?.app).toBe('strength')
  expect(isRaceRecord(byKey.get(initialRecordKey(machine.id)!))).toBe(false)
  for (const app of ['hyrox', 'btwe']) {
    const selected = byKey.get(initialRecordKey(app + ':' + machine.id)!)
    expect(isRaceRecord(selected)).toBe(true)
    expect(selected?.app).toBe(app)
  }
  const filtered = (key: Parameters<typeof matchesFilter>[1]) =>
    all.filter((item: RecordItem) => matchesFilter(item, key)).map(item => item.app)
  expect(filtered('race')).toEqual(['hyrox', 'btwe'])
  expect(filtered('treadmill')).toEqual(['cardio'])
  expect(filtered('rower')).toEqual([])
  expect(filtered('strength')).toEqual(['strength'])
})

it('目标单位与训练模式一致，缺失目标值时不虚构历史数据', async () => {
  const i18n = createInstance()
  await i18n.init({ lng: 'zh-CN', resources: {}, keySeparator: false })
  expect(workoutTarget(machine, i18n.t)).toBe('目标 1 km')
  expect(workoutTarget({ ...machine, mode: 'time', target: 300 }, i18n.t)).toBe('目标 05:00')
  expect(workoutTarget({ ...machine, mode: 'interval', target: 8 }, i18n.t)).toBe('8 组间歇')
  expect(workoutTarget({ ...machine, mode: 'time', target: undefined }, i18n.t)).toBe('')
})

it('Web 与原生的公开成绩卡共用 UTF-8 Base64URL 编码，仅分享指定字段', () => {
  const expected = Buffer.from(JSON.stringify(cardio), 'utf8').toString('base64url')
  expect(encodeShare(cardio)).toBe(expected)
  expect(shareFragment(cardio)).toBe(`#/s/${encodeURIComponent(machine.id)}?d=${expected}`)
  expect(decodeShare(expected)).toEqual(cardio)
  expect(JSON.stringify(cardio)).not.toMatch(/137|sn-private|private-avatar|syncState/)
  expect(buildShareData(machine, {
    machineName: '跑步机', subtitle: '跑步', nickname: ' 李明 ', showHeartRate: true,
  })).toMatchObject({ nickname: '李明', stats: expect.arrayContaining([expect.objectContaining({ value: '137 bpm' })]) })
  expect(decodeShare(encodeShare(lift))).toEqual(lift)
  expect(lift.sets).toStrictEqual([{ weight: 25, reps: 12, romCm: 37 }])
})

it('周报七天数据可独立读取，忽略上周和未来训练', () => {
  vi.useFakeTimers()
  try {
    vi.setSystemTime(date)
    const weekly = buildWeeklyData([
      { ...machine, date: new Date(2026, 11, 20, 12).toISOString() },
      machine,
      { ...machine, date: new Date(2026, 11, 22, 12).toISOString() },
    ], {})
    expect(weekly).toMatchObject({ count: 1, days: [10, 0, 0, 0, 0, 0, 0], durationSec: 600 })
    expect(decodeShare(encodeShare(weekly))).toEqual(weekly)
    expect(decodeShare(encodeShare({ ...weekly, days: [1, 2] }))).toBeNull()
  } finally {
    vi.useRealTimers()
  }
})

it('训练容量只显示一次单位，平均速度最多保留两位小数', () => {
  const heavy = buildStrengthShareData({ ...strength, volumeKg: 1250 }, { subtitle: '插销' })
  expect(heavy).toMatchObject({ metricValue: '1.25', metricUnit: '吨' })
  const longSpeed = buildShareData({ ...machine, avgSpeed: 7.123456789 }, {
    machineName: '跑步机', subtitle: '跑步', showHeartRate: false,
  })
  expect(longSpeed.stats[2].value).toBe('7.12 km/h')
})

it('原生可读取 Web 和 HD 的分享链接，拒绝错误域名、记录 ID 与内容不符的链接', () => {
  const fragment = shareFragment(cardio)
  const token = encodeShare(cardio)
  for (const base of ['https://cloud.thinkfiter.com/fitbest/', 'https://cloud.thinkfiter.com/fitbest/HD/']) {
    expect(parseShareLink(base + fragment)).toEqual({ id: machine.id, token })
    expect(parseShareLink(base + '#/s/other?d=' + token)).toBeUndefined()
  }
  expect(parseShareLink('fitbest://' + fragment.slice(2))).toEqual({ id: machine.id, token })
  expect(parseShareLink('https://example.com/fitbest/' + fragment)).toBeUndefined()
})

it('缺失、损坏和嵌套字段异常的成绩卡不能触发渲染', () => {
  for (const invalid of [null, undefined, 3, { ...cardio, id: '' }, { ...cardio, stats: [null] },
    { ...cardio, nickname: {} }, { ...lift, sets: [null] }, { ...lift, sets: [{ weight: -1, reps: 1 }] },
    { ...lift, exercise: {} }, { ...lift, v: 9 }]) {
    expect(decodeShare(Buffer.from(JSON.stringify(invalid) ?? '').toString('base64url'))).toBeNull()
  }
  expect(decodeShare(null)).toBeNull()
  expect(decodeShare(encodeShare(cardio) + '!')).toBeNull()
})

it('蓝牙名称不回退到地址、设备编号或空白值', () => {
  expect(recordBluetoothName('  FitBest\n Bike   02 ')).toBe('FitBest Bike 02')
  expect(recordBluetoothName('ble-device-1', 'ble-device-1')).toBeUndefined()
  for (const value of [null, undefined, '', '  ', 123, '01:A2:03:04:05:AA', '56210adb-ace0-43e0-8cf0-6c83bfb7377b']) {
    expect(recordBluetoothName(value)).toBeUndefined()
  }
})
