import { act, Children, isValidElement, useLayoutEffect, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import WorkoutSettings from '../native-app/WorkoutSettings'
import Settings from '../native-app/Settings'
import Security from '../native-app/Security'
import { readDisplay, readRange, readHeartAlert } from '../native-app/displayPrefs'
import { readImperial, readCompact } from '../native-app/workoutPreferences'
import { trainingAwakeEnabled } from '../native-app/useTrainingAwake'

type Control = {
  accessibilityLabel?: string
  accessibilityState?: { checked?: boolean }
  disabled?: boolean
  value?: string
  onPress?: () => void
  onChangeText?: (value: string) => void
  children?: ReactNode
}
const ui = vi.hoisted(() => ({
  store: new Map<string, string>(), readonly: false, unreadable: false, signedOut: false,
  user: { id: 'first' } as { id: string; phone?: string; passwordHash?: string },
  controls: new Map<string, Control>(), texts: new Set<string>(),
  wrap: ({ children }: { children: ReactNode }) => children,
  empty: () => null,
  alert: vi.fn(), lang: vi.fn(), clear: vi.fn(), size: vi.fn(),
  logout: vi.fn(), deleteAccount: vi.fn(), check: vi.fn(), sendCode: vi.fn(),
  props: { onLogout: vi.fn(), onTheme: vi.fn(), onHeart: vi.fn(), onClose: vi.fn(), onDelete: vi.fn() },
  security: { onLogout: vi.fn(), onClose: vi.fn(), onData: vi.fn(), onIdentities: vi.fn(), onLogin: vi.fn() },
}))

function text(children: ReactNode): string {
  return Children.toArray(children).map(child => isValidElement<{ children?: ReactNode }>(child)
    ? text(child.props.children) : String(child)).join('')
}
function ControlView(props: Control) {
  useLayoutEffect(() => {
    const label = props.accessibilityLabel || text(Children.toArray(props.children)[0]) || text(props.children)
    ui.controls.set(label, props)
    return () => { ui.controls.delete(label) }
  })
  return props.children
}
function TextView({ children }: { children: ReactNode }) {
  useLayoutEffect(() => {
    const value = text(children)
    ui.texts.add(value)
    return () => { ui.texts.delete(value) }
  })
  return null
}

vi.mock('react-native', () => ({
  ActivityIndicator: ui.empty, Switch: ui.empty, useWindowDimensions: () => ({ height: 407, width: 904 }),
  View: ui.wrap, Text: TextView, ScrollView: ui.wrap, TextInput: ControlView, Pressable: ControlView,
  StyleSheet: { create: (styles: object) => styles },
  Animated: { Value: class {}, View: ui.wrap, timing: () => ({ start() {}, stop() {} }) },
  Alert: { alert: ui.alert }, BackHandler: { addEventListener: () => ({ remove() {} }) },
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'zh-CN' } }) }))
vi.mock('../src/i18n', () => ({ getLangSetting: () => 'system', LANGS: [{ code: 'en', label: 'English' }], setLanguage: ui.lang }))
vi.mock('../src/platform/localData', () => ({ localData: {
  getItem(key: string) {
    if (ui.unreadable) throw Error('storage')
    return ui.store.get(key) ?? null
  },
  setItem(key: string, value: string) {
    if (ui.readonly) throw Error('storage')
    ui.store.set(key, value)
  },
} }))
vi.mock('../src/utils/auth', () => ({
  getSessionUser: () => ui.signedOut ? null : ui.user, isCloudAuthed: () => true, logoutAccount: ui.logout, deleteAccount: ui.deleteAccount,
  maskPhone: (v: string) => v, maskEmail: (v: string) => v, sendSecurityCode: ui.sendCode,
}))
vi.mock('../native-app/accountAccess', () => ({ checkAccount: ui.check }))
vi.mock('../native-app/useCodeCooldown', () => ({ useCodeCooldown: () => ({ seconds: 0, start() {} }) }))
vi.mock('lucide-react-native/icons/arrow-left', () => ({ default: ui.empty }))
vi.mock('../native-app/BottomSheet', () => ({ BottomSheet: ({ children, onClose }: {
  children: (close: () => void) => ReactNode; onClose: () => void
}) => children(onClose) }))
vi.mock('../src/context/DeviceContext', () => ({ useDevices: () => ({ devices: { heartRate: {
  connected: true, name: 'HRS', metrics: { heartRate: 115 },
} } }) }))
vi.mock('../native-app/videoCache', () => ({ readVideoCache: ui.size, clearVideoCache: ui.clear }))
vi.mock('expo-keep-awake', () => ({}))
vi.mock('lucide-react-native/icons/chevron-down', () => ({ default: ui.empty }))
vi.mock('lucide-react-native/icons/check', () => ({ default: ui.empty }))
vi.mock('lucide-react-native/icons/chevron-right', () => ({ default: ui.empty }))
vi.mock('lucide-react-native/icons/x', () => ({ default: ui.empty }))
vi.mock('lucide-react-native/icons/shield-check', () => ({ default: ui.empty }))
vi.mock('lucide-react-native/icons/heart-pulse', () => ({ default: ui.empty }))
vi.mock('lucide-react-native/icons/music', () => ({ default: ui.empty }))

