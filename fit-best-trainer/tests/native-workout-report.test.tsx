import { act, useLayoutEffect, type ReactElement, type ReactNode } from 'react'
import { createRoot, type Root as DomRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Root } from '../native-app/index'
import type { QuickMode } from '../native-app/SportIcons'
import type { TrainingSettings, useMachineWorkout } from '../native-app/useMachineWorkout'
import type { DeviceMetrics } from '../src/ble/ftms'
import type { MachineSession, MachineType } from '../src/types'

type Workout = ReturnType<typeof useMachineWorkout>
type Report = { session: MachineSession; onBack: () => void }
type Route = QuickMode | 'devices' | 'scan'
type Navigate = { navigate: (screen: 'settings' | 'profile' | 'devices' | 'scan') => void }
type Setup = { onStart: (settings: TrainingSettings) => void }

// Mount the real Root, Equipment, orientation and workout hooks. Only the native
// boundaries, persistence and the child screens that supply actions are replaced.
const ui = vi.hoisted(() => ({
  refreshLanguage: vi.fn(async () => {}),
  appState: new Set<(state: string) => void>(),
  closeChild: () => {}, backup: () => {}, identities: () => {}, activeScreen: '',
  wrap: ({ children }: { children: ReactNode }) => children, empty: () => null,
  listen: () => ({ remove() {} }), back: new Set<() => boolean>(), expire: () => {},
  owner: { userId: 'user-1', cloud: true }, landscape: false,
  screen: { width: 407, height: 904 },
  rootEdges: undefined as readonly string[] | undefined,
  device: { connected: true, deviceId: 'original', bluetoothName: 'Test Machine', metrics: {} as DeviceMetrics },
  save: vi.fn<(session: MachineSession, owner: { userId: string }) => Promise<MachineSession>>(),
  stop: vi.fn(), login: vi.fn(() => null), home: vi.fn<(machine?: MachineType) => void>(),
  navigate: vi.fn<Navigate['navigate']>(), choose: vi.fn<(mode: QuickMode) => void>(),
  open: () => {}, begin: () => {}, workout: undefined as Workout | undefined,
  report: undefined as Report | undefined, opened: vi.fn(),
  settings: (mode: TrainingSettings['mode']): TrainingSettings => ({
    mode, interval: { work: 30, rest: 30, rounds: 2 }, seconds: 60, distance: 200,
  }),
}))
vi.mock('expo', () => ({ registerRootComponent() {} }))
vi.mock('../native-app/WorkoutFontProvider', () => ({ default: ui.wrap }))
vi.mock('expo-crypto', () => ({ randomUUID: () => 'local-session' }))
vi.mock('expo-screen-orientation', () => ({ OrientationLock: {}, lockAsync: async () => {} }))
vi.mock('react-native', () => ({
  AppState: { currentState: 'active', addEventListener: (_: string, callback: (state: string) => void) => {
    ui.appState.add(callback)
    return { remove: () => ui.appState.delete(callback) }
  } }, Platform: { OS: 'android' },
  BackHandler: { addEventListener: (_: string, callback: () => boolean) => {
    ui.back.add(callback)
    return { remove: () => ui.back.delete(callback) }
  } },
  Dimensions: { get: () => ui.screen, addEventListener: ui.listen },
  useWindowDimensions: () => ui.landscape ? { width: 904, height: 407 } : { width: 407, height: 904 },
  KeyboardAvoidingView: ui.wrap, ActivityIndicator: ui.empty, Text: ui.empty, View: ui.wrap, StatusBar: ui.empty,
  ScrollView: ui.wrap, StyleSheet: { create: (value: object) => value, absoluteFill: {} },
  Pressable({ children, onPress, disabled }: { children: ReactElement<{ children: string }>; onPress: () => void; disabled?: boolean }) {
    if (!disabled && children?.props?.children === '开始训练') ui.begin = onPress
    return children
  },
}))
vi.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ui.wrap,
  SafeAreaView({ children, edges, importantForAccessibility }: {
    children: ReactNode; edges?: readonly string[]; importantForAccessibility?: string
  }) {
    if (importantForAccessibility) ui.rootEdges = edges
    return children
  },
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('../src/i18n', () => ({ refreshSystemLanguage: ui.refreshLanguage, default: { t: (key: string) => key } }))
vi.mock('../native-app/LaunchScreen', () => ({ default: function Launch({ onFinish }: { onFinish: () => void }) {
  useLayoutEffect(onFinish, [onFinish])
  return null
} }))
vi.mock('../native-app/session', () => ({ initializeSession: async () => true, authenticatedOwner: () => ui.owner.userId }))
vi.mock('../src/api/clientPlatform.native', () => ({ subscribeToSessionCleared: (expire: () => void) => {
  ui.expire = expire
  return () => {}
} }))
vi.mock('../src/context/DeviceContext', () => ({
  DeviceProvider: ui.wrap, useDevices: () => ({
    devices: { spin: ui.device, rower: ui.device, heartRate: { status: 'idle', connected: false, metrics: {} } },
    startDevice: async () => {}, stopDevice: ui.stop,
  }),
}))
vi.mock('../src/utils/auth', () => ({ currentUserId: () => ui.owner.userId, isCloudAuthed: () => true }))
vi.mock('../src/api', () => ({ saveSession: ui.save, getMachineSessionOwner: () => ui.owner }))
vi.mock('../native-app/startCountdown', () => ({ startCountdown: async () => true }))
vi.mock('../native-app/SportIcons', () => ({ MachineIcon: ui.empty, TabIcon: ui.empty }))
vi.mock('../native-app/Home', () => ({ default: function Home({ onMode, navigate, activeMachine }: Navigate & {
  onMode: (machine: MachineType, mode: QuickMode) => void; activeMachine?: MachineType
}) {
  useLayoutEffect(() => { ui.home(activeMachine) }, [activeMachine])
  ui.navigate.mockImplementation(navigate)
  ui.choose.mockImplementation(mode => onMode('spin', mode))
  return null
} }))
vi.mock('../native-app/Profile', () => ({ default: ({ navigate }: Navigate) => { ui.navigate.mockImplementation(navigate); return null } }))
vi.mock('../native-app/PowerSetup', () => ({ default: ({ onStart }: Setup) => {
  ui.open = () => onStart({ ...ui.settings('time'), powerWatts: 150 })
  return null
} }))
vi.mock('../native-app/GoalSetup', () => ({ default: ({ onStart }: Setup) => { ui.open = () => onStart(ui.settings('time')); return null } }))
vi.mock('../native-app/CustomIntervals', () => ({ default: ({ onStart }: Setup) => { ui.open = () => onStart(ui.settings('interval')); return null } }))
vi.mock('../native-app/DeviceHub', () => ({ default: ({ onOpen }: { onOpen: (device: { type: MachineType }) => void }) => {
  ui.open = () => onOpen({ type: 'rower' })
  return null
} }))
vi.mock('../native-app/ProfileScanner', () => ({ default: ({ onConnected }: { onConnected: (machine: MachineType) => void }) => {
  ui.open = () => onConnected('rower')
  return null
} }))
vi.mock('../native-app/BottomSheet', () => ({ BottomSheet: ({ children }: { children: () => ReactNode }) => children() }))
vi.mock('../native-app/DetailUI', () => ({ detailStyles: {}, DetailHeader: ui.empty }))
vi.mock('../native-app/UpdatePrompt', () => ({ AutomaticUpdate: ui.empty }))
vi.mock('../native-app/useTrainingFeedback', () => ({ useTrainingFeedback: ui.empty }))
vi.mock('../native-app/useSportMachines', () => ({ useSportMachines: () => [] }))
vi.mock('../src/hooks/useTrainingOverview', () => ({ useTrainingOverview: () => ({ week: [] }) }))
vi.mock('../native-app/Challenges', () => ({ default: ui.empty }))
vi.mock('../native-app/Health', () => ({ default: ui.empty }))
vi.mock('../native-app/CourseList', () => ({ default: ui.empty }))
vi.mock('../src/api/client', () => ({ request: async () => { throw Error('offline') } }))
vi.mock('../native-app/Explore', () => ({ default: ui.empty }))
vi.mock('../native-app/Account', () => ({ default: ui.login }))
vi.mock('../native-app/CyclingPlans', () => ({ default: ui.empty }))
vi.mock('../native-app/DailyGoals', () => ({ default: ui.empty }))
vi.mock('../native-app/Records', () => ({ default: ui.empty }))
vi.mock('../native-app/DataManagement', () => ({ default: ({ onClose }: { onClose: () => void }) => {
  ui.activeScreen = 'backup'
  ui.closeChild = onClose
  return null
} }))
vi.mock('../native-app/Identities', () => ({ default: ({ onClose }: { onClose: () => void }) => {
  ui.activeScreen = 'loginMethods'
  ui.closeChild = onClose
  return null
} }))
vi.mock('../native-app/Security', () => ({ default: ({ onData, onIdentities }: { onData: () => void; onIdentities: () => void }) => {
  ui.activeScreen = 'security'
  ui.backup = onData
  ui.identities = onIdentities
  return null
} }))
vi.mock('../native-app/Settings', () => ({ default: ({ onDelete }: { onDelete: () => void }) => {
  ui.activeScreen = 'settings'
  ui.open = onDelete
  return null
} }))
vi.mock('lucide-react-native/icons/bluetooth', () => ({ default: ui.empty }))
vi.mock('lucide-react-native/icons/heart-pulse', () => ({ default: ui.empty }))
vi.mock('lucide-react-native/icons/play', () => ({ default: ui.empty }))
vi.mock('lucide-react-native/icons/nfc', () => ({ default: ui.empty }))
vi.mock('lucide-react-native/icons/target', () => ({ default: ui.empty }))
vi.mock('../native-app/WorkoutConsole', () => ({ default: function Console({ workout }: { workout: Workout }) {
  useLayoutEffect(() => { ui.workout = workout; return () => { ui.workout = undefined } }, [workout])
  return null
} }))
vi.mock('../native-app/MachineResult', () => ({ default: function Result(props: Report) {
  useLayoutEffect(() => { ui.opened(props.session) }, [props.session])
  useLayoutEffect(() => { ui.report = props; return () => { ui.report = undefined } }, [props])
  return null
} }))

