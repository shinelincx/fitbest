import { act, Children, useLayoutEffect, type ComponentProps, type ReactElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import WorkoutConsole from '../native-app/WorkoutConsole'
import { readHeartAlert, readRange, saveRange } from '../native-app/displayPrefs'
import { courseProgress, initialStage, type Course } from '../native-app/course'
import { programSettings } from '../native-app/customProgram'
import { intervalSettings } from '../native-app/intervalPrograms'
import { intervalProgress } from '../src/utils/trainingGoals'
import { useEquipmentAdjustment } from '../native-app/useEquipmentAdjustment'
vi.mock('../native-app/courseArt', () => ({ courseArt: { program: 1, interval: 2 } }))

const ui = vi.hoisted(() => ({
  buttons: new Map<string, () => void>(),
  back: () => false, pick: () => {}, swipe: (_dy: number) => {},
  blocked: false, picker: false, mounts: 0, alert: false,
  compact: false, compactMounts: 0, courseMounts: 0,
  texts: new Map<symbol, string>(),
  resistance: vi.fn(), privateSpeed: vi.fn(), ftmsSpeed: vi.fn(),
  switches: new Map<string, (value: boolean) => void>(),
  storage: new Map<string, string>(),
  cancel: vi.fn(), pause: vi.fn(), finish: vi.fn(), acknowledge: vi.fn(), reconnect: vi.fn(),
}))

// Exercise the console and its actual control and confirmation panels without an Android runtime.
const player = vi.hoisted(() => ({ duration: 90, status: 'readyToPlay', play: vi.fn(), pause: vi.fn(), keepScreenOnWhilePlaying: true,
  addListener: () => ({ remove() {} }) }))
vi.mock('expo-video', () => ({ VideoView: () => null, useVideoPlayer: (_: unknown, configure: (value: typeof player) => void) => {
  configure(player)
  return player
} }))
vi.mock('../src/platform/localData', () => ({ localData: {
  getItem: (key: string) => ui.storage.get(key),
  setItem: (key: string, value: string) => ui.storage.set(key, value),
} }))
vi.mock('react-native', () => ({
  Modal: ({ children }: { children: ReactNode }) => children,
  Animated: {
    Value: class { interpolate() { return 0 } },
    timing: () => ({ start() {} }),
    View: ({ children }: { children: ReactNode }) => children,
  },
  Image: () => null,
  AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
  View: ({ children, testID }: { children: ReactNode; testID?: string }) => {
    useLayoutEffect(() => {
      if (testID !== 'heart-range-alert') return
      ui.alert = true
      return () => { ui.alert = false }
    }, [testID])
    return children
  },
  ScrollView: ({ children }: { children: ReactNode }) => children,
  Switch: ({ disabled, accessibilityLabel, onValueChange }: {
    disabled?: boolean; accessibilityLabel: string; onValueChange: (value: boolean) => void
  }) => {
    useLayoutEffect(() => {
      if (disabled) return
      ui.switches.set(accessibilityLabel, onValueChange)
      return () => { ui.switches.delete(accessibilityLabel) }
    })
    return null
  },
  Text: ({ children }: { children: ReactNode }) => {
    useLayoutEffect(() => {
      const id = Symbol()
      ui.texts.set(id, Children.toArray(children).join('').replace(/\s+/g, ' ').trim())
      return () => { ui.texts.delete(id) }
    }, [children])
    return null
  },
  StatusBar: () => null, ActivityIndicator: () => null,
  Platform: { OS: 'android' }, StyleSheet: { create: (value: unknown) => value, absoluteFill: {} },
  useWindowDimensions: () => ({ width: 904, height: 407 }),
  BackHandler: { addEventListener: (_: string, callback: () => boolean) => {
    ui.back = callback
    return { remove() {} }
  } },
  PanResponder: { create: ({ onPanResponderRelease }: { onPanResponderRelease: (e: null, gesture: { dy: number }) => void }) => {
    ui.swipe = dy => onPanResponderRelease(null, { dy })
    return { panHandlers: {} }
  } },
  Pressable({ accessibilityLabel, children, onPress, disabled }: {
    accessibilityLabel?: string; children?: ReactElement<{ children: string }>; onPress: () => void; disabled?: boolean
  }) {
    const name = accessibilityLabel ?? children?.props?.children
    useLayoutEffect(() => {
      if (!name || disabled) return
      ui.buttons.set(name, onPress)
      return () => { ui.buttons.delete(name) }
    })
    return children ?? null
  },
}))
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ left: 32, right: 0, top: 0, bottom: 12 }),
  SafeAreaView: ({ pointerEvents, children }: { pointerEvents: string; children: ReactNode }) => {
    ui.blocked = pointerEvents === 'none'
    return children
  },
}))
vi.mock('react-native-svg', () => ({ default: () => null, Defs: () => null, LinearGradient: () => null, Stop: () => null, Path: () => null, Rect: () => null }))
vi.mock('lucide-react-native/icons/chevron-left', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/chevron-right', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/x', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/refresh-cw', () => ({ default: () => null }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('../native-app/WorkoutReadings', () => ({
  default: ({ onPick }: { onPick: () => void }) => { ui.pick = onPick; return null },
  ReadingPicker: () => { ui.picker = true; return null },
}))
vi.mock('../native-app/WorkoutTrackView', () => ({ default: function TrackView() {
  useLayoutEffect(() => { ui.mounts++ }, [])
  return null
} }))
vi.mock('../native-app/WorkoutMusic', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/check', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/chevron-down', () => ({ default: () => null }))
vi.mock('../native-app/WorkoutTheme', () => ({ default: function CompactTheme() {
  useLayoutEffect(() => { ui.compactMounts++ }, [])
  return null
} }))
vi.mock(import('../native-app/CourseRide'), async original => {
  const { default: CourseRide } = await original()
  return { default: function ObservedRide(props: ComponentProps<typeof CourseRide>) {
    useLayoutEffect(() => { ui.courseMounts++ }, [])
    return <CourseRide {...props}/>
  } }
})
vi.mock('../native-app/EquipmentControls', () => ({ default: () => null }))
// Exercise the actual adjustment hook and queue. Only the native command sinks are spies.
vi.mock('../src/context/DeviceContext', () => ({ useDevices: () => ({
  devices: {
    spin: { connected: true, running: true, deviceId: 'bike-1', metrics: { resistance: 2 } },
    treadmill: { connected: true, running: true, deviceId: 'tread-1', treadmillProtocol: 'ftms', metrics: { speed: 4, incline: 0 } },
  },
  setResistanceTarget: ui.resistance, setTreadmillTargets: ui.privateSpeed, setFtmsTreadmillTarget: ui.ftmsSpeed,
}) }))
vi.mock(import('../native-app/useEquipmentAdjustment'), async original => {
  const { useEquipmentAdjustment } = await original()
  return { useEquipmentAdjustment: vi.fn(function useObservedAdjustment(...args: Parameters<typeof useEquipmentAdjustment>) {
    const adjustment = useEquipmentAdjustment(...args)
    return { ...adjustment, cancelPending: () => { ui.cancel(); adjustment.cancelPending() } }
  }) }
})
vi.mock('../native-app/equipmentRanges', () => ({
  useHasEquipmentControls: () => true,
  controlRanges: () => ({ resistance: { min: 1, max: 100 }, speed: { min: 1, max: 25, step: .1 } }),
}))
vi.mock('../native-app/useTrainingAwake', () => ({ trainingAwakeEnabled: () => true, useTrainingAwake() {} }))
vi.mock('../native-app/readingSelection', () => ({ readReadingSelection: () => [] }))
vi.mock('../native-app/workoutPreferences', () => ({ readCompact: () => ui.compact, readImperial: () => false }))

