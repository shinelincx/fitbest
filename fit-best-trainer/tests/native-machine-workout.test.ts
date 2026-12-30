import { act, createElement, useLayoutEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { DeviceMetrics } from '../src/ble/ftms'
import { useMachineWorkout, type TrainingSettings } from '../native-app/useMachineWorkout'

const mocks = vi.hoisted(() => ({
  startDevice: vi.fn(), stopDevice: vi.fn(), setTreadmillTargets: vi.fn(), save: vi.fn(), alert: vi.fn(),
  bike: { connected: true, deviceId: 'bike-1', metrics: {} as DeviceMetrics },
  owner: { userId: 'user-1', cloud: true },
}))
vi.mock('expo-crypto', () => ({ randomUUID: () => 'workout-1' }))
vi.mock('react-native', () => ({
  Alert: { alert: mocks.alert },
  AppState: { currentState: 'active', addEventListener: () => ({ remove: () => {} }) },
}))
vi.mock('../src/i18n', () => ({ default: { t: (key: string) => key } }))
vi.mock('../src/utils/auth', () => ({ isCloudAuthed: () => true }))
vi.mock('../src/api', () => ({ getMachineSessionOwner: () => mocks.owner, saveSession: mocks.save }))
vi.mock('../src/context/DeviceContext', () => ({
  useDevices: () => ({
    devices: { spin: mocks.bike, treadmill: mocks.bike }, startDevice: mocks.startDevice, stopDevice: mocks.stopDevice,
    setTreadmillTargets: mocks.setTreadmillTargets,
  }),
}))

let testCourse: TrainingSettings['course']
let machine: 'spin' | 'treadmill'
let root: Root
let workout: ReturnType<typeof useMachineWorkout>
const settings: TrainingSettings = {
  mode: 'free', distance: 100, seconds: 30, interval: { work: 30, rest: 30, rounds: 8 },
}
function Probe({ expired, mode }: { expired: boolean; mode: TrainingSettings['mode'] }) {
  const current = useMachineWorkout(machine, { ...settings, mode, course: testCourse }, expired)
  useLayoutEffect(() => { workout = current })
  return null
}
async function render(expired = false, mode: TrainingSettings['mode'] = 'free') {
  await act(async () => root.render(createElement(Probe, { expired, mode })))
}
async function begin() {
  await act(async () => {
    const starting = workout.begin(false)
    await vi.advanceTimersByTimeAsync(3000)
    await starting
  })
}
async function start(mode: TrainingSettings['mode'] = 'free', elapsedTime = 20, distance = 100) {
  await render(false, mode)
  await begin()
  mocks.bike.metrics = { elapsedTime: 0, distance: 0 }
  await render(false, mode)
  mocks.bike.metrics = { elapsedTime, distance }
  await render(false, mode)
}

beforeEach(() => {
  testCourse = undefined
  machine = 'spin'
  vi.resetAllMocks()
  vi.useFakeTimers()
  mocks.save.mockImplementation(async record => record)
  mocks.bike = { connected: true, deviceId: 'bike-1', metrics: {} }
  // The hook renders no elements. A minimal event target lets React run real hooks and effects offline.
  const ownerDocument = { nodeType: 9, addEventListener() {} }
  const window = { document: ownerDocument, HTMLIFrameElement: class {} }
  Object.assign(ownerDocument, { defaultView: window })
  vi.stubGlobal('window', window)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  root = createRoot({ nodeType: 1, tagName: 'DIV', addEventListener() {}, ownerDocument } as unknown as HTMLElement)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('间歇训练按时间和距离切段，达标后只保存一次开练时的分类', async () => {
  testCourse = { id: 'c', kind: 'interval', title: 'A', repeats: 1, stages: [
    { by: 'time', phase: 'work', target: 20 }, { by: 'distance', phase: 'recovery', target: 100 },
  ] }
  await start('free', 20, 100)
  expect(workout.course?.remaining).toBe(100)
  expect(mocks.save).not.toHaveBeenCalled()
  mocks.bike.metrics = { elapsedTime: 45, distance: 200 }
  await render()
  expect(mocks.save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ sportTypeCode: 6, completed: true }), mocks.owner)
  expect(mocks.setTreadmillTargets).not.toHaveBeenCalled()
})

it('启动、恢复失败保持原状态，等待数据超过 8 秒不报错且可以暂停', async () => {
  await render()
  mocks.startDevice.mockRejectedValueOnce(new Error('BLE'))
  await begin()
  expect(workout).toMatchObject({ state: 'idle', voiceState: 'idle', active: false, busy: false, error: '' })
  await begin()
  await act(async () => { await vi.advanceTimersByTimeAsync(9000) })
  expect(workout).toMatchObject({ state: 'running', voiceState: 'running', preparing: true, elapsed: 0, error: '' })
  await act(() => workout.pause())
  mocks.startDevice.mockRejectedValueOnce(new Error('BLE'))
  await act(() => workout.begin(true))
  expect(workout).toMatchObject({ state: 'paused', voiceState: 'paused', busy: false, error: '' })
  expect(mocks.alert).not.toHaveBeenCalled()
})

it.each([
  [19, 100, false], [20, 9.99, false], [20, 10, true], [21, 11, true],
] as const)('原生训练 %i 秒、%s 米，保存 %s，按原始距离判定', async (seconds, meters, saved) => {
  await start('free', seconds, meters)
  await act(() => workout.pause())
  await act(() => workout.finish(false))
  expect(mocks.stopDevice).toHaveBeenLastCalledWith('spin', false, 'bike-1')
  expect(workout.ending).toBe(saved ? 'done' : 'short')
  expect(workout.voiceState).toBe('end')
  if (saved) {
    expect(mocks.save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ durationSec: seconds, distanceM: meters }), mocks.owner)
  } else {
    await act(() => workout.acknowledgeShort())
    expect(workout.ending).toBe('done')
    expect(mocks.save).not.toHaveBeenCalled()
  }
})

