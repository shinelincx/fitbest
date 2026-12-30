import Module, { createRequire } from 'node:module'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { paletteFor, PaletteContext } from '../native-app/appTheme'
import { DetailHeader } from '../native-app/DetailUI'
import { TabIcon } from '../native-app/SportIcons'
import { ShowHeader } from '../native-app/ShowHeader'
import { ServiceRow, ServiceSheet } from '../native-app/ServiceUI'
import Profile from '../native-app/Profile'
import Health from '../native-app/Health'
import { SportDrawer } from '../native-app/SportDrawer'
import Challenges from '../native-app/Challenges'
import Security from '../native-app/Security'
import Identities from '../native-app/Identities'
import DataManagement from '../native-app/DataManagement'
import ProfileRanking, { MachinePicker } from '../native-app/ProfileRanking'
import ProfileAwards from '../native-app/ProfileAwards'
import ProfileFeedback from '../native-app/ProfileFeedback'
import { BodyRuler } from '../native-app/ProfilePickers'

const prefs = vi.hoisted(() => ({ imperial: false }))
vi.mock('../native-app/workoutPreferences', () => ({ readImperial: () => prefs.imperial }))
vi.mock('../native-app/WorkoutNumber', () => ({ default: ({ children }: { children: ReactNode }) => <b>{children}</b> }))
vi.mock('expo-application', () => ({ nativeApplicationVersion: '1.0.6' }))
vi.mock('../src/platform/appUpdates', () => ({}))
vi.mock('lucide-react-native/icons/arrow-up-from-line', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/plus', () => ({ default: () => null }))

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'zh-CN' } }) }))
vi.mock('../src/i18n', () => ({}))
vi.mock('../src/utils/auth', () => ({
  getSessionUser: () => ({ id: 'test', phone: '138****0000', email: 'a***@example.com' }),
  isCloudAuthed: () => true, currentUserId: () => 'test', maskPhone: (value: string) => value, maskEmail: (value: string) => value,
}))
vi.mock('expo-document-picker', () => ({}))
vi.mock('expo-file-system', () => ({}))
vi.mock('expo-sharing', () => ({}))
vi.mock('../src/api', () => ({}))
vi.mock('../native-app/backup', () => ({}))
vi.mock('../native-app/accountAccess', () => ({}))
vi.mock('../native-app/useCodeCooldown', () => ({ useCodeCooldown: () => ({ seconds: 0 }) }))
vi.mock('lucide-react-native/icons/shield-check', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/user-round', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/upload', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/download', () => ({ default: () => null }))
vi.mock('../src/utils/storage', () => ({ loadJSON: () => 'spin' }))
vi.mock('../src/context/DeviceContext', () => ({ useDevices: () => ({ devices: { heartRate: { connected: false } } }) }))
vi.mock('../src/api/client', () => ({}))
vi.mock('../src/hooks/useTrainingOverview', () => ({}))
vi.mock('../src/mock/data', () => ({ EXTERNAL_APPS: [{ id: 'hyrox', name: 'HYROX' }] }))
vi.mock('../native-app/exploreCatalog', () => ({ useExploreCatalog: () => ({ data: [], loading: false }) }))
vi.mock('../native-app/MyPlans', () => ({}))
vi.mock('../native-app/useSportOverview', () => ({
  useSportOverview: () => ({ counted: [], time: new Date(2026, 11, 21), todayIndex: 0, loading: false, refreshing: false }),
}))
vi.mock('../native-app/useSportMachines', () => ({ useSportMachines: () => [{ type: 'spin', name: '动感单车' }] }))
vi.mock('../native-app/ProfilePreview', () => ({ default: () => null }))
vi.mock('../native-app/displayPrefs', () => ({ readDisplay: () => ({ hour12: false }) }))
vi.mock('../native-app/showMachines', () => ({ selectedSport: (items: unknown[]) => items[0] }))
vi.mock('../native-app/recordDetails', () => ({}))
vi.mock('../native-app/Records', () => ({}))
vi.mock('../native-app/DailyGoals', () => ({}))
vi.mock('../native-app/dailyGoalSettings', () => ({ readDailyGoals: () => ({ calories: 700, minutes: 30, steps: 8000 }) }))
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
  SafeAreaView: ({ children }: { children: ReactNode }) => <>{children}</>,
}))
vi.mock('@react-native-community/datetimepicker', () => ({}))
vi.mock('lucide-react-native/icons/scan-line', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/target', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/settings', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/check', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/apple', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/calendar-days', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/chevron-left', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/clipboard-list', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/flame', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/footprints', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/utensils-crossed', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/triangle-right', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/award', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/trophy', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/external-link', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/arrow-left', () => ({ default: ({ color }: { color: string }) => <i data-back={color}/> }))
vi.mock('lucide-react-native/icons/chevron-down', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/chevron-right', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/x', () => ({ default: () => null }))
vi.mock('react-native-svg', () => ({
  default: ({ stroke }: { stroke: string }) => <i data-stroke={stroke}/>,
  Circle: () => null, Path: () => null, Rect: () => null, G: () => null,
  Defs: () => null, LinearGradient: () => null, Stop: () => null,
  Ellipse: () => null, RadialGradient: () => null, Text: () => null,
}))
vi.mock('react-native', () => {
  function flatten(style: unknown): { color?: string; backgroundColor?: string } {
    if (typeof style === 'function') return flatten(style({ pressed: false }))
    if (Array.isArray(style)) return Object.assign({}, ...style.map(flatten))
    return style && typeof style === 'object' ? style : {}
  }
  function View({ style, children, keyboardShouldPersistTaps }: { style?: unknown; children?: ReactNode; keyboardShouldPersistTaps?: string }) {
    const { color, backgroundColor } = flatten(style)
    return <div data-bg={backgroundColor} data-fg={color} data-taps={keyboardShouldPersistTaps}>{children}</div>
  }
  function TextInput({ style, placeholderTextColor }: { style: unknown; placeholderTextColor: string }) {
    const { color, backgroundColor } = flatten(style)
    return <input data-bg={backgroundColor} data-fg={color} data-hint={placeholderTextColor}/>
  }
  return { View, TextInput, Image: () => null, ImageBackground: View, Pressable: View, Text: View, ScrollView: View,
    useWindowDimensions: () => ({ height: 800, width: 390 }),
    Modal: View, RefreshControl: View, StyleSheet: { create: (x: object) => x } }
})
vi.mock('../native-app/BottomSheet', async () => {
  const { View } = await import('react-native')
  return {
    BottomSheet: ({ style, avoidKeyboard, children }: { style: object; avoidKeyboard: boolean; children: () => ReactNode }) =>
      <section data-avoid={avoidKeyboard}><View style={style}>{children()}</View></section>,
  }
})

// Metro resolves native image imports to numbers, which Node does not do.
const assets = createRequire(import.meta.url)
const images = ['fitbest-about.png', 'course.jpg', 'coach.jpg', 'plan.jpg', 'scenic.jpg', 'login-runner.png', 'login-motion.jpg']
  .map(name => assets.resolve('../native-app/art/' + name))
  .map(id => ({ id, original: assets.cache[id] }))
beforeAll(() => {
  for (const { id } of images) assets.cache[id] = Object.assign(new Module(id), { exports: 1, loaded: true })
})
afterAll(() => {
  for (const { id, original } of images) {
    if (original) assets.cache[id] = original
    else delete assets.cache[id]
  }
})

function render(dark: boolean, content: ReactNode) {
  return renderToStaticMarkup(<PaletteContext.Provider value={paletteFor(dark)}>{content}</PaletteContext.Provider>)
}

it.each([true, false])('我的二级页面及器械选择器的内容随主题切换 %s', async dark => {
  const { default: ProfileServices } = await import('../native-app/ProfileServices')
  const palette = paletteFor(dark)
  for (const [page, label] of [['about', '公司'], ['sync', 'Strava'], ['help', '新手指南']] as const) {
    const markup = render(dark, <ProfileServices page={page} onClose={vi.fn()}/>)
    expect(markup).toContain(`data-bg="${palette.card}"`)
    expect(markup).toContain(`data-fg="${palette.text}">${label}`)
  }
  const picker = render(dark, <MachinePicker catalog={[{ type: 'spin', name: '动感单车' }]}
    value="spin" onSelect={vi.fn()} onClose={vi.fn()} />)
  expect(picker).toContain(`data-bg="${palette.card}"`)
  expect(picker).toContain(`data-fg="${palette.text}">动感单车`)
  const feedback = render(dark, <ProfileFeedback onClose={vi.fn()}/>)
  expect(feedback).toContain(`data-fg="${palette.text}">您的反馈类型`)
})

it.each([true, false])('身高体重标尺、排行榜和勋章在深色下也跟随公英制 %s', imperial => {
  prefs.imperial = imperial
  try {
    const ranking = render(true, <ProfileRanking onClose={vi.fn()}/>)
    expect(ranking).toContain(`data-fg="${paletteFor(true).muted}">${imperial ? 'mi' : 'km'}`)
    const awards = render(true, <ProfileAwards days={0} count={0} sessions={[]}/>)
    expect(awards).toContain(`data-fg="${paletteFor(true).text}">${imperial ? '6.21 mi' : '10 km'}`)
    const height = render(true, <BodyRuler field="heightCm" value={170} onChange={vi.fn()}/>)
    const weight = render(true, <BodyRuler field="weightKg" value={60} onChange={vi.fn()}/>)
    expect(height).toContain(imperial ? '<b>5.6</b>' : '<b>170</b>')
    expect(weight).toContain(imperial ? '<b>132.3</b>' : '<b>60.0</b>')
  } finally {
    prefs.imperial = false
  }
})

it.each([true, false])('注销验证、登录方式、备份页能看清验证码、选中联系方式、操作和提示 %s', dark => {
  const palette = paletteFor(dark)
  const security = render(dark, <Security deletion onClose={vi.fn()} onLogin={vi.fn()}
    onLogout={vi.fn()} onData={vi.fn()} onIdentities={vi.fn()}/>)
  const identities = render(dark, <Identities onClose={vi.fn()} onLogin={vi.fn()}/>)
  const backup = render(dark, <DataManagement onClose={vi.fn()}/>)
  for (const markup of [security, identities, backup]) {
    expect(markup).toContain(`data-bg="${palette.page}"`)
    expect(markup).toContain(`data-bg="${palette.card}"`)
    expect(markup).toContain(`data-back="${palette.text}"`)
  }
  expect(security).toContain(`data-bg="${palette.selected}"><div data-fg="${palette.text}">● 138****0000`)
  expect(security).toContain(`data-bg="${palette.subtle}" data-fg="${palette.text}" data-hint="${palette.muted}"`)
  expect(security).toContain(`data-fg="${palette.accent}">发送身份验证码`)
  expect(identities).toContain(`data-fg="${palette.muted}">a***@example.com`)
  expect(backup).toContain(`data-fg="${palette.text}">导出备份`)
  expect(backup).toContain(`data-fg="${palette.accent}">清空训练记录`)
})

it.each([true, false])('个人中心、计划、健康及器械抽屉的页面底色、卡片和标题会一起切换 %s', async dark => {
  const { default: CyclingPlans } = await import('../native-app/CyclingPlans')
  const palette = paletteFor(dark)
  const bike = { type: 'spin' as const, name: '动感单车', short: '', tagline: '', description: '', tips: [],
    unit: 'km' as const, targetTimes: [], targetDistances: [] }
  const screens = [
    { label: '我的计划', page: <Profile navigate={vi.fn()} onClose={vi.fn()} onScrollTop={vi.fn()} readScrollTop={() => 0}/> },
    { label: '每日目标', page: <Health navigate={vi.fn()}/> },
    { label: '概览', page: <CyclingPlans onProfile={vi.fn()}/> },
    { label: '设备类型', page: <SportDrawer catalog={[bike]} choose={vi.fn()} onClose={vi.fn()}/> },
  ]
  for (const { page, label } of screens) {
    const markup = render(dark, page)
    expect(markup).toContain(`data-bg="${palette.page}"`)
    expect(markup).toContain(`data-bg="${palette.card}"`)
    expect(markup).toContain(`data-fg="${palette.text}">${label}`)
  }
})

it.each([true, false])('运动快捷入口和挑战标题跟随主题，封面保留独立的前景色 %s', async dark => {
  const { default: Home } = await import('../native-app/Home')
  const palette = paletteFor(dark)
  const home = render(dark, <Home onMachine={vi.fn()} onMode={vi.fn()} onExplore={vi.fn()} onWatch={vi.fn()} navigate={vi.fn()}/>)
  expect(home).toContain(`data-fg="${palette.text}">快速开始`)
  expect(home).toContain('data-fg="white">功率训练')
  const challenges = render(dark, <Challenges navigate={vi.fn()}/>)
  expect(challenges).toContain(`data-bg="${palette.page}"`)
  expect(challenges).toContain(`data-fg="${palette.text}">赛事训练`)
  expect(challenges).toContain('data-bg="#fff"><div data-fg="#070707">查看详情')
})

it.each([true, false])('页面标题与选中、未选中的底栏图标跟随深色设置 %s', dark => {
  const palette = paletteFor(dark)
  for (const name of ['home', 'plan', 'challenge', 'health'] as const) {
    const markup = render(dark, <>
      <ShowHeader title={name} onProfile={vi.fn()}/>
      <TabIcon name={name} active/>
      <TabIcon name={name} active={false}/>
    </>)
    expect(markup).toContain(`data-fg="${palette.text}">${name}`)
    expect(markup).toContain(`data-stroke="${palette.text}"`)
    expect(markup).toContain(`data-stroke="${palette.muted}"`)
  }
})

it('详情页标题与返回键不会被浅色页面底色覆盖', () => {
  const palette = paletteFor(true)
  const markup = render(true, <DetailHeader title="健康" onBack={vi.fn()} dark surface="page"/>)
  expect(markup).toContain(`data-bg="${palette.page}"`)
  expect(markup).toContain(`data-fg="${palette.text}">健康`)
  expect(markup).toContain(`data-back="${palette.text}"`)
})

it.each([true, undefined])('设置弹层和菜单只在显式开启时使用深色，并允许键盘弹起时点击 %s', dark => {
  const palette = paletteFor(!!dark)
  const markup = render(true, <ServiceSheet dark={dark} title="设置" onClose={vi.fn()} avoidKeyboard>
    <ServiceRow dark={dark} label="单位" value="公制" />
  </ServiceSheet>)
  expect(markup).toContain('data-avoid="true"')
  expect(markup).toContain('data-taps="handled"')
  expect(markup).toContain(`data-bg="${palette.page}"`)
  expect(markup).toContain(`data-fg="${palette.text}">设置`)
  expect(markup).toContain(`data-fg="${palette.text}">单位`)
  expect(markup).toContain(`data-fg="${palette.muted}">公制`)
})

it.each([true, false])('正文与次要文字在页面、卡片和输入框上均保持可读对比度 %s', dark => {
  const palette = paletteFor(dark)
  function luminance(hex: string) {
    const [r, g, b] = [1, 3, 5].map(i => {
      const v = parseInt(hex.slice(i, i + 2), 16) / 255
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  for (const bg of [palette.page, palette.card, palette.subtle]) {
    for (const fg of [palette.text, palette.muted]) {
      const a = luminance(bg)
      const b = luminance(fg)
      expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toBeGreaterThanOrEqual(4.5)
    }
  }
})