let root: DomRoot
const render = () => act(async () => root.render(<Root />))
const back = () => [...ui.back].reverse().some(handle => handle())
beforeEach(async () => {
  vi.resetAllMocks()
  vi.useFakeTimers()
  ui.landscape = false
  ui.screen = { width: 407, height: 904 }
  ui.rootEdges = undefined
  ui.device.metrics = {}
  ui.save.mockImplementation(async record => ({ ...record, syncState: 'pending' }))
  const ownerDocument = { nodeType: 9, addEventListener() {} }
  const window = { document: ownerDocument, HTMLIFrameElement: class {} }
  Object.assign(ownerDocument, { defaultView: window })
  vi.stubGlobal('window', window)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('navigator', { onLine: false })
  root = createRoot({ nodeType: 1, tagName: 'DIV', addEventListener() {}, ownerDocument } as unknown as HTMLElement)
  await render()
  expect(ui.home).toHaveBeenCalledOnce()
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function train(route: Route, distance = 10, elapsedTime = 20) {
  if (route === 'devices' || route === 'scan') {
    await act(() => ui.navigate('profile'))
    await act(() => ui.navigate(route))
  } else await act(() => ui.choose(route))
  if (route !== 'quick') await act(ui.open)
  await act(async () => ui.begin())
  ui.landscape = true
  ui.device.metrics = { elapsedTime: 0, distance: 0 }
  await render()
  ui.device.metrics = { elapsedTime, distance }
  await render()
}

async function pause(route: Route, distance = 10) {
  await train(route, distance)
  await act(() => ui.workout!.pause())
  expect(ui.workout?.state).toBe('paused')
}

const routes = ['quick', 'target', 'custom', 'devices', 'scan'] as const
const machineFor = (route: Route) => route === 'devices' || route === 'scan' ? 'rower' : 'spin'
it('横屏保留两侧安全区，手机竖屏不沿用横屏挖孔边距，平板窄窗仍处理四边', async () => {
  expect(ui.rootEdges).toEqual(['top', 'bottom'])
  ui.landscape = true
  await render()
  expect(ui.rootEdges).toBeUndefined()
  ui.landscape = false
  await render()
  expect(ui.rootEdges).toEqual(['top', 'bottom'])
  ui.screen = { width: 800, height: 1280 }
  await render()
  expect(ui.rootEdges).toBeUndefined()
})

it.each(routes)('%s 本机写入并恢复竖屏后直接展示本次报告，返回同器械运动首页', async route => {
  await pause(route)
  await act(() => ui.workout!.finish(false))
  expect(ui.save).toHaveBeenCalledOnce()
  expect(ui.opened).not.toHaveBeenCalled()
  expect(ui.home).toHaveBeenCalledOnce()
  ui.landscape = false
  await render()
  const mode = route === 'target' ? 'time' : route === 'custom' ? 'interval' : 'free'
  expect(ui.opened).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    id: 'local-session', machine: machineFor(route), mode, completed: mode === 'free',
    bluetoothName: ui.device.bluetoothName, durationSec: 20, distanceM: 10, syncState: 'pending',
  }))
  expect(ui.home).toHaveBeenCalledOnce()
  expect(ui.rootEdges).toEqual(['top', 'bottom'])
  if (route === 'quick' || route === 'devices') await act(() => { expect(back()).toBe(true) })
  else await act(ui.report!.onBack)
  expect(ui.report).toBeUndefined()
  expect(ui.rootEdges).toEqual(['top', 'bottom'])
  expect(ui.home).toHaveBeenLastCalledWith(machineFor(route))
  expect(back()).toBe(false)
})

