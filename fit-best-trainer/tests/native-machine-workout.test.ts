import { act, createElement, useLayoutEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { DeviceMetrics } from '../src/ble/ftms'
import { useMachineWorkout, type TrainingSettings } from '../native-app/useMachineWorkout'

const mocks = vi.hoisted(() => ({
  startDevice: vi.fn(), stopDevice: vi.fn(), save: vi.fn(), alert: vi.fn(),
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
    devices: { spin: mocks.bike }, startDevice: mocks.startDevice, stopDevice: mocks.stopDevice,
  }),
}))

let root: Root
let workout: ReturnType<typeof useMachineWorkout>
const settings: TrainingSettings = {
  mode: 'free', distance: 100, seconds: 30, interval: { work: 30, rest: 30, rounds: 8 },
}
function Probe({ expired, mode }: { expired: boolean; mode: TrainingSettings['mode'] }) {
  const current = useMachineWorkout('spin', { ...settings, mode }, expired)
  useLayoutEffect(() => { workout = current })
  return null
}
async function render(expired = false, mode: TrainingSettings['mode'] = 'free') {
  await act(async () => root.render(createElement(Probe, { expired, mode })))
}
async function start(mode: TrainingSettings['mode'] = 'free') {
  await render(false, mode)
  await act(() => workout.begin(false))
  mocks.bike.metrics = { elapsedTime: 0, distance: 0 }
  await render(false, mode)
  mocks.bike.metrics = { elapsedTime: 20, distance: 100 }
  await render(false, mode)
}

beforeEach(() => {
  vi.resetAllMocks()
  mocks.save.mockImplementation(async record => record)
  Object.assign(mocks.bike, { connected: true, deviceId: 'bike-1', metrics: {} })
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

it('启动、恢复失败保持原状态，等待数据超过 8 秒不报错且可以暂停', async () => {
  vi.useFakeTimers()
  await render()
  mocks.startDevice.mockRejectedValueOnce(new Error('BLE'))
  await act(() => workout.begin(false))
  expect(workout).toMatchObject({ state: 'idle', active: false, busy: false, error: '' })
  await act(() => workout.begin(false))
  await act(async () => { await vi.advanceTimersByTimeAsync(9000) })
  expect(workout).toMatchObject({ state: 'running', preparing: true, elapsed: 0, error: '' })
  await act(() => workout.pause())
  mocks.startDevice.mockRejectedValueOnce(new Error('BLE'))
  await act(() => workout.begin(true))
  expect(workout).toMatchObject({ state: 'paused', busy: false, error: '' })
  expect(mocks.alert).not.toHaveBeenCalled()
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

it('达标自动停机，保存失败重试沿用原记录且不再发 STOP', async () => {
  mocks.save.mockRejectedValueOnce(new Error('local storage'))
  await start('distance')
  expect(workout).toMatchObject({ state: 'paused', retrySave: true })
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
  await act(() => workout.finish(false))
  expect(mocks.stopDevice).not.toHaveBeenCalled()
  expect(mocks.alert).toHaveBeenCalledExactlyOnceWith('未能确认器械停止，请使用器械面板停止')
})
