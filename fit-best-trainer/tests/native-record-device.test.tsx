import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { createInstance } from 'i18next'
import english from '../src/i18n/locales/en.json'
import { PaletteContext, paletteFor } from '../native-app/appTheme'
import Records from '../native-app/Records'
import MachineResult from '../native-app/MachineResult'
import type { MachineSession } from '../src/types'

const state = vi.hoisted(() => ({ imperial: false, colors: new Set<string>() }))
const translator = createInstance()
await translator.init({ lng: 'zh-CN', fallbackLng: false, keySeparator: false, resources: { en: { translation: english } } })
beforeEach(async () => {
  await translator.changeLanguage('zh-CN')
  state.imperial = false
  state.colors.clear()
})

vi.mock('react-native', () => {
  const content = ({ children, style }: { children: ReactNode; style?: object }) => {
    for (const item of [style].flat()) {
      if (item?.color) state.colors.add(item.color)
      if (item?.backgroundColor) state.colors.add(item.backgroundColor)
    }
    return <>{children}</>
  }
  return {
    View: content, Text: content, Pressable: content, ScrollView: content, Modal: content,
    StyleSheet: { create: (styles: object) => styles },
    FlatList: ({ data, renderItem }: { data: unknown[]; renderItem: (props: { item: unknown }) => ReactNode }) =>
      data.map((item, i) => <article key={i}>{renderItem({ item })}</article>),
  }
})
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: { children: ReactNode }) => <main>{children}</main> }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: translator.t.bind(translator) }) }))
vi.mock('../src/i18n', () => ({ default: { t: (key: string) => key } }))
vi.mock('../src/api', () => ({ fetchSessions: vi.fn() }))
vi.mock('../src/utils/auth', () => ({
  currentUserId: () => 'test', getSessionUser: () => ({ id: 'test' }), isCloudAccount: () => false,
}))
vi.mock('../src/utils/storage', () => ({ loadJSON: (key: string, fallback: unknown) =>
  key === 'fitbest:workout-imperial' ? state.imperial : fallback }))
vi.mock('../native-app/useSportMachines', () => ({ useSportMachines: () => [{ type: 'spin', name: '室内单车' }] }))
vi.mock('../native-app/useSportOverview', () => ({ useSportOverview: () => {
  const record = { app: 'cardio', machine: 'spin', mode: 'free', date: '2026-12-21T10:00:00Z',
    durationSec: 600, distanceM: 2000, calories: 20, avgSpeed: 12, avgHr: 0, cadence: 90, power: 0 }
  return { online: true, all: [{ ...record, id: 'new', bluetoothName: 'FIT-BIKE 07' }, { ...record, id: 'old' }] }
} }))
vi.mock('../native-app/RecordChart', () => ({ default: () => null, RecordStamp: () => null }))
vi.mock('../native-app/SportIcons', () => ({ MachineIcon: () => null }))
vi.mock('lucide-react-native/icons/chevron-down', () => ({ default: () => null }))
vi.mock('../native-app/SportPreview', () => ({ SportPreview: () => null }))
vi.mock('lucide-react-native/icons/medal', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/circle-plus', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/clipboard-list', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/arrow-left', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/ellipsis', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/user-round', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/bluetooth', () => ({ default: () => '[Bluetooth]' }))

const session: MachineSession = { id: 'local', machine: 'spin', mode: 'free', completed: false,
  date: '2026-12-25T00:00:00Z', durationSec: 20, distanceM: 10, avgSpeed: 1.8,
  calories: 2, cadence: 30, avgHr: 0, power: 0 }

it('当次报告先展示蓝牙图标和名称，再显示距离，保留热量目标并隐藏同步提示', () => {
  const pending: MachineSession = { ...session, bluetoothName: 'Bike A', syncState: 'pending' }
  const settings = { mode: 'free' as const, calories: 100, distance: 0, seconds: 0, interval: { work: 30, rest: 30, rounds: 8 } }
  const html = renderToStaticMarkup(<MachineResult session={pending} settings={settings} onBack={vi.fn()} onRecords={vi.fn()} />)
  expect(html).toMatch(/运动报告\s*\[Bluetooth\]\s*Bike A\s*0\.01/)
  expect(html.match(/\[Bluetooth\]/g)).toHaveLength(1)
  expect(html.match(/Bike A/g)).toHaveLength(1)
  for (const text of ['00:20', '目标 100 千卡', '提前结束', '完成']) {
    expect(html).toContain(text)
  }
  expect(html).not.toMatch(/蓝牙名称|保存|同步|FIT-BIKE 07|快速开始|目标达成/)
})

it.each([
  ['未记录蓝牙名', session],
  ['蓝牙名为空且同步失败', { ...session, bluetoothName: '', syncState: 'failed' }],
] as const)('%s 时，报告不显示蓝牙图标、占位或同步提示', (_, record) => {
  const html = renderToStaticMarkup(<MachineResult session={record} onBack={vi.fn()} onRecords={vi.fn()} />)
  expect(html).toMatch(/运动报告\s*0\.01/)
  expect(html).not.toMatch(/\[Bluetooth\]|蓝牙名称|保存|同步|FIT-BIKE/)
})

it('记录卡和详情显示器械类型与当次蓝牙名，旧记录只显示器械类型', () => {
  const render = (id: string) => renderToStaticMarkup(<Records onClose={vi.fn()} initialId={id} />).split('<main>')
  const [list, detail] = render('new')
  expect(list.match(/室内单车 · 快速开始/g)).toHaveLength(2)
  expect(list.match(/蓝牙名称\s+FIT-BIKE 07/g)).toHaveLength(1)
  expect(detail).toContain('室内单车')
  expect(detail).toMatch(/蓝牙名称\s+FIT-BIKE 07/)
  const [, previous] = render('old')
  expect(previous).toContain('室内单车')
  expect(previous).not.toMatch(/蓝牙名称|FIT-BIKE/)
})

it('深色英文报告同步换算距离、速度、配速和新版目标，切回公制保持原记录不变', async () => {
  const record: MachineSession = { ...session, machine: 'treadmill', mode: 'distance', sportTypeCode: 2,
    targetType: 1, targetValue: 1.609, distanceM: 1609, durationSec: 600, avgSpeed: 9.654 }
  const render = (dark: boolean) => renderToStaticMarkup(<PaletteContext.Provider value={paletteFor(dark)}>
    <MachineResult session={record} onBack={vi.fn()} onRecords={vi.fn()} />
  </PaletteContext.Provider>)
  await translator.changeLanguage('en')
  state.imperial = true
  const html = render(true)
  for (const value of [english['运动报告'], '1.00 mi', '6 mph', '10:00 /mi', 'Goal 1 mi']) expect(html).toContain(value)
  expect(html).not.toMatch(/km|公里|配速|运动报告/)
  const dark = paletteFor(true)
  for (const color of [dark.page, dark.card, dark.text, dark.muted]) expect(state.colors).toContain(color)
  state.colors.clear()
  state.imperial = false
  const metric = render(false)
  for (const value of ['1.61 km', '9.65 km/h', '6:13 /km', 'Goal 1.609 km']) expect(metric).toContain(value)
  expect(state.colors).toContain(paletteFor(false).card)
  expect(record.distanceM).toBe(1609)
})
