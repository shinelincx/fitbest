import { act, useLayoutEffect, type ComponentProps, type ReactElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import WorkoutConsole from '../native-app/WorkoutConsole'

const ui = vi.hoisted(() => ({
  buttons: new Map<string, () => void>(),
  back: () => false, pick: () => {}, swipe: (_dy: number) => {},
  blocked: false, picker: false, mounts: 0,
  cancel: vi.fn(), pause: vi.fn(), finish: vi.fn(), acknowledge: vi.fn(), reconnect: vi.fn(),
}))

// Exercise the console and its actual control and confirmation panels without an Android runtime.
vi.mock('react-native', () => ({
  View: ({ children }: { children: ReactNode }) => children,
  Text: () => null, StatusBar: () => null, ActivityIndicator: () => null,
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
    const name = accessibilityLabel ?? children?.props.children
    useLayoutEffect(() => {
      if (!name || disabled) return
      ui.buttons.set(name, onPress)
      return () => { ui.buttons.delete(name) }
    })
    return children ?? null
  },
}))
vi.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ pointerEvents, children }: { pointerEvents: string; children: ReactNode }) => {
    ui.blocked = pointerEvents === 'none'
    return children
  },
}))
vi.mock('react-native-svg', () => ({ default: () => null, Path: () => null, Rect: () => null }))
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
vi.mock('../native-app/WorkoutSettings', () => ({ default: () => null }))
vi.mock('../native-app/WorkoutTheme', () => ({ default: () => null }))
vi.mock('../native-app/EquipmentControls', () => ({ default: () => null }))
vi.mock('../native-app/useEquipmentAdjustment', () => ({ useEquipmentAdjustment: () => ({ cancelPending: ui.cancel }) }))
vi.mock('../native-app/equipmentRanges', () => ({ useHasEquipmentControls: () => true }))
vi.mock('../native-app/useTrainingAwake', () => ({ trainingAwakeEnabled: () => true, useTrainingAwake() {} }))
vi.mock('../native-app/readingSelection', () => ({ readReadingSelection: () => [] }))
vi.mock('../native-app/workoutPreferences', () => ({ readCompact: () => false, readImperial: () => false }))

let root: Root
beforeEach(() => {
  vi.clearAllMocks()
  ui.picker = false
  ui.mounts = 0
  const ownerDocument = { nodeType: 9, addEventListener() {} }
  const window = { document: ownerDocument, HTMLIFrameElement: class {} }
  Object.assign(ownerDocument, { defaultView: window })
  vi.stubGlobal('window', window)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  root = createRoot({ nodeType: 1, tagName: 'DIV', addEventListener() {}, ownerDocument } as unknown as HTMLElement)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.unstubAllGlobals()
})

type Props = ComponentProps<typeof WorkoutConsole>
async function render(changes: Partial<Props['workout']> = {}, connected = true) {
  const workout = { state: 'running', active: true, metrics: { distance: 100 }, elapsed: 60,
    pause: ui.pause, finish: ui.finish, acknowledgeShort: ui.acknowledge, ...changes } as Props['workout']
  await act(async () => root.render(<WorkoutConsole machine="spin" name="bike" workout={workout} connected={connected}
    connecting={false} reconnect={ui.reconnect} settings={{ mode: 'free', seconds: 30, distance: 100,
      interval: { work: 30, rest: 30, rounds: 8 } }}/>))
}

async function tap(name: string) {
  expect(ui.buttons.has(name), name).toBe(true)
  await act(async () => ui.buttons.get(name)!())
}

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
