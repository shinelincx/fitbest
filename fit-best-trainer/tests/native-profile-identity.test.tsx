import { act, useLayoutEffect, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ProfileIdentity from '../native-app/ProfileIdentity'
import { getSessionUser } from '../src/utils/auth'
import { identityChange, profileToday, profileMetricValue } from '../native-app/profileFields'
import { saveImperial } from '../native-app/workoutPreferences'

type Button = { label: string; disabled?: boolean; onPress?: () => void; value?: string }
const ui = vi.hoisted(() => ({
  buttons: new Map<string, Button>(),
  pick: vi.fn(),
  type: vi.fn<(s: string) => void>(),
  adjust: vi.fn<(n: number) => void>(),
  selectDate: vi.fn<(_: unknown, date: Date) => void>(),
  wrap: ({ children }: { children: ReactNode }) => children,
}))

// Keep the account client and the component's state real. Only replace native controls and I/O.
function Button(props: Button) {
  useLayoutEffect(() => {
    ui.buttons.set(props.label, props)
    return () => { ui.buttons.delete(props.label) }
  })
  return null
}

vi.mock('../src/i18n', () => ({ default: { t: (s: string) => s } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (s: string) => s }) }))
vi.mock('../native-app/profileAvatar', () => ({ pickProfileAvatar: ui.pick, CameraPermissionError: class extends Error {} }))
vi.mock('../native-app/DetailUI', () => ({ detailStyles: {}, detailStylesFor: () => ({}) }))
vi.mock('../native-app/ServiceUI', () => ({ ServiceButton: Button }))
vi.mock('../native-app/BottomSheet', () => ({
  BottomSheet: ({ children, onClose }: { children: (close: () => void) => ReactNode; onClose: () => void }) => children(onClose),
}))
vi.mock('../native-app/ProfilePickers', () => ({
  AgeWheel: ({ onChange }: { onChange: typeof ui.adjust }) => { ui.adjust = onChange; return null },
  BodyRuler: ({ onChange }: { onChange: typeof ui.adjust }) => { ui.adjust = onChange; return null },
}))
vi.mock('lucide-react-native/icons/chevron-right', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/x', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/mars', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/venus', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/circle', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/camera', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/user-round', () => ({ default: () => null }))
vi.mock('@react-native-community/datetimepicker', () => ({
  default: ({ onValueChange }: { onValueChange: typeof ui.selectDate }) => { ui.selectDate = onValueChange; return null },
}))
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }))
vi.mock('react-native', () => ({
  Platform: { OS: 'android' }, StyleSheet: { create: (v: object) => v },
  useWindowDimensions: () => ({ width: 407, height: 904 }), Keyboard: { dismiss: vi.fn() },
  View: ui.wrap, Text: () => null, Image: () => null,
  Pressable: ({ accessibilityLabel, accessibilityValue, disabled, onPress }: {
    accessibilityLabel: string; accessibilityValue?: { text: string }; disabled?: boolean; onPress: () => void
  }) => <Button label={accessibilityLabel} value={accessibilityValue?.text} onPress={onPress} disabled={disabled}/>,
  TextInput: ({ onChangeText }: { onChangeText: typeof ui.type }) => { ui.type = onChangeText; return null },
}))

const fetcher = vi.fn()
const account = { id: 'test-owner', nickname: '云端', heightCm: 170, weightKg: 60, identities: {}, hasPassword: false }
const photo = 'data:image/jpeg;base64,YWJj'
let root: Root
const json = (data: object) => new Response(JSON.stringify(data))

async function open() {
  fetcher.mockResolvedValueOnce(json(account))
  await act(async () => root.render(<ProfileIdentity/>))
  expect(fetcher).toHaveBeenLastCalledWith(expect.stringMatching(/\/api\/v1\/me$/), expect.objectContaining({ method: 'GET' }))
  expect(ui.buttons.get('昵称')?.value).toBe('云端')
}

