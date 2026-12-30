import { act, Children, isValidElement, useLayoutEffect, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import PowerSetup from '../native-app/PowerSetup'
import GoalSetup from '../native-app/GoalSetup'
import CustomIntervals from '../native-app/CustomIntervals'
import { customProgramKey, loadPrograms } from '../native-app/customProgram'
import { paletteFor, PaletteContext } from '../native-app/appTheme'
import { saveImperial } from '../native-app/workoutPreferences'
import english from '../src/i18n/locales/en.json'

type Button = { label: string; disabled?: boolean; onPress: () => void }
const ui = vi.hoisted(() => ({
  buttons: new Set<Button>(),
  name: undefined as ((text: string) => void) | undefined,
  alert: vi.fn(),
  labels: {} as Record<string, string>,
  texts: new Set<string>(),
  backgrounds: new Set<string>(),
  inputLabel: '',
  keyboard: '',
}))

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => ui.labels[key] ?? key }) }))
vi.mock('../native-app/WorkoutMusic', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/watch', () => ({ default: () => null }))
vi.mock('../src/context/DeviceContext', () => ({ useDevices: () => ({ devices: { heartRate: {} } }) }))
vi.mock('expo-crypto', () => ({ randomUUID: () => 'program-1' }))
vi.mock('../src/utils/auth', () => ({ currentUserId: () => 'member' }))
vi.mock('../native-app/DetailUI', () => ({ DetailHeader: () => null }))
vi.mock('../native-app/BottomSheet', () => ({
  BottomSheet: ({ children }: { children: (close: (done?: () => void) => void) => ReactNode }) => children(done => done?.()),
}))
vi.mock('react-native-svg', () => ({
  default: () => null, Circle: () => null, Defs: () => null, LinearGradient: () => null,
  Path: () => null, Rect: () => null, Stop: () => null,
}))
vi.mock('lucide-react-native/icons/arrow-left', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/plus', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/ellipsis', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/play', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/clock-3', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/grip-vertical', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/pencil-line', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/x', () => ({ default: () => null }))

// Keep React state, the editor hierarchy and the storage round-trip real. Expose
// the native controls in mount order so a sheet's Save button wins over its parent.
vi.mock('react-native', () => {
  const Container = ({ children, style }: { children: ReactNode; style?: { backgroundColor?: string } }) => {
    if (style?.backgroundColor) ui.backgrounds.add(style.backgroundColor)
    return children
  }
  const label = (nodes: ReactNode): string => Children.toArray(nodes).map(node =>
    isValidElement<{ children: ReactNode }>(node) ? label(node.props.children) : String(node)).join('')
  return {
    View: Container, ScrollView: Container, Modal: Container, KeyboardAvoidingView: Container, Keyboard: { dismiss() {} },
    Text: ({ children }: { children: ReactNode }) => { ui.texts.add(label(children)); return null },
    Platform: { OS: 'android' }, Alert: { alert: ui.alert }, StyleSheet: { create: (value: unknown) => value },
    AppState: { addEventListener: () => ({ remove() {} }) }, useWindowDimensions: () => ({ width: 409, height: 909 }),
    Animated: { View: Container, ScrollView: Container, event: vi.fn(), Value: class { interpolate() { return 1 } } },
    PanResponder: { create: () => ({ panHandlers: {} }) },
    Pressable({ children, accessibilityLabel, disabled, onPress }: Omit<Button, 'label'> & {
      children: ReactNode; accessibilityLabel?: string
    }) {
      useLayoutEffect(() => {
        const button = { label: accessibilityLabel ?? label(children), disabled, onPress }
        ui.buttons.add(button)
        return () => { ui.buttons.delete(button) }
      })
      return children
    },
    TextInput({ onChangeText, accessibilityLabel, keyboardAppearance }: {
      onChangeText: (text: string) => void; accessibilityLabel: string; keyboardAppearance: string
    }) {
      ui.inputLabel = accessibilityLabel
      ui.keyboard = keyboardAppearance
      useLayoutEffect(() => {
        ui.name = onChangeText
        return () => { ui.name = undefined }
      }, [onChangeText])
      return null
    },
  }
})

let root: Root
const onStart = vi.fn()
const key = customProgramKey('member', 'spin')
const page = <CustomIntervals machine="spin" onStart={onStart} onClose={vi.fn()} />
const button = (label: string) => Array.from(ui.buttons).findLast(item => item.label === label)
async function press(...labels: string[]) {
  for (const label of labels) {
    const item = button(label)
    if (!item || item.disabled) throw new Error('找不到可点按的按钮 ' + label)
    await act(async () => item.onPress())
  }
}

beforeEach(async () => {
  ui.labels = {}
  ui.backgrounds.clear()
  ui.texts.clear()
  vi.clearAllMocks()
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key), setItem: (k: string, v: string) => store.set(k, v) })
  const ownerDocument = { nodeType: 9, addEventListener() {} }
  const window = { document: ownerDocument, HTMLIFrameElement: class {} }
  Object.assign(ownerDocument, { defaultView: window })
  vi.stubGlobal('window', window)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  root = createRoot({ nodeType: 1, tagName: 'DIV', addEventListener() {}, ownerDocument } as unknown as HTMLElement)
  await act(async () => root.render(page))
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.unstubAllGlobals()
})

