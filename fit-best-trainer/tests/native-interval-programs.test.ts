import { expect, it } from 'vitest'
import { draftInterval, intervalSettings, isProgram, programDraft, programKey } from '../native-app/intervalPrograms'
import { MACHINE_MAP } from '../src/mock/data'
import { INTERVAL_PRESETS, intervalProgress } from '../src/utils/trainingGoals'

it('程序保存在不同用户及器械各自的命名空间', () => {
  expect(new Set([
    programKey('guest', 'spin'), programKey('guest', 'bike'), programKey('cloud:a', 'spin'), programKey('cloud:b', 'spin'),
  ]).size).toBe(4)
})

it('新程序使用现有预设，编辑保留同一编号并生成器械训练所需参数', () => {
  expect(draftInterval(programDraft())).toEqual(INTERVAL_PRESETS[0])
  const saved = { id: 'abc', name: '冲刺', interval: { work: 20, rest: 10, rounds: 8 } }
  const draft = programDraft(saved)
  expect(draft.id).toBe(saved.id)
  const interval = draftInterval({ ...draft, rounds: '12' })!
  expect(intervalProgress(0, interval).total).toBe(360)
  expect(intervalSettings('spin', interval)).toEqual({
    mode: 'interval', interval: { work: 20, rest: 10, rounds: 12 },
    seconds: MACHINE_MAP.spin.targetTimes[0], distance: MACHINE_MAP.spin.targetDistances[0],
  })
})

it('允许零休息，拒绝无效数字、零时长或超出记录接口上限的程序', () => {
  const draft = { name: '训练', work: '3600', rest: '0', rounds: '24' }
  expect(draftInterval(draft)).toEqual({ work: 3600, rest: 0, rounds: 24 })
  for (const changes of [{ work: '0' }, { work: '2.5' }, { rest: '1' }, { rest: '' }, { rest: '-1' }, { rounds: '0' }, { rounds: '1e3' }]) {
    expect(draftInterval({ ...draft, ...changes })).toBeUndefined()
  }
})

it('只加载名称、编号与间歇配置完整且有效的程序', () => {
  const saved = { id: 'a', name: '冲刺', interval: INTERVAL_PRESETS[0] }
  const list = [null, {}, { ...saved, name: ' ' }, { ...saved, id: null }, { ...saved, interval: { rounds: 2 } }, saved]
  expect(list.filter(isProgram)).toEqual([saved])
})