async function press(...labels: string[]) {
  for (const label of labels) {
    const button = ui.buttons.get(label)
    if (button?.disabled || !button?.onPress) throw Error('不可点击 ' + label)
    await act(async () => button.onPress?.())
  }
}

function expectPatch(body: object) {
  expect(fetcher).toHaveBeenLastCalledWith(expect.stringMatching(/\/api\/v1\/me$/),
    expect.objectContaining({ method: 'PATCH', body: JSON.stringify(body) }))
}

beforeEach(() => {
  fetcher.mockReset()
  ui.pick.mockReset()
  const data = new Map([
    ['fitbest:session', JSON.stringify('cloud:' + account.id)],
    ['fitbest:access', 'header.' + btoa(JSON.stringify({ sub: account.id })) + '.signature'],
    ['fitbest:cloud-account', JSON.stringify({ ...account, nickname: '旧缓存' })],
  ])
  vi.stubGlobal('localStorage', { getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value), removeItem: (key: string) => data.delete(key) })
  vi.stubGlobal('fetch', fetcher)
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

it('英制展示用英尺和磅，未调整不回写，调整后使用公制保存单一字段', async () => {
  expect(saveImperial(true)).toBe(true)
  await open()
  expect(ui.buttons.get('身高')?.value).toBe('5.6 英尺')
  expect(ui.buttons.get('体重')?.value).toBe('132.3 lb')
  await press('身高', '确定', '体重', '确定')
  expect(fetcher).toHaveBeenCalledTimes(1)
  await press('身高')
  await act(async () => ui.adjust(profileMetricValue('heightCm', 6, true)))
  fetcher.mockResolvedValueOnce(json({ ...account, heightCm: 182.9 }))
  await press('确定')
  expectPatch({ heightCm: 182.9 })
  await press('体重')
  await act(async () => ui.adjust(profileMetricValue('weightKg', 150, true)))
  fetcher.mockResolvedValueOnce(json({ ...account, weightKg: 68 }))
  await press('确定')
  expectPatch({ weightKg: 68 })
})

it('相册裁切后自动保存头像，服务端返回后才刷新账号', async () => {
  await open()
  ui.pick.mockResolvedValue(photo)
  const saving = Promise.withResolvers<Response>()
  fetcher.mockReturnValueOnce(saving.promise)
  await press('更换头像', '从相册选取')
  expect(ui.pick).toHaveBeenCalledWith('library')
  expectPatch({ avatar: photo })
  expect(getSessionUser()?.avatar).toBeUndefined()
  expect(ui.buttons.get('拍照')?.disabled).toBe(true)
  await act(async () => saving.resolve(json({ ...account, avatar: photo, nickname: '服务器更新' })))
  expect(getSessionUser()?.avatar).toBe(photo)
  expect(ui.buttons.get('昵称')?.value).toBe('服务器更新')
  expect(ui.buttons.has('从相册选取')).toBe(false)
})

it('取消头像菜单、拍照、选图或关闭未确定的编辑面板都不会发出写请求', async () => {
  await open()
  await press('更换头像', '取消')
  expect(ui.pick).not.toHaveBeenCalled()
  ui.pick.mockResolvedValue(undefined)
  await press('更换头像', '拍照')
  expect(ui.pick).toHaveBeenCalledWith('camera')
  await press('更换头像', '从相册选取')
  expect(ui.pick).toHaveBeenCalledWith('library')
  await press('身高')
  await act(async () => ui.adjust(178))
  await press('关闭', '体重')
  await act(async () => ui.adjust(60))
  await press('确定')
  expect(ui.buttons.get('身高')?.value).toBe('170 厘米')
  expect(fetcher).toHaveBeenCalledTimes(1)
})

it('获取资料失败后可重新加载，保存失败保留照片供重试', async () => {
  fetcher.mockRejectedValueOnce(new TypeError('offline'))
  await act(async () => root.render(<ProfileIdentity/>))
  expect(ui.buttons.has('更换头像')).toBe(false)
  fetcher.mockResolvedValueOnce(json(account)).mockRejectedValueOnce(new TypeError('offline'))
  ui.pick.mockResolvedValue(photo)
  await press('重试', '更换头像', '拍照')
  expectPatch({ avatar: photo })
  expect(getSessionUser()?.avatar).toBeUndefined()
  fetcher.mockResolvedValueOnce(json({ ...account, avatar: photo }))
  await press('重试')
  expectPatch({ avatar: photo })
  expect(getSessionUser()?.avatar).toBe(photo)
  expect(ui.pick).toHaveBeenCalledTimes(1)
})

it('点击性别卡立即保存，保密选项只清空性别', async () => {
  await open()
  fetcher.mockResolvedValueOnce(json({ ...account, gender: 'female' }))
  await press('性别', '女')
  expectPatch({ gender: 'female' })
  expect(ui.buttons.get('性别')?.value).toBe('女')
  fetcher.mockResolvedValueOnce(json({ ...account, gender: null }))
  await press('性别', '保密')
  expectPatch({ clear: ['gender'] })
  expect(ui.buttons.get('性别')?.value).toBe('保密')
})

it('昵称、年龄滚轮和身高体重标尺逐项确定后才发起写入', async () => {
  await open()
  expect([...ui.buttons.keys()]).toEqual(['更换头像', '昵称', '年龄', '性别', '身高', '体重'])
  for (const [label, draft, patch, expected] of [
    ['昵称', ' 用户 ', { nickname: '用户' }, '用户'],
    ['年龄', 34, { birthYear: profileToday().getFullYear() - 34 }, '34'],
    ['身高', 172, { heightCm: 172 }, '172 厘米'],
    ['体重', 63.1, { weightKg: 63.1 }, '63.1 千克'],
  ] as const) {
    const before = fetcher.mock.calls.length
    await press(label)
    if (typeof draft === 'string') await act(async () => ui.type(draft))
    else await act(async () => ui.adjust(draft))
    expect(fetcher.mock.calls).toHaveLength(before)
    fetcher.mockResolvedValueOnce(json({ ...account, ...patch }))
    await press('确定')
    expectPatch(patch)
    expect(ui.buttons.get(label)?.value).toBe(expected)
  }
})

it('年龄面板支持修改完整生日，选择日期后仍需确定', async () => {
  await open()
  await press('年龄', '修改生日')
  await act(async () => ui.selectDate({}, new Date(2000, 1, 29)))
  expect(fetcher).toHaveBeenCalledTimes(1)
  fetcher.mockResolvedValueOnce(json({ ...account, birthDate: '2000-02-29', birthYear: 2000 }))
  await press('确定')
  expectPatch({ birthDate: '2000-02-29' })
  expect(getSessionUser()?.birthDate).toBe('2000-02-29')
})

it('拒绝越界、无效日期和额外小数，不接受其他账号的保存响应', async () => {
  await open()
  for (const [field, draft] of [
    ['nickname', ' '], ['nickname', 'a'.repeat(21)], ['gender', 'unknown'],
    ['birthDate', '2001-02-29'], ['birthDate', '2100-01-01'], ['birthDate', '1899-01-01'],
    ['heightCm', '49.9'], ['heightCm', '250.1'], ['weightKg', '20.55'], ['weightKg', '301'],
  ] as const) {
    const change = identityChange(getSessionUser()!, field, draft, new Date(2026, 0, 1))
    expect(change.error).toBeTruthy()
    expect(change.patch).toBeUndefined()
  }
  await press('昵称')
  await act(async () => ui.type('修改'))
  fetcher.mockResolvedValueOnce(json({ ...account, id: 'wrong', nickname: '修改' }))
  await press('确定')
  expect(getSessionUser()?.nickname).toBe('云端')
  expect(ui.buttons.get('确定')?.disabled).toBe(false)
})