it('本地写入时切换账号，原账号的报告不交给新账号', async () => {
  const owner = mocks.owner
  await start()
  await act(() => workout.pause())
  mocks.save.mockImplementationOnce(async record => {
    mocks.owner = { ...owner, userId: 'user-2' }
    return record
  })
  try {
    await act(() => workout.finish(false))
    expect(mocks.save).toHaveBeenCalledExactlyOnceWith(expect.anything(), owner)
    expect(workout.ending).toBe('done')
    expect(workout.result).toBeUndefined()
  } finally {
    mocks.owner = owner
  }
})

it('手动结束只接受本次暂停的回调，恢复、再暂停或退出后旧回调失效', async () => {
  await start()
  await act(() => workout.finish(false))
  expect(mocks.stopDevice).not.toHaveBeenCalled()
  await act(() => workout.pause())
  const stale = workout.finish
  await act(async () => { await workout.begin(true); await stale(false) })
  expect(workout.state).toBe('running')
  await act(() => workout.pause())
  await act(() => stale(false))
  expect(mocks.save).not.toHaveBeenCalled()
  const finish = workout.finish
  await act(async () => { await finish(false); await finish(false) })
  expect(mocks.stopDevice.mock.calls).toEqual([
    ['spin', true, 'bike-1'], ['spin', true, 'bike-1'], ['spin', false, 'bike-1'],
  ])
  expect(mocks.save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ distanceM: 100 }), mocks.owner)
})

it('登录过期仍需先暂停，暂停失败必须重试或由用户确认面板已暂停', async () => {
  await start()
  await render(true)
  mocks.stopDevice.mockRejectedValueOnce(new Error('GATT 133'))
  await act(() => workout.pause())
  expect(workout.state).toBe('running')
  expect(workout.error).toContain('器械面板')
  expect(workout.error).not.toContain('GATT')
  await act(() => workout.finish(false))
  expect(mocks.save).not.toHaveBeenCalled()
  expect(mocks.alert).not.toHaveBeenCalled()
  await act(async () => workout.confirmPanelPause?.())
  expect(workout.state).toBe('paused')
  await act(() => workout.finish(false))
  expect(mocks.save).toHaveBeenCalledExactlyOnceWith(expect.anything(), mocks.owner)
})

it('距离达标确认结束后停机，保存失败重试沿用原记录且不再发 STOP', async () => {
  mocks.save.mockRejectedValueOnce(new Error('local storage'))
  await start('distance')
  expect(workout.goalDue).toBe(true)
  expect(mocks.stopDevice).not.toHaveBeenCalled()
  expect(mocks.save).not.toHaveBeenCalled()
  await act(() => workout.endGoal())
  expect(workout).toMatchObject({ state: 'paused', retrySave: true, voiceState: 'end' })
  await act(() => workout.finish(false))
  expect(mocks.stopDevice).toHaveBeenCalledExactlyOnceWith('spin', false, 'bike-1')
  expect(mocks.save.mock.calls[1][0]).toBe(mocks.save.mock.calls[0][0])
  expect(workout.result).toMatchObject({ completed: true, distanceM: 100 })
})

