import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { changeDisplay } from '../native-app/displayPrefs'
import { setTrainingAwakeEnabled, useTrainingAwake } from '../native-app/useTrainingAwake'
import { useWorkoutVoice } from '../native-app/useWorkoutVoice'

const mocks = vi.hoisted(() => ({
  storage: new Map<string, string>(),
  change: (() => {}) as (state: string) => void,
  activate: vi.fn(async (_tag: string) => {}),
  deactivate: vi.fn(async (_tag: string) => {}),
  create: vi.fn(),
  play: vi.fn(), remove: vi.fn(),
  status: (() => {}) as (status: { playing?: boolean; didJustFinish?: boolean }) => void,
}))
vi.mock('../src/platform/localData', () => ({ localData: {
  getItem: (key: string) => mocks.storage.get(key),
  setItem: (key: string, value: string) => mocks.storage.set(key, value),
} }))
vi.mock('react-native', () => ({ AppState: {
  currentState: 'active',
  addEventListener: (_: string, change: typeof mocks.change) => {
    mocks.change = change
    return { remove: () => { mocks.change = () => {} } }
  },
} }))
vi.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: mocks.activate, deactivateKeepAwake: mocks.deactivate }))
vi.mock('../native-app/workoutVoiceAudio', () => ({ createCuePlayer: mocks.create }))

let root: Root
function Probe({ awake, state }: { awake: boolean; state: string }) {
  useTrainingAwake(awake)
  useWorkoutVoice(state, 'zh')
  return null
}
async function render(awake: boolean, state = 'idle') {
  await act(async () => root.render(<Probe awake={awake} state={state}/>))
}
beforeEach(() => {
  mocks.storage.clear()
  vi.clearAllMocks()
  vi.useFakeTimers()
  mocks.create.mockImplementation(() => ({
    addListener: (_: string, status: typeof mocks.status) => { mocks.status = status },
    play: mocks.play, remove: mocks.remove,
  }))
  const ownerDocument = { nodeType: 9, addEventListener() {} }
  const window = { document: ownerDocument, HTMLIFrameElement: class {} }
  Object.assign(ownerDocument, { defaultView: window })
  vi.stubGlobal('window', window)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  root = createRoot({ nodeType: 1, tagName: 'DIV', addEventListener() {}, ownerDocument } as unknown as HTMLElement)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.runOnlyPendingTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('关掉常亮与语音后，训练和恢复不会激活这两项', async () => {
  setTrainingAwakeEnabled(false)
  await render(true, 'running')
  await render(true, 'paused')
  await render(true, 'running')
  expect(mocks.activate).not.toHaveBeenCalled()
  expect(mocks.create).not.toHaveBeenCalled()
})

it('快速关开时等上次激活完成再释放，后台、前台和离开使用同一个锁', async () => {
  let release!: () => void
  mocks.activate.mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve }))
  await render(true)
  await render(false)
  await render(true)
  expect(mocks.activate).toHaveBeenCalledOnce()
  expect(mocks.deactivate).not.toHaveBeenCalled()
  await act(async () => release())
  expect(mocks.activate).toHaveBeenCalledTimes(2)
  expect(mocks.deactivate.mock.invocationCallOrder[0]).toBeLessThan(mocks.activate.mock.invocationCallOrder[1])
  await act(async () => mocks.change('background'))
  expect(mocks.deactivate).toHaveBeenCalledTimes(2)
  await act(async () => mocks.change('active'))
  expect(mocks.activate).toHaveBeenCalledTimes(3)
  await act(async () => root.render(null))
  expect(mocks.deactivate.mock.calls).toEqual(mocks.activate.mock.calls)
})

it('语音只随实际状态变化，等待确认不播结束，报告接管后播完释放播放器', async () => {
  changeDisplay({ voice: true })
  for (const state of ['idle', 'running', 'running', 'paused', 'paused', 'running', 'waiting']) await render(false, state)
  expect(mocks.create.mock.calls).toEqual([['zh', 'start'], ['zh', 'paused'], ['zh', 'resume']])
  await render(false, 'end')
  await render(false, 'end')
  await act(async () => root.render(null))
  expect(mocks.create).toHaveBeenLastCalledWith('zh', 'end')
  expect(mocks.play).toHaveBeenCalledTimes(4)
  expect(mocks.remove).toHaveBeenCalledTimes(3)
  mocks.status({ didJustFinish: true })
  vi.advanceTimersByTime(5000)
  expect(mocks.remove).toHaveBeenCalledTimes(4)
})

it('原生播放器初始化失败不中断训练状态，后续提示可播放并自动释放', async () => {
  changeDisplay({ voice: true })
  mocks.create.mockImplementationOnce(() => { throw Error('audio') })
  await render(false, 'running')
  await render(false, 'paused')
  expect(mocks.play).toHaveBeenCalledOnce()
  vi.advanceTimersByTime(5000)
  expect(mocks.remove).toHaveBeenCalledOnce()
})
