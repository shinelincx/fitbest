import { act, Fragment, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import CourseList from '../native-app/CourseList'
import type { Course } from '../native-app/course'
import { paletteFor, PaletteContext } from '../native-app/appTheme'

const ui = vi.hoisted(() => {
  const buttons = new Map<string, () => void>()
  const texts = new Set<string>()
  const empty = () => null
  return { empty, icon: { default: empty }, wrap: ({ children }: { children: ReactNode }) => children,
    buttons, texts, courses: [] as Course[], save: vi.fn(), imperial: false, sheetColor: '' }
})
vi.mock('../native-app/courseArt', () => ({ courseArt: { program: 1, interval: 2, scenic: 3 } }))
vi.mock('react-native', () => ({
  View: ui.wrap, ScrollView: ui.wrap, Text: ({children}: {children: ReactNode}) => { ui.texts.add(String(children)); return null },
  Image: Object.assign(() => null, { resolveAssetSource: () => undefined }), StatusBar: ui.empty, ActivityIndicator: ui.empty,
  useWindowDimensions: () => ({ width: 400, height: 850 }), BackHandler: { addEventListener: () => ({ remove() {} }) },
  StyleSheet: { create: (value: object) => value },
  FlatList: ({ data, renderItem }: { data: Course[]; renderItem: (o: {item: Course}) => ReactNode }) =>
    data.map(item => <Fragment key={item.id}>{renderItem({ item })}</Fragment>),
  Pressable: ({ children, accessibilityLabel, onPress, disabled }: {
    children: ReactNode; accessibilityLabel?: string; onPress: () => void; disabled?: boolean
  }) => {
    if (!disabled && accessibilityLabel) ui.buttons.set(accessibilityLabel, onPress)
    return children
  },
}))
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: ui.wrap, useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }))
vi.mock('react-native-svg', () => ({ default: ui.empty, Defs: ui.empty, G: ui.empty, Rect: ui.empty, LinearGradient: ui.empty, Stop: ui.empty }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (s: string) => s }) }))
vi.mock('../src/context/DeviceContext', () => ({ useDevices: () => ({ devices: { heartRate: {} } }) }))
vi.mock('../src/utils/auth', () => ({ currentUserId: () => 'tester' }))
vi.mock('../src/utils/storage', () => ({ loadJSON: (key: string) => key === 'fitbest:workout-imperial' ? ui.imperial : [], saveJSON: ui.save }))
vi.mock('../src/utils/stats', () => ({ formatDuration: String }))
vi.mock('../native-app/DetailUI', () => ({ detailStyles: {} }))
vi.mock('../native-app/Explore', () => ({ ExploreFilter: ui.empty }))
vi.mock('../native-app/BottomSheet', () => ({ BottomSheet: ({ children, style, onClose }: {
  children: (close: () => void) => ReactNode; style: { backgroundColor: string }; onClose: () => void
}) => {
  ui.sheetColor = style.backgroundColor
  return children(onClose)
} }))
vi.mock('../native-app/exploreCatalog', () => ({
  useExploreCatalog: () => ({ courses: ui.courses }), levels: [], catalogDuration: () => 0,
}))
vi.mock('lucide-react-native/icons/arrow-left', () => ui.icon)
vi.mock('lucide-react-native/icons/heart', () => ui.icon)
vi.mock('lucide-react-native/icons/list-filter', () => ui.icon)
vi.mock('lucide-react-native/icons/ellipsis', () => ui.icon)
vi.mock('lucide-react-native/icons/timer', () => ui.icon)
vi.mock('lucide-react-native/icons/watch', () => ui.icon)
vi.mock('lucide-react-native/icons/chart-no-axes-column-increasing', () => ui.icon)

it.each(['program', 'interval'] as const)('%s 课程详情直接开练，返回后可以查看收藏', kind => {
  const start = vi.fn()
  ui.imperial = kind === 'interval'
  const palette = paletteFor(ui.imperial)
  const course: Course = { kind, title: '测试训练', id: kind, repeats: 2, stages: [
    { phase: 'work', by: 'time', target: 60, intensity: { metric: 'speed_kmh', min: 8, max: 16 } },
    { phase: 'recovery', by: 'distance', target: 100 },
  ] }
  ui.courses = [course, { ...course, id: 'other', title: '其他类型', kind: kind === 'program' ? 'interval' : 'program' }]
  const ownerDocument = { nodeType: 9, addEventListener() {} }
  const window = { document: ownerDocument, HTMLIFrameElement: class {} }
  Object.assign(ownerDocument, { defaultView: window })
  vi.stubGlobal('window', window)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const root = createRoot({ nodeType: 1, tagName: 'DIV', addEventListener() {}, ownerDocument } as unknown as HTMLElement)
  ui.buttons.clear()
  ui.texts.clear()
  const tap = (name: string) => act(() => {
    const button = Array.from(ui.buttons.entries()).find(([label]) => label.startsWith(name))
    expect(button, name).toBeDefined()
    if (name !== '开始运动') ui.buttons.clear()
    ui.texts.clear()
    button![1]()
  })
  try {
    act(() => root.render(<PaletteContext.Provider value={palette}>
      <CourseList kind={kind} machine="treadmill" onStart={start} onClose={vi.fn()} onWatch={vi.fn()}/>
    </PaletteContext.Provider>))
    expect(ui.texts.has('其他类型')).toBe(false)
    tap('测试训练')
    expect(ui.texts.has('概览')).toBe(true)
    expect(ui.texts.has('下载')).toBe(false)
    tap('更多')
    expect(ui.sheetColor).toBe(palette.card)
    const description = Array.from(ui.texts).join(' ')
    expect(description).toContain(ui.imperial ? '0.124 mi' : '0.2 km')
    expect(description).toContain(ui.imperial ? '329 ft' : '100 m')
    expect(description).toContain(ui.imperial ? '5–9.9 mph' : '8–16 km/h')
    tap('关闭')
    tap('收藏')
    expect(ui.save).toHaveBeenCalledWith('fitbest:course-favorites:tester:treadmill:' + kind, [kind])
    tap('开始运动')
    expect(start).toHaveBeenCalledOnce()
    expect(start).toHaveBeenCalledWith(course)
    tap('返回')
    tap('我的收藏')
    expect(ui.texts.has('测试训练')).toBe(true)
  } finally { act(() => root.unmount()); vi.unstubAllGlobals() }
})