it('换机时本地暂停并保留安全提示，不向新器械发 STOP', async () => {
  await start()
  mocks.bike.deviceId = 'bike-2'
  await render()
  expect(workout.state).toBe('paused')
  expect(workout.error).toContain('连接已断开')
  expect(workout.voiceState).toBe('waiting')
  await act(() => workout.finish(false))
  expect(mocks.stopDevice).not.toHaveBeenCalled()
  expect(mocks.alert).toHaveBeenCalledExactlyOnceWith('未能确认器械停止，请使用器械面板停止')
  expect(workout.voiceState).toBe('waiting')
})

it('STOP 未确认时，保存失败后重试也不会误播训练结束', async () => {
  await start()
  await act(() => workout.pause())
  mocks.stopDevice.mockRejectedValueOnce(new Error('BLE'))
  mocks.save.mockRejectedValueOnce(new Error('storage'))
  await act(() => workout.finish(false))
  expect(workout).toMatchObject({ voiceState: 'waiting', retrySave: true })
  await act(() => workout.finish(false))
  expect(workout).toMatchObject({ voiceState: 'waiting', ending: 'done' })
  expect(mocks.stopDevice).toHaveBeenCalledTimes(2)
})

it('首次训练倒计时可以中止，不发送延迟启动，之后正常开始只发送一次', async () => {
  await render()
  let startPromise: Promise<void>
  await act(async () => { startPromise = workout.begin(false) })
  expect(workout.countdown).toBe(3)
  await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
  expect(workout.countdown).toBe(2)
  await act(async () => { workout.cancelStart(); await startPromise })
  await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
  expect(mocks.startDevice).not.toHaveBeenCalled()
  expect(workout.state).toBe('idle')
  expect(workout.ending).toBeUndefined()
  await begin()
  expect(mocks.startDevice).toHaveBeenCalledTimes(1)
})

it('录屏短训练，确认不保存后退出，不依赖 result，不重复停止或写记录', async () => {
  await render()
  await begin()
  mocks.bike.metrics = { elapsedTime: 0, distance: 0 }
  await render()
  mocks.bike.metrics = { elapsedTime: 6, distance: 0 }
  await render()
  await act(() => workout.pause())
  await act(() => workout.finish(false))
  expect(workout).toMatchObject({ active: true, ending: 'short', busy: false })
  expect(workout.result).toBeUndefined()
  await act(() => workout.begin(true))
  await act(() => workout.finish(false))
  expect(mocks.startDevice).toHaveBeenCalledTimes(1)
  expect(mocks.stopDevice.mock.calls).toEqual([['spin', true, 'bike-1'], ['spin', false, 'bike-1']])
  expect(mocks.save).not.toHaveBeenCalled()
  const acknowledge = workout.acknowledgeShort
  await act(async () => { acknowledge(); acknowledge() })
  expect(workout).toMatchObject({ state: 'idle', active: false, ending: 'done' })
})

it('保存期间不提前退出，保存失败只能重试同一条记录，成功后才退出', async () => {
  await start()
  await act(() => workout.pause())
  const write = Promise.withResolvers<void>()
  mocks.save.mockImplementationOnce(() => write.promise)
  let finishing: Promise<void>
  await act(async () => { finishing = workout.finish(false) })
  expect(workout).toMatchObject({ ending: 'stopping', busy: true, active: true })
  await act(async () => { write.reject(new Error('disk')); await finishing })
  expect(workout.ending).toBeUndefined()
  expect(workout.retrySave).toBe(true)
  await act(() => workout.finish(false))
  expect(workout).toMatchObject({ ending: 'done', active: false })
  expect(mocks.save.mock.calls[1][0]).toBe(mocks.save.mock.calls[0][0])
  expect(mocks.stopDevice).toHaveBeenCalledTimes(2)
})

it('单车恢复先来阻力、再来清零的累计帧，冻结并衔接里程和用时', async () => {
  await start()
  await act(() => workout.pause())
  const old = { metrics: mocks.bike.metrics }
  Object.assign(mocks.bike, { privateCardio: true, counterSample: old })
  await render()
  await act(() => workout.begin(true))
  mocks.bike.metrics = { ...old.metrics, resistance: 5 }
  await render()
  expect(workout.preparing).toBe(true)
  expect(workout.elapsed).toBe(20)
  const metrics = { elapsedTime: 0, distance: 0 }
  Object.assign(mocks.bike, { metrics, counterSample: { metrics } })
  await render()
  expect(workout.preparing).toBe(false)
  mocks.bike.metrics = { elapsedTime: 5, distance: 30 }
  await render()
  expect(workout.elapsed).toBe(25)
  expect(workout.metrics.distance).toBe(130)
})

