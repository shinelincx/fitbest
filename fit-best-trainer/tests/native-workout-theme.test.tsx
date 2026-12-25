import type { ComponentProps, ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import WorkoutTheme from '../native-app/WorkoutTheme'
import { readCompact, readImperial, saveCompact, saveImperial } from '../native-app/workoutPreferences'
import { localData } from '../src/platform/localData'

const presses: (() => void)[] = []
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('../src/utils/auth', () => ({ currentUserId: vi.fn() }))
vi.mock('lucide-react-native/icons/heart-pulse', () => ({ default: () => null }))
vi.mock('react-native-svg', () => ({ default: () => null, Defs: () => null, Rect: () => null,
  LinearGradient: () => null, Stop: () => null }))
vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
  StyleSheet: { create: (styles: object) => styles },
  useWindowDimensions: () => ({ width: 904, height: 407 }),
  Text: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  View: ({ children, accessibilityValue }: { children: ReactNode; accessibilityValue?: { now: number } }) =>
    <div data-progress={accessibilityValue?.now}>{children}</div>,
  Pressable: ({ children, onPress }: { children: ReactNode; onPress: () => void }) => {
    presses.push(onPress)
    return <button>{children}</button>
  },
}))

afterEach(() => {
  presses.length = 0
  vi.restoreAllMocks()
})

it('remembers theme and display units independently and ignores corrupt stored preferences', () => {
  const data = new Map<string, string>()
  vi.spyOn(localData, 'getItem').mockImplementation(key => data.get(key) ?? null)
  vi.spyOn(localData, 'setItem').mockImplementation((key, value) => { data.set(key, value) })
  expect([readCompact(), readImperial()]).toEqual([false, false])
  saveCompact(true)
  expect([readCompact(), readImperial()]).toEqual([true, false])
  saveImperial(true)
  saveCompact(false)
  expect([readCompact(), readImperial()]).toEqual([false, true])
  for (const key of data.keys()) data.set(key, '"true"')
  expect([readCompact(), readImperial()]).toEqual([false, false])
})

type Props = ComponentProps<typeof WorkoutTheme>
function render(settings: Partial<Props['settings']>, extras: Partial<Omit<Props, 'settings'>> = {}) {
  const workout = {
    elapsed: 30, metrics: { distance: 804.672, calories: 25 }, liveHeartRate: 117,
    goal: { progress: 50 }, interval: { round: 2, phase: 'rest', remain: 7 },
  } as Props['workout']
  return renderToStaticMarkup(<WorkoutTheme machine="treadmill" workout={workout} selection={[]}
    imperial={false} onPick={vi.fn()} onControl={vi.fn()}
    settings={{ mode: 'free', seconds: 60, distance: 1609.344, interval: { work: 30, rest: 10, rounds: 4 }, ...settings }}
    {...extras}/>)
}

it('retains five selectable readings, live heart rate and controls in the compact layout', () => {
  const onPick = vi.fn()
  const onControl = vi.fn()
  const html = render({}, { onPick, onControl, selection: ['power', 'time', 'distance', 'speed', 'calories'] })
  expect(html).toMatch(/功率.*时长.*距离.*速度.*热量.*控制中心/)
  expect(html).toContain('117')
  expect(html).not.toContain('data-progress')
  expect(presses).toHaveLength(6)
  for (const press of presses) press()
  expect(onPick.mock.calls).toEqual([[0], [1], [2], [3], [4]])
  expect(onControl).toHaveBeenCalledOnce()
})

it('shows live goal progress even when the corresponding reading is not selected', () => {
  const html = render({ mode: 'distance' }, { imperial: true, target: '1609 m' })
  expect(html).toContain('data-progress="50"')
  expect(html).toContain('0.50 / 1 mi')
  expect(render({ mode: 'time' })).toContain('00:30 / 01:00')
  expect(render({ calories: 50 })).toContain('25.0 / 50 千卡')
  expect(render({ mode: 'interval' })).toContain('2 / 4  休息 00:07')
})

it('自定义训练显示当前分段和段内倒计时，进度条仍按整段训练计算', () => {
  const html = render({ mode: 'time', seconds: 60, program: {
    id: 'custom', name: '变速训练', machine: 'spin', segments: [
      { kind: '热身', seconds: 20, primary: 50, secondary: 0 },
      { kind: '冲刺', seconds: 25, primary: 95, secondary: 60 },
      { kind: '冷却阶段', seconds: 15, primary: 55, secondary: 10 },
    ],
  } }, { machine: 'spin', target: '01:00' })
  expect(html).toContain('训练分段')
  expect(html).toContain('2 / 3  冲刺 · 95 rpm · 阻力 60% 00:15')
  expect(html).toContain('data-progress="50"')
})
