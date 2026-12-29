import Module, { createRequire } from 'node:module'
import { act, Children, isValidElement, useLayoutEffect, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { expo } from '../native-app/app.json'

type Control = {
  accessibilityLabel?: string
  accessibilityRole?: string
  accessibilityState?: { checked?: boolean; selected?: boolean }
  disabled?: boolean
  onPress: () => void
  children?: ReactNode
}
const ui = vi.hoisted(() => ({
  build: { applicationId: '', nativeApplicationVersion: '' },
  controls: new Map<string, Control>(),
  texts: new Set<string>(),
  wrap: ({ children }: { children: ReactNode }) => children,
  empty: () => null,
  authorize: vi.fn(), login: vi.fn(), signedIn: vi.fn(), alert: vi.fn(), check: vi.fn(),
}))

function text(node: ReactNode): string {
  return Children.toArray(node).map(child => isValidElement<{ children?: ReactNode }>(child)
    ? text(child.props.children) : String(child)).join('')
}

function Pressable(props: Control) {
  useLayoutEffect(() => {
    const label = props.accessibilityRole === 'checkbox' ? 'checkbox' : props.accessibilityLabel || text(props.children)
    ui.controls.set(label, props)
    return () => { ui.controls.delete(label) }
  })
  return props.children
}

function Text({ children }: { children: ReactNode }) {
  useLayoutEffect(() => {
    const value = text(children)
    ui.texts.add(value)
    return () => { ui.texts.delete(value) }
  })
  return null
}

vi.mock('expo-application', () => ui.build)
vi.mock('react-native', () => ({
  Platform: { OS: 'android' }, StyleSheet: { create: (styles: object) => styles },
  Keyboard: { dismiss: vi.fn() }, Alert: { alert: ui.alert }, BackHandler: { addEventListener: () => ({ remove() {} }) },
  useWindowDimensions: () => ({ width: 393, height: 852 }),
  Pressable, Text, TextInput: ui.empty, View: ui.wrap, ScrollView: ui.wrap, Modal: ui.wrap,
  StatusBar: ui.empty, Image: ui.empty, ActivityIndicator: ui.empty,
}))
vi.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ui.wrap, useSafeAreaInsets: () => ({ top: 44, left: 0, right: 0, bottom: 24 }),
}))
vi.mock('react-native-svg', () => ({
  default: ui.empty, Defs: ui.empty, LinearGradient: ui.empty, Path: ui.empty, Rect: ui.empty, Stop: ui.empty,
}))
vi.mock('lucide-react-native/icons/check', () => ({ default: ui.empty }))
vi.mock('lucide-react-native/icons/arrow-left', () => ({ default: ui.empty }))
vi.mock('lucide-react-native/icons/circle-question-mark', () => ({ default: ui.empty }))
vi.mock('lucide-react-native/icons/eye', () => ({ default: ui.empty }))
vi.mock('lucide-react-native/icons/eye-off', () => ({ default: ui.empty }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('../native-app/LoginMotion', () => ({ default: ui.empty }))
vi.mock('../native-app/LoginFeedback', () => ({ default: ui.empty }))
vi.mock('../native-app/DetailUI', () => ({ detailStyles: {}, DetailHeader: ui.empty }))
vi.mock('../native-app/ServiceUI', () => ({ ServiceSheet: ui.empty }))
vi.mock('../native-app/VerificationEntry', () => ({ default: ui.empty }))
vi.mock('../native-app/useCodeCooldown', () => ({ useCodeCooldown: () => ({ seconds: 0 }) }))
vi.mock('../native-app/accountAccess', () => ({ checkAccount: ui.check }))
const social = vi.hoisted(() => ({ authorizeSocial: vi.fn(), availableProviders: vi.fn(async (): Promise<string[]> => []) }))
vi.mock('../native-app/socialAuth', () => social)
vi.mock('../native-app/wechatAuth', () => ({ authorizeWechat: ui.authorize }))
vi.mock('../src/utils/auth', () => ({ loginWithWechatCode: ui.login, normalizeEmail: (value: string) => value }))
vi.mock('../src/api', () => ({ flushMachineSessions: async () => {} }))

let root: Root
// Metro 将 require(PNG) 转成资源编号。仅替换欢迎页的图标，避免 Node 按 JS 解析。
const assets = createRequire(import.meta.url)
const icon = assets.resolve('../native-assets/icon-foreground.png')
const original = assets.cache[icon]
beforeEach(() => {
  vi.resetModules()
  vi.resetAllMocks()
  const ownerDocument = { nodeType: 9, addEventListener() {} }
  const window = { document: ownerDocument, HTMLIFrameElement: class {} }
  Object.assign(ownerDocument, { defaultView: window })
  vi.stubGlobal('window', window)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  assets.cache[icon] = Object.assign(new Module(icon), { exports: 1, loaded: true })
  root = createRoot({ nodeType: 1, tagName: 'DIV', addEventListener() {}, ownerDocument } as unknown as HTMLElement)
})
afterEach(async () => {
  await act(async () => root.unmount())
  if (original) assets.cache[icon] = original
  else delete assets.cache[icon]
  vi.unstubAllGlobals()
})

async function open(applicationId = 'com.fitbest.www', version = expo.version + '-wechat') {
  ui.build.applicationId = applicationId
  ui.build.nativeApplicationVersion = version
  const { default: Account } = await import('../native-app/Account')
  await act(async () => root.render(<Account onSignedIn={ui.signedIn} onRecover={vi.fn()}/>))
  expectWelcome()
}

function expectWelcome() {
  expect([...ui.controls.keys()].sort()).toEqual(['账号注册', '登录'].sort())
  for (const label of ['微信一键登录', '我同意 FitBest 的', '隐私政策', '用户协议']) {
    expect(ui.texts.has(label)).toBe(false)
  }
}

it('requires consent and stops after social authorization without signing in', async () => {
  social.availableProviders.mockResolvedValueOnce(['google', 'apple'])
  await open()
  await press('登录', '使用 Google 登录')
  expect(social.authorizeSocial).not.toHaveBeenCalled()
  social.authorizeSocial.mockResolvedValueOnce('cancelled').mockResolvedValueOnce('authorized')
  await press('checkbox', '使用 Apple 登录')
  expect(ui.alert).not.toHaveBeenCalled()
  await press('使用 Google 登录')
  expect(ui.alert).toHaveBeenCalledWith('功能仍在完善中')
  expect(ui.signedIn).not.toHaveBeenCalled()
  expect(ui.login).not.toHaveBeenCalled()
})

function expectForm(entry: string, tab: string, wechat = true) {
  expect(ui.texts.has(entry === '账号注册' ? '注册' : '登录')).toBe(true)
  expect(ui.controls.get(tab)?.accessibilityState?.selected).toBe(true)
  expect(ui.controls.get('checkbox')?.accessibilityRole).toBe('checkbox')
  for (const label of ['隐私政策', '用户协议']) expect(ui.controls.get(label)?.accessibilityRole).toBe('link')
  expect(ui.texts.has('微信一键登录')).toBe(false)
  expect(ui.texts.has('其他登录方式')).toBe(wechat)
  expect(ui.controls.has('微信一键登录')).toBe(wechat)
  if (wechat) {
    const control = ui.controls.get('微信一键登录')
    expect(control?.accessibilityRole).toBe('button')
    expect(isValidElement(control?.children)).toBe(true)
    expect(text(control?.children)).toBe('')
  }
  expect(ui.controls.has('微信授权登录')).toBe(false)
}

async function press(...labels: string[]) {
  for (const label of labels) {
    const control = ui.controls.get(label)
    if (!control || control.disabled) throw Error('不可点击 ' + label + '，当前按钮 ' + [...ui.controls.keys()].join('、'))
    await act(async () => control.onPress())
  }
}

const forms = [['登录', '手机'], ['登录', '邮箱'], ['账号注册', '手机'], ['账号注册', '邮箱']] as const

it.each(forms)('%s 的%s表单默认不勾协议，勾选后才可微信一键登录', async (entry, tab) => {
  await open()
  await press(entry, tab)
  expectForm(entry, tab)
  expect(ui.controls.get('checkbox')?.accessibilityState?.checked).toBe(false)
  await press('微信一键登录')
  expect(ui.texts.has('请先阅读并同意用户协议与隐私政策')).toBe(true)
  expect(ui.authorize).not.toHaveBeenCalled()
  expect(ui.login).not.toHaveBeenCalled()
  ui.authorize.mockResolvedValueOnce('test-code')
  ui.login.mockResolvedValueOnce({ account: { id: 'owner' } })
  await press('checkbox')
  expect(ui.controls.get('checkbox')?.accessibilityState?.checked).toBe(true)
  expect(ui.texts.has('请先阅读并同意用户协议与隐私政策')).toBe(false)
  await press('微信一键登录')
  expect(ui.authorize).toHaveBeenCalledTimes(1)
  expect(ui.login).toHaveBeenCalledWith('test-code', 'trainer-android')
  expect(ui.check).toHaveBeenCalledWith('owner')
  expect(ui.signedIn).toHaveBeenCalledTimes(1)
})

it.each(forms)('%s 的%s表单授权后需补绑，返回原表单且不建立登录会话', async (entry, tab) => {
  await open()
  ui.authorize.mockResolvedValueOnce('test-code')
  ui.login.mockResolvedValueOnce({ bindTicket: 'test-ticket' })
  await press(entry, tab, 'checkbox', '微信一键登录')
  expect(ui.texts.has('绑定手机号')).toBe(true)
  expect(ui.controls.has('微信一键登录')).toBe(false)
  await press('返回')
  expectForm(entry, tab)
  expect(ui.signedIn).not.toHaveBeenCalled()
})

it('取消微信授权保留原表单，返回欢迎页再进入另一表单需重新同意协议', async () => {
  await open()
  ui.authorize.mockResolvedValueOnce(null)
  await press('账号注册', '邮箱', 'checkbox', '微信一键登录')
  expectForm('账号注册', '邮箱')
  expect(ui.login).not.toHaveBeenCalled()
  expect(ui.signedIn).not.toHaveBeenCalled()
  expect(ui.alert).not.toHaveBeenCalled()
  await press('返回')
  expectWelcome()
  await press('登录')
  expectForm('登录', '手机')
  expect(ui.controls.get('checkbox')?.accessibilityState?.checked).toBe(false)
})

it('同包名 Metro 开发版在登录和注册表单显示微信，欢迎页不显示', async () => {
  await open('com.fitbest.www', expo.version + '-metro')
  for (const [entry, tab] of forms) {
    await press(entry, tab)
    expectForm(entry, tab)
    await press('返回')
    expectWelcome()
  }
})

it.each(['com.ifitbest.app', 'com.fitbest.www'])('%s 常规包隐藏微信，注册登录仍可进入', async applicationId => {
  await open(applicationId, expo.version)
  for (const [entry, tab] of forms) {
    await press(entry, tab)
    expectForm(entry, tab, false)
    await press('返回')
    expectWelcome()
  }
})