it('训练记录固定开练器械和蓝牙名，不被改名、换机、重试或设备地址替换', async () => {
  Object.assign(mocks.bike, { bluetoothName: 'FIT-BIKE 07' })
  await start()
  Object.assign(mocks.bike, { deviceId: 'bike-2', bluetoothName: 'FIT-BIKE 09' })
  await render()
  mocks.save.mockRejectedValueOnce(new Error('storage'))
  await act(() => workout.finish(false))
  await act(() => workout.finish(false))
  expect(workout.result).toMatchObject({ machine: 'spin', bluetoothName: 'FIT-BIKE 07' })
  expect(workout.result).not.toHaveProperty('deviceId')
  expect(mocks.save.mock.calls[1][0]).toBe(mocks.save.mock.calls[0][0])
})

it.each([false, true])('累计数据先清零 %s，设备结束沿用末次有效数据且不重复停机', async resetFirst => {
  await start()
  if (resetFirst) {
    mocks.bike.metrics = { elapsedTime: 0, distance: 0 }
    await render()
  }
  Object.assign(mocks.bike, { statusSample: { state: 'stopped' }, metrics: { elapsedTime: 0, distance: 0 } })
  await render()
  Object.assign(mocks.bike, { statusSample: { state: 'stopped' } })
  await render()
  expect(mocks.stopDevice).not.toHaveBeenCalled()
  expect(mocks.save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ distanceM: 100, durationSec: 20 }), mocks.owner)
  expect(workout.ending).toBe('done')
})

it('忽略启动前残留的停止帧，启动后即使首个累计帧还没来，也能响应新的停止帧', async () => {
  Object.assign(mocks.bike, { privateCardio: true, statusSample: { state: 'stopped' } })
  await render()
  await begin()
  expect(workout).toMatchObject({ state: 'running', preparing: true })
  Object.assign(mocks.bike, { statusSample: { state: 'stopped' } })
  await render()
  expect(workout.ending).toBe('short')
  expect(mocks.stopDevice).not.toHaveBeenCalled()
  expect(mocks.save).not.toHaveBeenCalled()
})

it('跑步机恢复初速降低时不会自动回写暂停前的高速度', async () => {
  machine = 'treadmill'
  Object.assign(mocks.bike, { treadmillProtocol: 'private' })
  await render()
  await act(() => workout.begin(false))
  mocks.bike.metrics = { privateTreadmillActive: true, speed: 8, incline: 1, elapsedTime: 0, distance: 0 }
  await render()
  mocks.bike.metrics = { ...mocks.bike.metrics, elapsedTime: 20, distance: 65 }
  await render()
  await act(() => workout.pause())
  await act(() => workout.begin(true))
  mocks.bike.metrics = { privateTreadmillActive: true, speed: 1, incline: 0, elapsedTime: 0, distance: 0 }
  await render()
  expect(workout.metrics).toMatchObject({ speed: 1, elapsedTime: 20, distance: 65 })
  expect(mocks.setTreadmillTargets).not.toHaveBeenCalled()
})

it('跑步机实体暂停与恢复不回发 START 或调速指令，停止时保留记录', async () => {
  machine = 'treadmill'
  Object.assign(mocks.bike, { treadmillProtocol: 'private' })
  const report = async (state: string, elapsedTime: number, distance: number) => {
    Object.assign(mocks.bike, { metrics: { speed: state === 'running' ? 5 : 0, elapsedTime, distance },
      statusSample: { state } })
    await render()
  }
  await render()
  await act(() => workout.begin(false))
  await report('running', 0, 0)
  await report('running', 40, 90)
  await report('paused', 40, 90)
  expect(workout.state).toBe('paused')
  await report('running', 0, 0)
  expect(workout.state).toBe('running')
  await report('running', 20, 30)
  await report('stopped', 0, 0)
  expect(mocks.startDevice).toHaveBeenCalledTimes(1)
  expect(mocks.stopDevice).not.toHaveBeenCalled()
  expect(workout.result).toMatchObject({ durationSec: 60, distanceM: 120 })
})

it('热量达标不自动停机，继续后超额不再弹出', async () => {
  settings.calories = 10
  try {
    await start()
    mocks.bike.metrics = { elapsedTime: 25, distance: 150, calories: 10 }
    await render()
    expect(workout.goalDue).toBe(true)
    await act(workout.continueGoal)
    mocks.bike.metrics = { elapsedTime: 40, distance: 180, calories: 15 }
    await render()
    expect(workout.goalDue).toBe(false)
    expect(mocks.stopDevice).not.toHaveBeenCalled()
    expect(mocks.save).not.toHaveBeenCalled()
  } finally {
    delete settings.calories
  }
})