let root: Root
beforeEach(() => {
  vi.resetAllMocks()
  ui.user = { id: 'first' }
  ui.readonly = false
  ui.signedOut = false
  ui.unreadable = false
  ui.store.clear()
  ui.size.mockReturnValue(1048576)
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

async function open(deletion = false) {
  await act(async () => root.render(null))
  await act(async () => root.render(deletion ? <Security deletion {...ui.security}/> : <Settings {...ui.props}/>))
}
function control(label: string) {
  const value = ui.controls.get(label)
  if (!value) throw Error(label + ' missing from ' + [...ui.controls.keys()].join(', '))
  return value
}
async function press(...labels: string[]) {
  for (const label of labels) {
    const button = control(label)
    expect(button.disabled).toBeFalsy()
    expect(button.onPress).toBeTypeOf('function')
    await act(async () => { await button.onPress!() })
  }
}
async function type(label: string, value: string) {
  await act(async () => control(label).onChangeText!(value))
}
async function confirm(label: string) {
  const button = ui.alert.mock.lastCall?.[2].find((item: { text: string }) => item.text === label)
  expect(button).toBeDefined()
  await act(async () => { await button.onPress?.() })
}

it('更改五项偏好，卸载并重新进入后从存储还原，主题通知根页面', async () => {
  await open()
  await press('测量单位', '英制', '主题色', '深色', '时间格式', '12 小时制', '语音播报', '屏幕常亮')
  expect(ui.props.onTheme).toHaveBeenCalledOnce()
  expect(readDisplay()).toEqual({ dark: true, hour12: true, voice: true })
  expect(readImperial()).toBe(true)
  expect(trainingAwakeEnabled()).toBe(false)
  await open()
  for (const name of ['英制', '深色', '12 小时制']) expect(ui.texts.has(name)).toBe(true)
  expect(control('语音播报').accessibilityState?.checked).toBe(true)
  expect(control('屏幕常亮').accessibilityState?.checked).toBe(false)
})

it.each([['时间格式', '12 小时制'], ['主题色', '深色'], ['测量单位', '英制']])('%s 写入失败保留面板，恢复后重试', async (menu, choice) => {
  await open()
  ui.readonly = true
  await press(menu, choice)
  expect(ui.alert).toHaveBeenCalledWith('保存失败，请重试。')
  expect(control(choice).accessibilityState?.checked).toBe(false)
  expect(ui.props.onTheme).not.toHaveBeenCalled()
  ui.readonly = false
  await press(choice)
  expect(ui.controls.has(choice)).toBe(false)
  await open()
  expect(ui.texts.has(choice)).toBe(true)
})

it('常亮、语音写入失败保留原值，设置页不提供试听', async () => {
  await open()
  ui.readonly = true
  await press('屏幕常亮', '语音播报')
  expect(ui.alert).toHaveBeenCalledTimes(2)
  expect(control('屏幕常亮').accessibilityState?.checked).toBe(true)
  expect(control('语音播报').accessibilityState?.checked).toBe(false)
  expect(ui.controls.has('试听')).toBe(false)
  expect(readDisplay().voice).toBe(false)
})

it('跟随系统可辨识，语言加载失败回退，重试成功才关闭列表', async () => {
  ui.lang.mockResolvedValue(undefined).mockRejectedValueOnce(Error('offline'))
  await open()
  expect(ui.texts.has('跟随系统')).toBe(true)
  await press('语言', 'English')
  expect(ui.lang.mock.calls).toEqual([['en']])
  expect(ui.texts.has('语言切换失败，请重试。')).toBe(true)
  expect(control('跟随系统').accessibilityState?.checked).toBe(true)
  await press('English')
  expect(ui.controls.has('English')).toBe(false)
  expect(ui.texts.has('English')).toBe(true)
})

it('心率接入读数、拒绝不完整或非法区间，保存失败允许重试，关闭仍记忆并隔离账号', async () => {
  await open()
  await press('心率设置')
  expect(ui.texts.has('115')).toBe(true)
  for (const [low, high] of [['90', ''], ['0', '110'], ['1e2', '120'], ['110', '110'], ['170', '155'], ['80', '256']]) {
    await type('下限', low)
    await type('上限', high)
    expect(control('心率区间提醒').disabled).toBe(true)
    await press('保存')
    expect(ui.alert).toHaveBeenLastCalledWith('请输入有效的心率区间，下限需小于上限。')
    expect(readRange('first')).toBeUndefined()
  }
  await type('下限', '90')
  await type('上限', '130')
  ui.readonly = true
  await press('心率区间提醒', '保存')
  expect(ui.alert).toHaveBeenLastCalledWith('保存失败，请重试。')
  ui.readonly = false
  await press('保存')
  expect(ui.texts.has('90–130 bpm · 关')).toBe(true)
  expect(readHeartAlert('first')).toBe(false)
  ui.user = { id: 'second' }
  await open()
  await press('心率设置')
  expect(control('下限').value).toBe('')
  expect(readRange('first')).toEqual({ low: 90, high: 130 })
  ui.user = { id: 'first' }
  await open()
  await press('心率设置', '心率区间提醒', '保存')
  expect(readHeartAlert('first')).toBe(true)
  await press('心率设置', '清空', '关闭', '心率设置')
  expect(control('上限').value).toBe('130')
  await press('清空', '保存')
  expect(readRange('first')).toBeUndefined()
  await press('心率设置', '心率设备HRS')
  expect(ui.props.onHeart).toHaveBeenCalledOnce()
})

it('清理缓存需二次确认，异常或回读非零均不显示成功，仅操作视频缓存', async () => {
  ui.store.set('records', 'untouched')
  await open()
  await press('清除缓存')
  expect(ui.alert.mock.lastCall?.[1]).toContain('仅清除视频缓存')
  await confirm('取消')
  expect(ui.clear).not.toHaveBeenCalled()
  ui.clear.mockRejectedValueOnce(Error('in use'))
  for (const size of [1048576, 120, undefined, 0]) {
    ui.size.mockReturnValue(size)
    await press('清除缓存')
    await confirm('清除缓存')
    expect(ui.alert).toHaveBeenLastCalledWith(size === 0 ? '视频缓存已清除' : '清除失败，请稍后重试')
  }
  expect(ui.texts.has('0.00 MB')).toBe(true)
  expect(ui.store.get('records')).toBe('untouched')
})

it('退出登录支持取消和失败重试，注销入口不直接注销', async () => {
  await open()
  await press('注销账号')
  expect(ui.props.onDelete).toHaveBeenCalledOnce()
  expect(ui.deleteAccount).not.toHaveBeenCalled()
  await press('退出登录')
  await confirm('取消')
  expect(ui.logout).not.toHaveBeenCalled()
  ui.logout.mockRejectedValueOnce(Error('retry')).mockImplementationOnce(async () => { ui.signedOut = true })
  await press('退出登录')
  await confirm('退出登录')
  expect(ui.props.onLogout).not.toHaveBeenCalled()
  expect(ui.texts.has('退出失败，请重试。')).toBe(true)
  await press('退出登录')
  await confirm('退出登录')
  expect(ui.props.onLogout).toHaveBeenCalledOnce()
})

it('没有密码和联系方式时提供备份和绑定入口，禁止直接注销或向空号码发码', async () => {
  await open(true)
  await press('数据管理导出备份', '登录方式去绑定')
  expect(ui.security.onData).toHaveBeenCalledOnce()
  expect(ui.security.onIdentities).toHaveBeenCalledOnce()
  expect(ui.controls.has('身份验证码')).toBe(false)
  expect(control('注销账号').disabled).toBe(true)
  expect(ui.deleteAccount).not.toHaveBeenCalled()
})

it('验证码必须满六位，取消和校验失败不退出，成功后才完成注销', async () => {
  ui.user.phone = 'mock'
  ui.sendCode.mockResolvedValueOnce({ cooldown: 10 })
  await open(true)
  await press('发送身份验证码')
  expect(ui.sendCode).toHaveBeenCalledWith('first', 'phone')
  await type('身份验证码', '12345')
  expect(control('注销账号').disabled).toBe(true)
  await type('身份验证码', '123456')
  await press('注销账号')
  await confirm('取消')
  expect(ui.deleteAccount).not.toHaveBeenCalled()
  ui.deleteAccount.mockRejectedValueOnce(Error('code'))
  await press('注销账号')
  await confirm('确认注销')
  expect(ui.security.onLogout).not.toHaveBeenCalled()
  await press('注销账号')
  await confirm('确认注销')
  expect(ui.deleteAccount).toHaveBeenCalledWith('first', undefined, { channel: 'phone', code: '123456' })
  expect(ui.security.onLogout).toHaveBeenCalledOnce()
})

it('使用当前密码确认，账号切换后不得继续注销', async () => {
  ui.user.passwordHash = 'present'
  await open(true)
  expect(control('注销账号').disabled).toBe(true)
  await type('当前密码', 'mock')
  await press('注销账号')
  ui.check.mockImplementationOnce(() => { throw Error('changed') })
  await confirm('确认注销')
  expect(ui.deleteAccount).not.toHaveBeenCalled()
  expect(ui.security.onLogout).not.toHaveBeenCalled()
})

it('运动中切换单位和跑道主题必须成功保存，失败时留在选项中供重试', async () => {
  const onUnits = vi.fn(), onCompact = vi.fn()
  await act(async () => root.render(<WorkoutSettings awake imperial={false} compact={false}
    onAwake={vi.fn()} onUnits={onUnits} onCompact={onCompact} onClose={vi.fn()} onMusic={vi.fn()}/>))
  ui.readonly = true
  await press('测量单位', '英制')
  expect(onUnits).not.toHaveBeenCalled()
  ui.readonly = false
  await press('英制')
  expect(onUnits).toHaveBeenCalledWith(true)
  expect(readImperial()).toBe(true)
  ui.readonly = true
  await press('主题切换', '简约主题', '确认')
  expect(onCompact).not.toHaveBeenCalled()
  expect(ui.alert).toHaveBeenCalledTimes(2)
  ui.readonly = false
  await press('确认')
  expect(onCompact).toHaveBeenCalledWith(true)
  expect(readCompact()).toBe(true)
})

it('打开臂带连接面板时暂时收起输入框，返回后保留未保存的区间', async () => {
  await open()
  await press('心率设置')
  await type('下限', '100')
  await type('上限', '135')
  await press('心率设备HRS')
  await act(async () => root.render(<Settings {...ui.props} heartPickerOpen/>))
  expect(ui.controls.has('下限')).toBe(false)
  await act(async () => root.render(<Settings {...ui.props} heartPickerOpen={false}/>))
  expect(control('下限').value).toBe('100')
  expect(control('上限').value).toBe('135')
  expect(readRange('first')).toBeUndefined()
  await press('保存')
  expect(readRange('first')).toEqual({ low: 100, high: 135 })
})

it('确认退出时账号已切换，或退出请求结束后仍有会话，均不能跳至登录', async () => {
  await open()
  await press('退出登录')
  ui.user = { id: 'second' }
  await confirm('退出登录')
  expect(ui.logout).not.toHaveBeenCalled()
  await open()
  await press('退出登录')
  await confirm('退出登录')
  expect(ui.logout).toHaveBeenCalledOnce()
  expect(ui.props.onLogout).not.toHaveBeenCalled()
})

it('本机无法读写时不能用默认值误判为保存成功', async () => {
  await open()
  await press('主题色', '深色', '主题色')
  ui.readonly = true
  ui.unreadable = true
  await press('浅色')
  expect(ui.alert).toHaveBeenCalledWith('保存失败，请重试。')
  expect(control('深色').accessibilityState?.checked).toBe(true)
  await press('关闭', '心率设置', '清空', '保存')
  expect(ui.alert).toHaveBeenCalledTimes(2)
  expect(ui.controls.has('上限')).toBe(true)
})

it('语言加载期间禁用返回和重复选择，完成后恢复操作', async () => {
  let finish!: () => void
  const loading = new Promise<void>(resolve => { finish = resolve })
  ui.lang.mockReturnValueOnce(loading)
  await open()
  await press('语言', 'English')
  expect(control('返回').disabled).toBe(true)
  expect(control('English').disabled).toBe(true)
  expect(control('跟随系统').disabled).toBe(true)
  await act(async () => { finish(); await loading })
  expect(control('返回').disabled).toBe(false)
  expect(ui.controls.has('跟随系统')).toBe(false)
  expect(ui.lang).toHaveBeenCalledOnce()
})
