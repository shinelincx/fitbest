import { expect, it } from 'vitest'
import { fixedPace, isCyclingMachine, powerReading } from '../native-app/powerTarget'

it('固定节奏提示只针对跑步机和楼梯机', () => {
  expect(fixedPace('treadmill')).toBe(true)
  expect(fixedPace('stair')).toBe(true)
  expect(fixedPace('spin')).toBe(false)
})

it('功率区间含边界，区分未上报和零，超时显示额外时间', () => {
  const read = (n?: number) => powerReading(150, n, 60, 63)
  expect(read()).toMatchObject({ amount: '—', label: '暂无功率' })
  expect(read(0)).toMatchObject({ amount: '0', label: '功率偏低' })
  expect([139, 140, 160, 161].map(n => read(n).label))
    .toEqual(['功率偏低', '目标区间', '目标区间', '功率偏高'])
  expect(read(150).clock).toBe('+00:03')
})

it('功率入口仅用于车类，未选择器械时隐藏', () => {
  const machines = ['spin', 'bike', 'upright', 'treadmill', 'elliptical', 'stair', 'rower', 'ski', undefined] as const
  expect(machines.filter(isCyclingMachine)).toEqual(['spin', 'bike', 'upright'])
})
