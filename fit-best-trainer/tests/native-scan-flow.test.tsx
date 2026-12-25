import { act, useLayoutEffect, type ReactElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ScanFlow, { type ScanResult } from '../native-app/ScanFlow'
import ProfileScanner from '../native-app/ProfileScanner'
import { readCmReportDraftState } from '../src/utils/cmReportDraft'
import { encodeShare } from '../src/utils/sharePayload'

const ui = vi.hoisted(() => ({
  scan: undefined as ((value: string) => void) | undefined,
  retry: undefined as (() => void) | undefined,
  confirm: undefined as (() => void) | undefined,
  back: undefined as (() => boolean) | undefined,
  message: '',
  connect: vi.fn(),
  request: vi.fn(),
  report: vi.fn(),
  shared: vi.fn(),
  alert: vi.fn(),
}))

// Mount ScanFlow with the native camera and Bluetooth boundary replaced. Use the real
// label, login, report and share parsers, including the report draft lifecycle.
vi.mock('../native-app/NativeCamera', () => ({
  default: function Camera({ onScan }: { onScan: (value: string) => void }) {
    useLayoutEffect(() => {
      ui.scan = onScan
      return () => { ui.scan = undefined }
    }, [onScan])
    return null
  },
}))
vi.mock('../src/context/DeviceContext', () => ({
  useDevices: () => ({
    machineNavigation: null, connectDevice: ui.connect,
    devices: { treadmill: { connected: false }, spin: { connected: true, name: 'FB-SP-001' } },
  }),
}))
vi.mock('../src/api/client', () => ({
  getAccessUserId: () => 'member', getHttpsApiOrigin: () => 'https://example.test', request: ui.request,
}))
vi.mock('../src/utils/auth', () => ({ isCloudAuthed: () => true }))
vi.mock('../src/platform/reportDraftStore', () => ({
  useSecureDraftStore: () => false, reportDraftStore: { uuid: () => crypto.randomUUID() },
}))
vi.mock('../src/platform/nfc', () => ({ readTextOnce: vi.fn() }))
vi.mock('../src/i18n', () => ({ default: { t: (key: string) => key } }))
vi.mock('react-i18next', () => {
  const t = (key: string) => key
  return { useTranslation: () => ({ t }) }
})
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: { children: ReactNode }) => children }))
vi.mock('../native-app/BodyReports', () => ({ default: (props: unknown) => { ui.report(props); return null } }))
vi.mock('../native-app/SharedWorkout', () => ({ default: (props: unknown) => { ui.shared(props); return null } }))
vi.mock('../native-app/DetailUI', () => ({ detailStyles: {} }))
vi.mock('lucide-react-native/icons/monitor-smartphone', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/nfc', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/scan-line', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/triangle-alert', () => ({ default: () => null }))
vi.mock('react-native', () => {
  const Container = ({ children }: { children: ReactNode }) => children
  return {
    View: Container, ScrollView: Container, Modal: Container, ActivityIndicator: () => null, Alert: { alert: ui.alert },
    StyleSheet: { create: (styles: unknown) => styles },
    BackHandler: { addEventListener: (_: string, handler: () => boolean) => {
      ui.back = handler
      return { remove: () => { ui.back = undefined } }
    } },
    Text({ children, accessibilityLiveRegion }: { children: string; accessibilityLiveRegion?: string }) {
      if (accessibilityLiveRegion) ui.message = children
      return null
    },
    Pressable({ children, onPress }: { children: ReactElement<{ children: string }>; onPress: () => void }) {
      if (children.props.children === '重新扫描') ui.retry = onPress
      if (children.props.children === '确认登录设备') ui.confirm = onPress
      return null
    },
  }
})

let root: Root
const onRoute = vi.fn<(result: ScanResult) => void>()
const onShare = vi.fn()
beforeEach(async () => {
  vi.clearAllMocks()
  ui.message = ''
  ui.retry = undefined
  ui.confirm = undefined
  const ownerDocument = { nodeType: 9, addEventListener() {} }
  const window = { document: ownerDocument, HTMLIFrameElement: class {} }
  Object.assign(ownerDocument, { defaultView: window })
  vi.stubGlobal('window', window)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  root = createRoot({ nodeType: 1, tagName: 'DIV', addEventListener() {}, ownerDocument } as unknown as HTMLElement)
  await act(async () => root.render(<ScanFlow mode="scan" onClose={vi.fn()} onRoute={onRoute} onShare={onShare} />))
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.unstubAllGlobals()
})

async function scan(raw: string) {
  await act(async () => ui.scan!(raw))
}

it('按器械码的完整蓝牙名称连接，连接中暂停扫码并拦截返回，成功后再进入器械页', async () => {
  const connection = Promise.withResolvers<boolean>()
  ui.connect.mockReturnValueOnce(connection.promise)
  await scan('https://example.test/?from=nfc&name=YJ01-S7Pro-000007&stype=2')
  expect(ui.connect).toHaveBeenCalledExactlyOnceWith('treadmill', undefined, 'YJ01-S7Pro-000007', true)
  expect(ui.scan).toBeUndefined()
  expect(ui.back?.()).toBe(true)
  expect(onRoute).not.toHaveBeenCalled()
  await act(async () => connection.resolve(true))
  expect(onRoute).toHaveBeenCalledExactlyOnceWith({ kind: 'equipment', value: 'treadmill' })
  expect(ui.back).toBeUndefined()
})

it('未连上指定器械时可重新扫码，扫描已连接的同名器械无需再连', async () => {
  ui.connect.mockResolvedValueOnce(false)
  await scan('FB-SP-002')
  expect(ui.connect).toHaveBeenCalledWith('spin', undefined, 'FB-SP-002', true)
  expect(onRoute).not.toHaveBeenCalled()
  expect(ui.message).toBe('未能连接器械，请重新扫描。')
  expect(ui.scan).toBeUndefined()
  await act(async () => ui.retry!())
  await scan('fb-sp-001')
  expect(ui.connect).toHaveBeenCalledOnce()
  expect(onRoute).toHaveBeenCalledExactlyOnceWith({ kind: 'equipment', value: 'spin' })
})

it('通用型号交给蓝牙选择器，离开扫码页面后忽略迟到的连接结果', async () => {
  const connection = Promise.withResolvers<boolean>()
  ui.connect.mockReturnValueOnce(connection.promise)
  await scan('Treadmill A1')
  expect(ui.connect).toHaveBeenCalledExactlyOnceWith('treadmill', undefined, undefined, false)
  await act(async () => root.render(null))
  expect(ui.back).toBeUndefined()
  await act(async () => connection.resolve(true))
  expect(onRoute).not.toHaveBeenCalled()
})

it('设备登录码只携带扫码会话进入确认流程', async () => {
  const scanId = '12ab'.repeat(8)
  await scan(JSON.stringify({ type: 'fitbest.device-login', version: 1, scanId }))
  expect(onRoute).toHaveBeenCalledExactlyOnceWith({ kind: 'device-login', value: scanId })
  expect(ui.request).not.toHaveBeenCalled()
})

it('从个人中心扫设备码只发起核对，点确认才提交同一会话并关闭', async () => {
  const onClose = vi.fn()
  const scanId = 'af01'.repeat(8)
  ui.request.mockResolvedValueOnce({ deviceName: 'FitBest 单车' }).mockResolvedValueOnce({})
  await act(async () => root.render(<ProfileScanner onClose={onClose} onLogin={vi.fn()} onConnected={vi.fn()} />))
  await scan(JSON.stringify({ type: 'fitbest.device-login', version: 1, scanId }))
  expect(ui.scan).toBeUndefined()
  const request = expect.objectContaining({ method: 'POST', userId: 'member', body: { scanId } })
  expect(ui.request).toHaveBeenCalledExactlyOnceWith('/auth/device-login/inspect', request)
  expect(onClose).not.toHaveBeenCalled()
  await act(async () => ui.confirm!())
  expect(ui.request).toHaveBeenNthCalledWith(2, '/auth/device-login/confirm', request)
  expect(onClose).toHaveBeenCalledOnce()
  expect(ui.alert).toHaveBeenCalledWith('设备登录成功')
})

it('成绩卡分享码校验通过后走分享入口', async () => {
  const id = 'week-01'
  const token = encodeShare({ v: 2, id, range: '12.01–12.07', count: 1, durationSec: 1200, distanceM: 3000,
    calories: 100, streak: 1, days: [20, 0, 0, 0, 0, 0, 0] })
  await scan(`fitbest://s/${id}?d=${token}`)
  expect(onShare).toHaveBeenCalledExactlyOnceWith({ id, token })
  expect(onRoute).not.toHaveBeenCalled()
  expect(ui.connect).not.toHaveBeenCalled()
})

const view = { type: 'fitbest.cm-report-view', version: 1, reportId: crypto.randomUUID() }
it('个人中心根据结果打开体测详情、分享卡片或已连接的器械', async () => {
  const onConnected = vi.fn()
  const open = (key: string) => act(async () => root.render(
    <ProfileScanner key={key} onClose={vi.fn()} onLogin={vi.fn()} onConnected={onConnected} />,
  ))
  await open('report')
  await scan(JSON.stringify({ ...view, audience: 'https://example.test' }))
  expect(ui.report).toHaveBeenCalledWith(expect.objectContaining({ reportId: view.reportId, draftId: undefined }))
  expect(ui.scan).toBeUndefined()
  await open('shared')
  const id = 'week-02'
  const token = encodeShare({ v: 2, id, range: '12.01–12.07', count: 1, durationSec: 1200, distanceM: 3000,
    calories: 100, streak: 1, days: [20, 0, 0, 0, 0, 0, 0] })
  await scan(`fitbest://s/${id}?d=${token}`)
  expect(ui.shared).toHaveBeenCalledWith(expect.objectContaining({ id, token }))
  expect(ui.scan).toBeUndefined()
  await open('equipment')
  await scan('FB-SP-001')
  expect(onConnected).toHaveBeenCalledExactlyOnceWith('spin')
})

it('当前环境的体测查看码进入报告详情', async () => {
  await scan(JSON.stringify({ ...view, audience: 'https://example.test' }))
  expect(onRoute).toHaveBeenCalledExactlyOnceWith({ kind: 'report-view', value: view.reportId })
})

it('体测导入先按本账号暂存完整待验原码，页面只接收草稿编号', async () => {
  const now = Date.now()
  const payload = Buffer.from(JSON.stringify({
    kind: 'CM_REPORT', version: 1, sourceRole: 'GUEST', resultType: 'weight_only', weightKg: 70,
    measuredAt: now, measurementLocalDate: new Date(now).toISOString().slice(0, 10), issuedAt: now, expiresAt: now + 60_000,
  })).toString('base64url')
  const qrPayload = `FB-CM-REPORT:v1.${payload}.${Buffer.alloc(64).toString('base64url')}`
  await scan(qrPayload)
  expect(onRoute).toHaveBeenCalledExactlyOnceWith({ kind: 'report-import', value: expect.any(String) })
  const id = onRoute.mock.calls[0][0].value
  expect((await readCmReportDraftState('member', id)).draft).toMatchObject({ qrPayload, ownerId: 'member' })
  expect((await readCmReportDraftState('other', id)).draft).toBeUndefined()
  expect(ui.request).not.toHaveBeenCalled()
})

it.each([
  ['https://example.test/', '二维码无法识别'],
  [JSON.stringify({ ...view, audience: 'https://other.test', name: 'FB-SP-001' }), '体测报告查看码不适用于当前 FitBest 环境。'],
  ['{"type":"fitbest.device-login","version":1,"scanId":"bad","name":"FB-SP-001"}', '无法识别的登录二维码'],
  ['FB-CM-REPORT:v1.bad', '此体测报告码无法导入，请核对秤端报告。'],
])('无效码 %s 提示「%s」后允许重试', async (raw, message) => {
  await scan(raw)
  expect(ui.message).toBe(message)
  expect(ui.scan).toBeUndefined()
  expect(onRoute).not.toHaveBeenCalled()
  expect(onShare).not.toHaveBeenCalled()
  expect(ui.connect).not.toHaveBeenCalled()
  await act(async () => ui.retry!())
  expect(ui.scan).toBeTypeOf('function')
})
