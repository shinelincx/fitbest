import { act, useLayoutEffect, type ReactElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import EquipmentControls from '../native-app/EquipmentControls'
import { useEquipmentAdjustment } from '../native-app/useEquipmentAdjustment'
import type { DeviceState } from '../src/context/DeviceContext'

type Button = { press?: () => void; longPress?: () => void; release?: () => void; text: string }
const buttons = new Map<string, Button>()

it('follows explicit levels once per stage and cancels stale writes without a panel', async () => {
  const write = context.setResistanceTarget
  const metrics = { resistance: 1 }
  context.devices.spin = {
    connected: true, running: true, deviceId: 'bike', name: 'bike',
    metrics, resistanceRange: { min: 1, max: 16, step: 1 },
  }
  function Course({ index, metric, min, paused }: { index: number; metric: string; min: number; paused: boolean }) {
    useEquipmentAdjustment('spin', paused, false, {
      cursor: { index, seconds: 0, meters: 0 },
      stage: { by: 'time', target: 10, phase: 'work', intensity: { metric, min, max: min + 1 } },
    })
    return null
  }
  async function enter(index: number, min: number, metric = 'level', paused = false) {
    await act(async () => root.render(<Course index={index} min={min} metric={metric} paused={paused}/>))
  }
  const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(60) })
  await enter(0, 2)
  await flush()
  expect(write).toHaveBeenCalledExactlyOnceWith('spin', 2, expect.any(Function))
  metrics.resistance = 9
  await enter(0, 2)
  await flush()
  await enter(1, 6)
  await flush()
  expect(write).toHaveBeenLastCalledWith('spin', 7, expect.any(Function))
  await enter(2, 2)
  await enter(3, 4, 'cadence_rpm')
  await flush()
  await enter(4, 17)
  await flush()
  await enter(5, 8)
  await flush()
  await enter(6, 3)
  await enter(6, 3, 'level', true)
  await flush()
  expect(write).toHaveBeenCalledTimes(2)
})
const context = {
  devices: {} as Record<string, Partial<DeviceState>>, machineNavigation: null,
  setTreadmillTargets: vi.fn(), setFtmsTreadmillTarget: vi.fn(), setResistanceTarget: vi.fn(),
}
vi.mock('../src/context/DeviceContext', () => ({ useDevices: () => context }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'zh-CN' } }) }))
vi.mock('lucide-react-native/icons/plus', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/minus', () => ({ default: () => null }))
vi.mock('react-native', () => ({
  View: ({ children }: { children: ReactNode }) => children, Text: () => null,
  AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
  Platform: { OS: 'android' }, StyleSheet: { create: (styles: unknown) => styles },
  useWindowDimensions: () => ({ width: 904, height: 407 }),
  Pressable({ accessibilityLabel, onPress, onLongPress, onPressOut, disabled, children }: {
    accessibilityLabel: string; onPress: () => void; disabled: boolean; children: ReactElement<{ children: string }>
    onLongPress?: () => void; onPressOut?: () => void
  }) {
    useLayoutEffect(() => {
      buttons.set(accessibilityLabel, {
        press: disabled ? undefined : onPress, text: String(children.props.children),
        longPress: disabled ? undefined : onLongPress, release: onPressOut,
      })
      return () => { buttons.delete(accessibilityLabel) }
    })
    return null
  },
}))

let root: Root
beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  const ownerDocument = { nodeType: 9, addEventListener() {} }
  const window = { document: ownerDocument, HTMLIFrameElement: class {} }
  Object.assign(ownerDocument, { defaultView: window })
  vi.stubGlobal('window', window)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  root = createRoot({ nodeType: 1, tagName: 'DIV', addEventListener() {}, ownerDocument } as unknown as HTMLElement)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function Panel({ machine, imperial }: { machine: 'treadmill' | 'spin'; imperial: boolean }) {
  const adjustment = useEquipmentAdjustment(machine, false, true)
  return <EquipmentControls machine={machine} imperial={imperial} adjustment={adjustment}/>
}

async function render(device: Partial<DeviceState> = {}, imperial = false) {
  const machine = device.type === 'spin' ? 'spin' : 'treadmill'
  context.devices[machine] = {
    connected: true, running: true, deviceId: 'test', name: 'test',
    treadmillProtocol: 'private', metrics: { speed: 5.5, incline: 2 },
    treadmillLimits: { speed: { min: 1, max: 16 }, incline: { min: 0, max: 12 } }, ...device,
  }
  await act(async () => root.render(<Panel machine={machine} imperial={imperial}/>))
}

async function tap(label: string) {
  const button = buttons.get(label)
  expect(button, label).toMatchObject({ text: label.split(' ')[1], press: expect.any(Function) })
  await act(async () => button!.press!())
}

it('私有跑步机按绝对值调速和调坡，配对最新实测值，两个字段互斥', async () => {
  await render()
  await tap('速度 4 km/h')
  expect(context.setTreadmillTargets).toHaveBeenCalledExactlyOnceWith(4, 2, expect.any(Function))
  expect(buttons.get('坡度 7 %')?.press).toBeUndefined()
  await render({ metrics: { speed: 4, incline: 2 } })
  await tap('坡度 7 %')
  expect(context.setTreadmillTargets).toHaveBeenLastCalledWith(4, 7, expect.any(Function))
  expect(context.setFtmsTreadmillTarget).not.toHaveBeenCalled()
})

it('长按到速度上限时下一次节拍不能取消排队中的最后一步，松手立即失效', async () => {
  let finish!: () => void
  context.setTreadmillTargets.mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve }))
  await render({ metrics: { speed: 15.9, incline: 2 } })
  const button = buttons.get('提高速度')!
  await act(async () => button.longPress!())
  await act(async () => { await vi.advanceTimersByTimeAsync(210) })
  expect(context.setTreadmillTargets).toHaveBeenCalledExactlyOnceWith(16, 2, expect.any(Function))
  const canSend = context.setTreadmillTargets.mock.calls[0][2]
  expect(canSend()).toBe(true)
  await act(async () => { button.release!(); finish() })
  expect(canSend()).toBe(false)
})

