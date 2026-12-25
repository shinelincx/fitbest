import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import Profile from '../native-app/Profile'
import ProfileRanking from '../native-app/ProfileRanking'
import Settings from '../native-app/Settings'
import WorkoutSettings from '../native-app/WorkoutSettings'
import WorkoutControlPanel, { EndWorkoutDialog, ScreenLock, ShortWorkoutDialog } from '../native-app/WorkoutControlPanel'
import { shortWorkoutMessage, workoutPanel } from '../native-app/workoutPanel'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'zh-CN' } }) }))
vi.mock('../src/i18n', () => ({ LANGS: [], getLangSetting: () => 'system' }))
vi.mock('../src/context/DeviceContext', () => ({}))
vi.mock('../src/utils/auth', () => ({ isCloudAuthed: () => true, getSessionUser: () => ({ id: 'test' }) }))
vi.mock('../native-app/useSportOverview', () => ({ useSportOverview: () => ({ counted: [] }) }))
vi.mock('../native-app/ProfilePreview', () => ({ default: () => null }))
vi.mock('../src/utils/storage', () => ({ loadJSON: (_key: string, fallback: string) => fallback }))
vi.mock('../native-app/useSportMachines', () => ({ useSportMachines: () => [{ type: 'spin', name: '动感单车' }] }))
vi.mock('../native-app/BottomSheet', () => ({ BottomSheet: () => null }))
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }))
vi.mock('react-native-svg', () => ({
  default: () => null, Circle: () => null, Path: () => null, Defs: () => null, LinearGradient: () => null, Stop: () => null,
}))
vi.mock('lucide-react-native/icons/arrow-left', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/scan-line', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/settings', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/target', () => ({ default: () => null }))
vi.mock('../native-app/useTrainingAwake', () => ({ trainingAwakeEnabled: () => true }))
vi.mock('../native-app/DetailUI', () => ({ DetailHeader: () => null, detailStyles: {} }))
vi.mock('../native-app/ServiceUI', () => ({}))
vi.mock('lucide-react-native/icons/check', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/heart-pulse', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/music', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/volume-2', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/chevron-down', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/chevron-right', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/x', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/refresh-cw', () => ({ default: () => null }))

// Capture the actual native action props without a device or a browser.
const scanButton = vi.hoisted(() => ({ press: undefined as (() => void) | undefined }))
vi.mock('react-native', () => {
  const content = ({ children }: { children: ReactNode }) => <>{children}</>
  return {
    View: content, Text: content, ScrollView: content, Switch: () => null,
    Animated: { Value: class {}, View: content },
    StyleSheet: { create: (styles: object) => styles }, useWindowDimensions: () => ({ width: 904, height: 407 }),
    Pressable: ({ disabled, onPress, children, accessibilityLabel }: {
      disabled?: boolean; onPress?: () => void; children: ReactNode; accessibilityLabel?: string
    }) => {
      if (accessibilityLabel === '扫码') scanButton.press = disabled ? undefined : onPress
      return <button disabled={disabled} data-action={!!onPress}>{accessibilityLabel ?? children}</button>
    },
  }
})

it('个人中心扫码进入扫码路由，榜单、计划和表单可打开，未接入的评分不弹提示', () => {
  const navigate = vi.fn()
  const html = renderToStaticMarkup(<Profile onClose={vi.fn()} navigate={navigate} readScrollTop={() => 0} onScrollTop={vi.fn()} />)
  scanButton.press?.()
  expect(navigate).toHaveBeenCalledExactlyOnceWith('scan')
  expect(html).toContain('<button disabled="" data-action="false">给我们好评</button>')
  for (const label of ['扫码', '排行榜', '我的计划', '数据同步', '问题反馈', '设置', '运动记录', '每日目标', '运动报告', '使用帮助', '关于我们']) {
    expect(html).toContain(`<button data-action="true">${label}</button>`)
  }
})

it('暂无排名时仍可切换器械和周期并返回', () => {
  const html = renderToStaticMarkup(<ProfileRanking onClose={vi.fn()} />)
  expect(html).toContain('暂无排名')
  expect(html).not.toMatch(/仅供预览|暂未开放|功能未提供/)
  for (const label of ['返回', '动感单车', '今日', '本周', '本月']) {
    expect(html).toContain(`<button data-action="true">${label}</button>`)
  }
})

it('设置保留已有面板和开关，只清理原本仅弹提示的操作', () => {
  const html = renderToStaticMarkup(<Settings onClose={vi.fn()} onLogout={vi.fn()} />)
  for (const label of ['清除缓存', '注销账号']) {
    expect(html).toContain(`<button disabled="" data-action="false">${label}`)
  }
  for (const label of ['测量单位', '语音播报', '背景音乐', '时间格式', '主题色', '语言', '屏幕常亮', '心率设置', '退出登录']) {
    expect(html).toContain(`<button data-action="true">${label}`)
  }
  expect(html).not.toMatch(/仅供预览|暂未开放|功能未提供/)
})

it('训练中仍可切换测量单位并进入背景音乐面板', () => {
  const html = renderToStaticMarkup(<WorkoutSettings awake imperial={false} compact={false} onCompact={vi.fn()}
    onAwake={vi.fn()} onUnits={vi.fn()} onMusic={vi.fn()} onClose={vi.fn()} />)
  expect(html).toContain('主题切换')
  expect(html).toContain('<button data-action="true">测量单位')
  expect(html).toContain('<button data-action="true">背景音乐')
  expect(html).not.toMatch(/预览|暂未开放|功能未提供/)
})

it('横屏控制面板在暂停前后保留调节区域，只在暂停后显示结束和恢复', () => {
  const props = {
    busy: false, connected: true, connecting: false, retrySave: false,
    onLock: vi.fn(), onSettings: vi.fn(), onClose: vi.fn(), onPause: vi.fn(),
    onResume: vi.fn(), onEnd: vi.fn(), onRetry: vi.fn(),
  }
  const running = renderToStaticMarkup(<WorkoutControlPanel {...props} paused={false}>坡度与速度</WorkoutControlPanel>)
  const paused = renderToStaticMarkup(<WorkoutControlPanel {...props} paused>坡度与速度</WorkoutControlPanel>)
  for (const html of [running, paused]) {
    expect(html).toContain('坡度与速度')
    for (const label of ['关闭', '锁定屏幕', '设置']) expect(html).toContain(`<button data-action="true">${label}</button>`)
  }
  expect(running).toContain('>暂停</button>')
  expect(running).not.toMatch(/结束训练|恢复训练/)
  expect(paused).not.toContain('>暂停</button>')
  expect(paused).toMatch(/结束训练.*恢复训练/)
  const retry = renderToStaticMarkup(<WorkoutControlPanel {...props} paused retrySave>重试</WorkoutControlPanel>)
  expect(retry).toContain('>重新保存本次训练</button>')
  expect(retry).not.toMatch(/结束训练|恢复训练/)
})

it('结束运动确认层有独立的取消和结束操作', () => {
  const html = renderToStaticMarkup(<EndWorkoutDialog onCancel={vi.fn()} onEnd={vi.fn()} canSave disabled={false}/>)
  expect(html).toContain('结束运动')
  expect(html).toContain('你确定要结束运动吗？')
  for (const label of ['取消', '结束']) expect(html).toContain(`<button data-action="true">${label}</button>`)
})

it('锁定后只允许独立解锁，返回、滑动、设置、读数及迟到的确认操作均无效', () => {
  const locked = workoutPanel('controls', 'lock')
  expect(locked).toBe('locked')
  for (const event of ['back', 'close', 'lock', 'settings', 'controls', 'readings', 'confirm'] as const) {
    expect(workoutPanel(locked, event)).toBe('locked')
  }
  const html = renderToStaticMarkup(<ScreenLock onUnlock={vi.fn()}/>)
  expect(html).toBe('<button data-action="true">解锁屏幕</button>')
  expect(workoutPanel(locked, 'unlock')).toBeUndefined()
  expect(workoutPanel('confirm', 'back')).toBe('controls')
  expect(workoutPanel('controlSettings', 'back')).toBe('controls')
  expect(workoutPanel('readings', 'back')).toBeUndefined()
})

it('短距离训练只保留一个确认出口，专项运动沿用各自的判定', () => {
  const html = renderToStaticMarkup(<ShortWorkoutDialog message={shortWorkoutMessage('spin', 0)} onClose={vi.fn()}/>)
  expect(html).toContain('运动距离过短，本次数据将不保存')
  expect(html).toContain('<button data-action="true">好的</button>')
  expect(shortWorkoutMessage('rower', 0)).toContain('最低记录条件')
  expect(shortWorkoutMessage('spin', 9)).toContain('距离过短')
  expect(shortWorkoutMessage('spin', 10)).toContain('时间过短')
  expect(shortWorkoutMessage('spin', 100)).toContain('时间过短')
})