it('跑步机功率训练可取消，只有仍要运动才传递更新后的目标', async () => {
  await act(async () => root.render(<PowerSetup machine="treadmill" onStart={onStart} onClose={vi.fn()} />))
  await press('目标功率 +5 W', '训练时长 −1 分钟', '开始运动')
  const choices = ui.alert.mock.calls[0][2]
  expect(choices[0]).toMatchObject({ text: '取消', style: 'cancel' })
  expect(onStart).not.toHaveBeenCalled()
  expect(choices[1].text).toBe('仍要运动')
  choices[1].onPress()
  expect(onStart).toHaveBeenCalledWith(expect.objectContaining({ mode: 'time', seconds: 1140, powerWatts: 155 }))
})

it('英文英制目标弹层沿用深色主题，1.25 英里下发 2012 米', async () => {
  saveImperial(true)
  ui.labels = english
  const palette = paletteFor(true)
  await act(async () => root.render(<PaletteContext.Provider value={palette}>
    <GoalSetup machine="treadmill" onClose={vi.fn()} onWatch={vi.fn()} onStart={onStart}/>
  </PaletteContext.Provider>))
  await press(english['自定义'])
  expect(ui.inputLabel).toBe(english['距离'] + ' ' + english['英里'])
  expect(ui.keyboard).toBe('dark')
  expect(ui.backgrounds.has(palette.card)).toBe(true)
  await act(async () => ui.name!('1,25'))
  await press(english['开始运动'])
  expect(onStart).toHaveBeenCalledWith(expect.objectContaining({ mode: 'distance', distance: 2012 }))
})

it('英文自定义编辑器随主题切换，英制速度保存并重新打开仍是同一公制值', async () => {
  saveImperial(true)
  ui.labels = english
  const render = (dark: boolean) => act(async () => root.render(<PaletteContext.Provider value={paletteFor(dark)}>
    <CustomIntervals machine="treadmill" onClose={vi.fn()} onStart={onStart}/>
  </PaletteContext.Provider>))
  await render(true)
  await press(english['新建程序'], english['添加程序'], english['提高'] + ' ' + english['速度'])
  expect(ui.backgrounds.has(paletteFor(true).page)).toBe(true)
  expect(ui.texts.has('0.68')).toBe(true)
  await press(english['完成'], english['保存'])
  expect(ui.texts.has('0.68 mph')).toBe(true)
  expect(ui.keyboard).toBe('dark')
  await act(async () => ui.name!('Tempo'))
  await press(english['保存'])
  expect(loadPrograms(customProgramKey('member', 'treadmill'), 'treadmill')[0].segments[0].primary).toBe(1.1)
  await act(async () => root.render(null))
  ui.backgrounds.clear()
  saveImperial(false)
  await render(false)
  expect(ui.backgrounds.has(paletteFor(false).page)).toBe(true)
  await press(english['编辑程序'])
  expect(ui.texts.has('1.1 km/h')).toBe(true)
})