it('FTMS 英制速度快捷键只写入对应的公制速度，不依赖坡度能力', async () => {
  await render({ treadmillProtocol: 'ftms', metrics: { speed: 5 }, treadmillLimits: { speed: { min: 1, max: 12, step: .1 } } }, true)
  await tap('速度 2.49 mph')
  expect(context.setFtmsTreadmillTarget).toHaveBeenCalledExactlyOnceWith('speed', 4, expect.any(Function))
  expect(context.setTreadmillTargets).not.toHaveBeenCalled()
  const canSend = context.setFtmsTreadmillTarget.mock.calls[0][2]
  expect(canSend()).toBe(true)
  await render({ treadmillProtocol: 'ftms', running: false }, true)
  expect(canSend()).toBe(false)
})

it('FTMS 仅展示范围内且符合设备步长的档位，调坡单独写入', async () => {
  await render({ treadmillProtocol: 'ftms', treadmillLimits: { incline: { min: -1, max: 8, step: 2 } } })
  expect([...buttons.keys()].filter(label => label.startsWith('坡度 '))).toEqual(['坡度 1 %', '坡度 7 %'])
  await tap('坡度 7 %')
  expect(context.setFtmsTreadmillTarget).toHaveBeenCalledExactlyOnceWith('incline', 7, expect.any(Function))
})

it('暂停或私有跑步机缺少配对读数时禁用快捷键', async () => {
  for (const state of [{ running: false }, { metrics: { speed: 5 } }]) {
    await render(state)
    for (const label of ['速度 4 km/h', '坡度 7 %']) {
      expect(buttons.has(label)).toBe(true)
      expect(buttons.get(label)?.press).toBeUndefined()
    }
  }
})

it('单车快捷档仍通过阻力队列提交', async () => {
  await render({ type: 'spin', metrics: { resistance: 3 }, resistanceRange: { min: 1, max: 25, step: 1 } })
  await tap('阻力 9 级')
  await act(async () => { await vi.advanceTimersByTimeAsync(50) })
  expect(context.setResistanceTarget).toHaveBeenCalledExactlyOnceWith('spin', 9, expect.any(Function))
})