let root: Root
beforeEach(() => {
  vi.clearAllMocks()
  ui.storage.clear()
  player.keepScreenOnWhilePlaying = true
  ui.picker = false
  ui.mounts = 0
  ui.compact = false
  ui.compactMounts = 0
  ui.courseMounts = 0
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

it.each(['interval', 'program'] as const)('%s 自动传入目标档位，无需打开控制面板', async kind => {
  vi.useFakeTimers()
  const course: Course = { kind, id: kind, title: kind, repeats: 1, stages: [
    { phase: 'work', by: 'time', target: 60, intensity: { metric: 'level', min: 6, max: 7 } },
    { phase: 'recovery', by: 'time', target: 30 },
  ] }
  const progress = courseProgress(course, initialStage, 0, 0)
  await render({ course: progress }, true, { course })
  expect(ui.courseMounts).toBe(1)
  expect(useEquipmentAdjustment).toHaveBeenLastCalledWith('spin', false, false, progress)
  await act(async () => { await vi.advanceTimersByTimeAsync(100) })
  expect(ui.resistance).toHaveBeenCalledExactlyOnceWith('spin', 6, expect.any(Function))
  await render({ course: courseProgress(course, initialStage, 60, 0) }, true, { course })
  expect(useEquipmentAdjustment).toHaveBeenLastCalledWith('spin', false, false, undefined)
})

type Props = ComponentProps<typeof WorkoutConsole>
async function render(changes: Partial<Props['workout']> = {}, connected = true, settings: Partial<Props['settings']> = {}) {
  const machine = settings.program?.machine ?? 'spin'
  const interval = settings.interval ?? { work: 30, rest: 30, rounds: 8 }
  const workout = { state: 'running', active: true, metrics: { distance: 100 }, elapsed: 60,
    interval: intervalProgress(changes.elapsed ?? 60, interval),
    pause: ui.pause, finish: ui.finish, acknowledgeShort: ui.acknowledge, ...changes } as Props['workout']
  await act(async () => root.render(<WorkoutConsole machine={machine} name="bike" workout={workout} connected={connected}
    connecting={false} reconnect={ui.reconnect} settings={{ mode: 'free', seconds: 30, distance: 100,
      interval, ...settings }}/>))
}

function checkLocalRide() {
  expect(ui.courseMounts).toBe(1)
  expect([ui.mounts, ui.compactMounts]).toEqual([0, 0])
  expect(ui.buttons.has('运动数据')).toBe(false)
}

async function checkManualOnly(machine: Props['machine']) {
  await tap('器械调节')
  expect(useEquipmentAdjustment).toHaveBeenLastCalledWith(machine, false, true, undefined)
  await act(async () => { await vi.advanceTimersByTimeAsync(200) })
  for (const call of vi.mocked(useEquipmentAdjustment).mock.calls) expect(call[3]).toBeUndefined()
  expect(ui.resistance).not.toHaveBeenCalled()
  expect(ui.ftmsSpeed).not.toHaveBeenCalled()
  expect(ui.privateSpeed).not.toHaveBeenCalled()
  // An explicit panel adjustment still reaches the simulated device.
  const result = vi.mocked(useEquipmentAdjustment).mock.results.at(-1)
  if (result?.type !== 'return') throw Error('Missing manual controls')
  await act(async () => {
    if (machine === 'treadmill') result.value.commit('speed', 4.1)
    else result.value.commit('resistance', 3)
    await vi.advanceTimersByTimeAsync(100)
  })
  if (machine === 'treadmill') expect(ui.ftmsSpeed).toHaveBeenCalledExactlyOnceWith('speed', 4.1, expect.any(Function))
  else expect(ui.resistance).toHaveBeenCalledExactlyOnceWith('spin', 3, expect.any(Function))
  await tap('暂停')
  expect(ui.pause).toHaveBeenCalledOnce()
}

it.each([false, true])('自定义单车分段沿用课程界面，换段仅更新目标（简约主题 %s）', async compact => {
  vi.useFakeTimers()
  ui.compact = compact
  const settings = programSettings({ id: 'my-ride', name: '我的骑行', machine: 'spin', segments: [
    { kind: '热身', seconds: 20, primary: 55, secondary: 10 },
    { kind: '冲刺', seconds: 30, primary: 95, secondary: 70 },
    { kind: '恢复阶段', seconds: 15, primary: 60, secondary: 20 },
  ] })
  await render({ elapsed: 0, preparing: true }, true, settings)
  expect([ui.courseMounts, ui.mounts, ui.compactMounts]).toEqual([0, 0, 0])
  await render({ elapsed: 8, metrics: { cadence: 54, resistance: 2 } }, true, settings)
  checkLocalRide()
  expect([...ui.texts.values()]).toEqual(expect.arrayContaining([
    '1/3 热身', '00:12', '目标 55 rpm · 阻力 10%', '↳ 2/3 冲刺', '00:30 95 rpm · 阻力 70%',
  ]))
  await act(async () => { await vi.advanceTimersByTimeAsync(200) })
  await render({ elapsed: 20, metrics: { cadence: 82, resistance: 2 } }, true, settings)
  checkLocalRide()
  expect([...ui.texts.values()]).toEqual(expect.arrayContaining([
    '2/3 冲刺', '00:30', '目标 95 rpm · 阻力 70%', '↳ 3/3 恢复阶段',
  ]))
  await checkManualOnly('spin')
})

it('自定义跑步机显示速度与倾斜，同时保留手动调节', async () => {
  vi.useFakeTimers()
  const settings = programSettings({ id: 'my-run', name: '我的跑步', machine: 'treadmill', segments: [
    { kind: '训练', seconds: 60, primary: 10, secondary: 3 },
  ] })
  await render({ elapsed: 5, metrics: { speed: 4, incline: 0 } }, true, settings)
  checkLocalRide()
  expect([...ui.texts.values()]).toContain('目标 10.0 km/h · 倾斜 3')
  await checkManualOnly('treadmill')
})

it.each([false, true])('本地间歇复用课程界面并进入休息、下一轮（简约主题 %s）', async compact => {
  vi.useFakeTimers()
  ui.compact = compact
  const settings = intervalSettings('spin', { work: 30, rest: 15, rounds: 2 })
  await render({ elapsed: 29 }, true, settings)
  checkLocalRide()
  expect([...ui.texts.values()]).toEqual(expect.arrayContaining(['1/2 运动', '00:01', '↳ 1/2 休息']))
  await render({ elapsed: 30 }, true, settings)
  expect([...ui.texts.values()]).toEqual(expect.arrayContaining(['1/2 休息', '00:15', '↳ 2/2 运动']))
  await render({ elapsed: 45 }, true, settings)
  checkLocalRide()
  expect([...ui.texts.values()]).toEqual(expect.arrayContaining(['2/2 运动', '00:30', '↳ 2/2 休息']))
  await checkManualOnly('spin')
})

it('零休息间歇直接切下一轮，最后一轮不预告不存在的休息段', async () => {
  const settings = intervalSettings('spin', { work: 20, rest: 0, rounds: 2 })
  await render({ elapsed: 19 }, true, settings)
  expect([...ui.texts.values()]).toEqual(expect.arrayContaining(['1/2 运动', '↳ 2/2 运动']))
  await render({ elapsed: 20 }, true, settings)
  expect([...ui.texts.values()]).toEqual(expect.arrayContaining(['2/2 运动', '00:20']))
  expect([...ui.texts.values()].join(' ')).not.toMatch(/↳|休息/)
  await render({ elapsed: 40 }, true, settings)
  expect([...ui.texts.values()]).toContain('已完成')
})

it.each([false, true])('非分段的自由运动和时间目标保留原主题（简约主题 %s）', async compact => {
  ui.compact = compact
  await render()
  await render({ elapsed: 10 }, true, { mode: 'time', seconds: 120 })
  expect([ui.mounts, ui.compactMounts]).toEqual(compact ? [0, 1] : [1, 0])
  expect(ui.courseMounts).toBe(0)
})

it.each(['interval', 'program'] as const)('%s 分段替换跑道，缺测时仍可暂停', async kind => {
  const course: Course = { kind, id: kind, title: kind, repeats: 1, stages: [
    { phase: 'work', by: 'time', target: 60, intensity: { metric: 'cadence_rpm', min: 55, max: 75 } },
    { phase: 'recovery', by: 'distance', target: 100 },
  ] }
  await render({ course: courseProgress(course, initialStage, 30, 10) }, true, { course })
  expect(ui.mounts).toBe(0)
  await tap('器械调节')
  expect(ui.buttons.has('结束训练')).toBe(false)
  await tap('暂停')
  expect(ui.pause).toHaveBeenCalledOnce()
})

it('风景课程按运动时间切换阻力，未编排的尾段不重复下发', async () => {
  const settings = { scenicUrl: 'https://example.test/scenic', seconds: 90, mode: 'time' as const,
    scenicSegments: [3, 6].map(resistanceLevel => ({ seconds: 30, title: 'ride', targets: { resistanceLevel } })) }
  await render({ elapsed: 0 }, true, settings)
  expect(ui.buttons.has('关闭')).toBe(true)
  await tap('训练分段')
  expect(ui.buttons.has('关闭')).toBe(false)
  await render({ elapsed: 30 }, true, settings)
  expect(ui.buttons.has('关闭')).toBe(false)
  await tap('训练分段')
  await tap('关闭')
  expect(ui.buttons.has('关闭')).toBe(false)
  expect(player.play).toHaveBeenCalledOnce()
  expect(useEquipmentAdjustment).toHaveBeenLastCalledWith('spin', false, false,
    expect.objectContaining({ stage: expect.objectContaining({ intensity: { metric: 'level', min: 6, max: 6 } }) }))
  await render({ elapsed: 60 }, true, settings)
  expect(ui.buttons.has('训练分段')).toBe(false)
  expect(useEquipmentAdjustment).toHaveBeenLastCalledWith('spin', false, false, undefined)
})

it('风景视频在运动中播放，暂停和断连时暂停，恢复后继续', async () => {
  const scenic = { scenicUrl: 'https://example.test/scenic' }
  await render({}, true, scenic)
  expect(ui.mounts).toBe(0)
  expect(player.keepScreenOnWhilePlaying).toBe(false)
  expect(player.play).toHaveBeenCalledOnce()
  await render({ state: 'paused' }, true, scenic)
  expect(player.pause).toHaveBeenCalledOnce()
  await render({}, true, scenic)
  expect(player.play).toHaveBeenCalledTimes(2)
  await render({}, false, scenic)
  expect(player.pause).toHaveBeenCalledTimes(2)
})

async function tap(name: string) {
  expect(ui.buttons.has(name), name).toBe(true)
  await act(async () => ui.buttons.get(name)!())
}

it('心率越界在锁屏也可见，缺测、准备、暂停及关闭提醒后隐藏', async () => {
  const range = { low: 90, high: 130 }
  saveRange('test', range)
  await render({ liveHeartRate: 140, preparing: true })
  expect(ui.alert).toBe(false)
  await render({ liveHeartRate: 140 })
  expect(ui.alert).toBe(true)
  await tap('器械调节')
  await tap('锁定屏幕')
  expect(ui.alert).toBe(true)
  await render({ liveHeartRate: 0 })
  expect(ui.alert).toBe(false)
  await render({ liveHeartRate: 89 })
  expect(ui.alert).toBe(true)
  await tap('解锁屏幕')
  await render({ state: 'paused', liveHeartRate: 140 })
  expect(ui.alert).toBe(false)
  await tap('设置')
  await act(async () => ui.switches.get('心率区间提醒')!(false))
  expect(readHeartAlert('test')).toBe(false)
  expect(readRange('test')).toEqual(range)
  await tap('关闭')
  await render({ liveHeartRate: 150 })
  expect(ui.blocked).toBe(false)
  expect(ui.alert).toBe(false)
})

it('锁定拦截指标、滑动、跑道和系统返回，数据更新后仍能解锁', async () => {
  await render()
  await tap('器械调节')
  await tap('锁定屏幕')
  expect(ui.cancel).toHaveBeenCalledOnce()
  expect(ui.blocked).toBe(true)
  // Invoke the underlying handlers as if a gesture was already in flight when the lock appeared.
  await act(async () => ui.pick())
  expect(ui.picker).toBe(false)
  await act(async () => ui.swipe(70))
  expect(ui.buttons.has('解锁屏幕')).toBe(true)
  await act(async () => { expect(ui.back()).toBe(true) })
  await tap('器械调节')
  await render({ elapsed: 61 })
  expect(ui.picker).toBe(false)
  expect(ui.buttons.has('暂停')).toBe(false)
  await tap('解锁屏幕')
  expect(ui.blocked).toBe(false)
  await act(async () => ui.pick())
  expect(ui.picker).toBe(true)
  expect(ui.mounts).toBe(1)
})

it('暂停后先确认，取消回到控制面板，再确认结束，跑道保持挂载', async () => {
  await render()
  await tap('器械调节')
  await tap('暂停')
  expect(ui.pause).toHaveBeenCalledOnce()
  await render({ state: 'paused' })
  await tap('结束训练')
  await tap('取消')
  expect(ui.finish).not.toHaveBeenCalled()
  expect(ui.buttons.has('恢复训练')).toBe(true)
  await tap('结束训练')
  await tap('结束')
  expect(ui.finish).toHaveBeenCalledWith(false)
  expect(ui.mounts).toBe(1)
})

it('过短训练在原界面等待确认', async () => {
  await render({ state: 'paused', ending: 'short', metrics: { distance: 8 } })
  await tap('好的')
  expect(ui.acknowledge).toHaveBeenCalledOnce()
  expect(ui.finish).not.toHaveBeenCalled()
})

it('断连解除锁屏，显示原器械重连操作', async () => {
  await render()
  await tap('器械调节')
  await tap('锁定屏幕')
  await render({ state: 'paused' }, false)
  expect(ui.buttons.has('解锁屏幕')).toBe(false)
  await tap('重新连接原器械')
  expect(ui.reconnect).toHaveBeenCalledOnce()
})

it.each(['继续', '结束'])('目标弹窗等待用户选择%s', async choice => {
  const continueGoal = vi.fn()
  const endGoal = vi.fn()
  await render({ goalDue: true, continueGoal, endGoal })
  expect(endGoal).not.toHaveBeenCalled()
  await tap(choice)
  expect(continueGoal).toHaveBeenCalledTimes(choice === '继续' ? 1 : 0)
  expect(endGoal).toHaveBeenCalledTimes(choice === '结束' ? 1 : 0)
})

vi.mock('../src/utils/auth', () => ({ getSessionUser: () => ({ id: 'test' }) }))