it.each(routes)('%s 过短训练不展示报告，确认后回到运动首页', async route => {
  await pause(route, 9)
  await act(() => ui.workout!.finish(false))
  expect(ui.workout?.ending).toBe('short')
  expect(ui.home).toHaveBeenCalledOnce()
  await act(ui.workout!.acknowledgeShort)
  ui.landscape = false
  await render()
  expect(ui.save).not.toHaveBeenCalled()
  expect(ui.opened).not.toHaveBeenCalled()
  expect(ui.rootEdges).toEqual(['top', 'bottom'])
  expect(ui.home).toHaveBeenLastCalledWith(machineFor(route))
})

it.each(['power', 'target'] as const)('%s 达标保持运行，继续后不会重复提示', async route => {
  await train(route, 100, 60)
  expect(ui.workout?.goalDue).toBe(true)
  expect(ui.stop).not.toHaveBeenCalled()
  await act(ui.workout!.continueGoal)
  ui.device.metrics = { elapsedTime: 85, distance: 125 }
  await render()
  expect(ui.workout).toMatchObject({ goalDue: false, state: 'running', elapsed: 85 })
  expect(ui.stop).not.toHaveBeenCalled()
  expect(ui.save).not.toHaveBeenCalled()
})

it('功率到时等待选择，结束保存实际时间', async () => {
  await train('power', 100, 62)
  await act(() => ui.workout!.endGoal())
  expect(ui.stop).toHaveBeenCalledOnce()
  expect(ui.save).toHaveBeenCalledOnce()
})