it('单车功率训练可按默认目标直接进入器械流程', async () => {
  await act(async () => root.render(<PowerSetup machine="spin" onStart={onStart} onClose={vi.fn()} />))
  await press('开始运动')
  expect(ui.alert).not.toHaveBeenCalled()
  expect(onStart).toHaveBeenCalledWith(expect.objectContaining({ mode: 'time', seconds: 1200, powerWatts: 60 }))
})

it('功率和时间按器械回读，未确认的更改不覆盖已保存值', async () => {
  const open = (machine: 'spin' | 'bike' | 'upright') => act(async () =>
    root.render(<PowerSetup machine={machine} onStart={onStart} onClose={vi.fn()} />))
  await open('spin')
  await press('目标功率 +5 W', '训练时长 −1 分钟', '开始运动', '目标功率 +5 W')
  for (const type of ['bike', 'upright'] as const) {
    await open(type)
    await press('开始运动')
    expect(onStart).toHaveBeenLastCalledWith(expect.objectContaining({ seconds: 1200, powerWatts: 60 }))
  }
  await open('spin')
  await press('开始运动')
  expect(onStart).toHaveBeenLastCalledWith(expect.objectContaining({ seconds: 1140, powerWatts: 65 }))
})

it('添加、复制和修改单车分段后命名保存，重新打开时按实际总时长开始训练', async () => {
  await press('新建程序', '添加程序', '完成', '编辑 1 热身', '复制')
  expect(ui.texts.has('阻力 (%)')).toBe(true)
  await press('编辑 2 热身', '编辑', '冲刺', '提高 时间', '提高 踏频', '提高 阻力', '完成')
  await press('编辑 2 冲刺', '复制', '编辑 3 冲刺', '删除', '保存')
  expect(button('保存')?.disabled).toBe(true)
  await act(async () => ui.name!('  午间骑行  '))
  await press('保存')
  const program = {
    id: 'program-1', machine: 'spin', name: '午间骑行',
    segments: [
      { kind: '热身', seconds: 15, primary: 50, secondary: 0 },
      { kind: '冲刺', seconds: 20, primary: 55, secondary: 10 },
    ],
  }
  expect(loadPrograms(key, 'spin')).toEqual([program])
  expect(onStart).not.toHaveBeenCalled()
  await act(async () => root.render(null))
  await act(async () => root.render(page))
  await press('开始运动 午间骑行')
  expect(onStart).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ mode: 'time', seconds: 35, program }))
})

it('空程序无法命名，放弃编辑不会写入程序，保存失败后可以保留草稿重试', async () => {
  await press('新建程序', '保存')
  expect(ui.name).toBeUndefined()
  await press('添加程序', '完成', '取消', '放弃')
  expect(button('添加程序')).toBeUndefined()
  expect(loadPrograms(key, 'spin')).toEqual([])
  await press('新建程序', '添加程序', '完成', '保存')
  await act(async () => ui.name!('重试保存'))
  vi.spyOn(localStorage, 'setItem').mockImplementationOnce(() => { throw new Error('full') })
  await press('保存')
  expect(ui.alert).toHaveBeenCalledWith('保存失败，请重试。')
  expect(loadPrograms(key, 'spin')).toEqual([])
  await press('保存')
  expect(loadPrograms(key, 'spin')[0]).toMatchObject({ name: '重试保存', segments: [{ kind: '热身', seconds: 15 }] })
})