it('时间目标达成等待确认，结束后显示本次报告', async () => {
  await train('target', 100, 60)
  expect(ui.workout?.goalDue).toBe(true)
  expect(ui.stop).not.toHaveBeenCalled()
  expect(ui.save).not.toHaveBeenCalled()
  await act(() => ui.workout!.endGoal())
  ui.landscape = false
  await render()
  expect(ui.stop).toHaveBeenCalledExactlyOnceWith('spin', false, 'original')
  expect(ui.report?.session).toMatchObject({ mode: 'time', target: 60, completed: true, syncState: 'pending' })
})

it('写入失败留在重试页，重试完成前返回不会离开，成功只展示一次报告', async () => {
  await pause('quick')
  ui.save.mockRejectedValueOnce(new Error('storage full'))
  await act(() => ui.workout!.finish(false))
  expect(ui.workout?.retrySave).toBe(true)
  let complete!: () => void
  ui.save.mockImplementationOnce(record => new Promise(resolve => { complete = () => resolve(record) }))
  ui.landscape = false
  await act(async () => { void ui.workout!.finish(false) })
  expect(ui.workout?.busy).toBe(true)
  await act(() => { expect(back()).toBe(true) })
  expect(ui.opened).not.toHaveBeenCalled()
  expect(ui.home).toHaveBeenCalledOnce()
  await act(async () => complete())
  expect(ui.save.mock.calls[1][0]).toBe(ui.save.mock.calls[0][0])
  expect(ui.stop).toHaveBeenCalledTimes(2) // PAUSE + STOP
  expect(ui.opened).toHaveBeenCalledExactlyOnceWith(ui.save.mock.calls[0][0])
})

it('保存后等待竖屏时登录过期，直接退出且不展示原账号报告', async () => {
  await pause('quick')
  await act(() => ui.workout!.finish(false))
  await act(ui.expire)
  expect(ui.save).toHaveBeenCalledOnce()
  expect(ui.opened).not.toHaveBeenCalled()
  expect(ui.login).toHaveBeenCalled()
})

it('设置的注销确认页可以进入备份与登录方式，逐级返回不退出', async () => {
  await act(() => ui.navigate('settings'))
  expect(ui.activeScreen).toBe('settings')
  await act(() => ui.open())
  expect(ui.activeScreen).toBe('security')
  await act(() => ui.backup())
  expect(ui.activeScreen).toBe('backup')
  await act(() => ui.closeChild())
  expect(ui.activeScreen).toBe('security')
  await act(() => ui.identities())
  expect(ui.activeScreen).toBe('loginMethods')
  await act(() => ui.closeChild())
  expect(ui.activeScreen).toBe('security')
  await act(() => { back() })
  expect(ui.activeScreen).toBe('settings')
  expect(ui.login).not.toHaveBeenCalled()
})

it('恢复前台时重新检查系统语言，失败不会退出当前页面', async () => {
  ui.refreshLanguage.mockRejectedValueOnce(Error('offline'))
  await act(() => ui.navigate('settings'))
  await act(() => ui.appState.forEach(listener => listener('background')))
  expect(ui.refreshLanguage).not.toHaveBeenCalled()
  await act(() => ui.appState.forEach(listener => listener('active')))
  expect(ui.refreshLanguage).toHaveBeenCalledOnce()
  expect(ui.activeScreen).toBe('settings')
  expect(ui.login).not.toHaveBeenCalled()
})
