import { act, useLayoutEffect, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import NativeCamera from '../native-app/NativeCamera'

type CameraProps = {
  facing: string
  enableTorch: boolean
  onCameraReady: () => void
  onBarcodeScanned?: (code: { data: string; raw?: string }) => void
  barcodeScannerSettings?: { barcodeTypes: string[] }
}

const ui = vi.hoisted(() => ({
  camera: undefined as CameraProps | undefined,
  buttons: new Map<string, () => void>(),
  error: '', granted: true, back: () => false, app: (_state: string) => {},
  pick: vi.fn(), decode: vi.fn(), scan: vi.fn(), close: vi.fn(), permission: vi.fn(),
}))

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('expo-image-manipulator', () => ({}))
vi.mock('expo-image-picker', () => ({ launchImageLibraryAsync: ui.pick }))
vi.mock('expo-camera', () => ({
  useCameraPermissions: () => [{ granted: ui.granted, canAskAgain: true }, ui.permission, ui.permission],
  scanFromURLAsync: ui.decode,
  CameraView(props: CameraProps) {
    useLayoutEffect(() => {
      ui.camera = props
      return () => { ui.camera = undefined }
    })
    return null
  },
}))
vi.mock('../native-app/DetailUI', () => ({ DetailHeader: () => null, detailStyles: {} }))
vi.mock('lucide-react-native/icons/arrow-left', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/camera', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/flashlight', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/flip-horizontal', () => ({ default: () => null }))
vi.mock('lucide-react-native/icons/images', () => ({ default: () => null }))
vi.mock('react-native', () => ({
  View: ({ children }: { children: ReactNode }) => children,
  ActivityIndicator: () => null, StatusBar: () => null,
  Text: ({ children, accessibilityLiveRegion }: { children: string; accessibilityLiveRegion?: string }) => {
    if (accessibilityLiveRegion) ui.error = children
    return null
  },
  StyleSheet: { create: (value: unknown) => value, absoluteFill: {} },
  AppState: { currentState: 'active', addEventListener: (_: string, callback: typeof ui.app) => {
    ui.app = callback
    return { remove() {} }
  } },
  BackHandler: { addEventListener: (_: string, callback: typeof ui.back) => {
    ui.back = callback
    return { remove() {} }
  } },
  Pressable({ accessibilityLabel, onPress, disabled }: { accessibilityLabel?: string; onPress: () => void; disabled?: boolean }) {
    useLayoutEffect(() => {
      if (!accessibilityLabel || disabled) return
      ui.buttons.set(accessibilityLabel, onPress)
      return () => { ui.buttons.delete(accessibilityLabel) }
    })
    return null
  },
}))

let root: Root
beforeEach(() => {
  vi.resetAllMocks()
  ui.granted = true
  ui.permission.mockResolvedValue({})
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

async function render(inventory = false) {
  await act(async () => root.render(<NativeCamera mode="scan" inventory={inventory} onClose={ui.close} onScan={ui.scan} />))
}

const picked = { canceled: false, assets: [{ uri: 'file:///scan.png' }] }

it('后置相机就绪后可切换手电筒，回到前台时关闭，连续识别仅提交一次原始数据', async () => {
  await render()
  expect(ui.camera?.facing).toBe('back')
  expect(ui.camera?.barcodeScannerSettings?.barcodeTypes).toEqual(['qr'])
  expect(ui.buttons.has('手电筒')).toBe(false)
  await act(async () => ui.camera!.onCameraReady())
  await act(async () => ui.buttons.get('手电筒')!())
  expect(ui.camera?.enableTorch).toBe(true)
  await act(async () => ui.app('background'))
  expect(ui.camera).toBeUndefined()
  await act(async () => ui.app('active'))
  expect(ui.camera?.enableTorch).toBe(false)
  await act(async () => ui.camera!.onCameraReady())
  const detect = ui.camera!.onBarcodeScanned!
  detect({ raw: 'raw-qr', data: 'display' })
  detect({ data: 'duplicate' })
  expect(ui.scan).toHaveBeenCalledExactlyOnceWith('raw-qr')
})

it('拒绝相机权限仍能从相册识别，空结果、多个码和读取异常后可以重选', async () => {
  ui.granted = false
  await render()
  expect(ui.camera).toBeUndefined()
  ui.pick.mockRejectedValueOnce(new Error()).mockResolvedValue(picked)
  ui.decode.mockResolvedValueOnce([]).mockResolvedValueOnce([{ data: 'a' }, { data: 'b' }])
    .mockRejectedValueOnce(new Error()).mockResolvedValueOnce([{ raw: 'raw-qr', data: 'display' }])
  for (const message of ['无法选择图片，请重试。', '二维码无法识别', '图片中有多个二维码，请只保留一个。', '二维码无法识别']) {
    await act(async () => ui.buttons.get('相册')!())
    expect(ui.error).toBe(message)
    expect(ui.scan).not.toHaveBeenCalled()
  }
  await act(async () => ui.buttons.get('相册')!())
  expect(ui.decode).toHaveBeenLastCalledWith('file:///scan.png', ['qr'])
  expect(ui.scan).toHaveBeenCalledExactlyOnceWith('raw-qr')
  expect(ui.permission).not.toHaveBeenCalled()
})

it('打开相册时拦截同时到达的相机事件与重复点击，取消后恢复实时识别', async () => {
  await render()
  const open = ui.buttons.get('相册')!
  const detect = ui.camera!.onBarcodeScanned!
  ui.pick.mockResolvedValue({ canceled: true })
  await act(async () => {
    open()
    open()
    detect({ data: 'stale' })
  })
  expect(ui.pick).toHaveBeenCalledOnce()
  expect(ui.decode).not.toHaveBeenCalled()
  expect(ui.scan).not.toHaveBeenCalled()
  await act(async () => ui.camera!.onCameraReady())
  ui.camera!.onBarcodeScanned!({ data: 'camera' })
  expect(ui.scan).toHaveBeenCalledExactlyOnceWith('camera')
})

it.each(['返回', '卸载'])('解码期间%s不会提交迟到的相册结果', async action => {
  await render()
  let finish!: () => void
  ui.pick.mockResolvedValue(picked)
  ui.decode.mockReturnValue(new Promise(resolve => { finish = () => resolve([{ data: 'late' }]) }))
  await act(async () => { ui.buttons.get('相册')!() })
  expect(ui.camera).toBeUndefined()
  expect(ui.decode).toHaveBeenCalledOnce()
  if (action === '返回') {
    expect(ui.back()).toBe(true)
    expect(ui.close).toHaveBeenCalledOnce()
  } else await act(async () => root.render(null))
  await act(async () => finish())
  expect(ui.scan).not.toHaveBeenCalled()
})

it('库存保留条码识别，拍照保留前置相机，两者不显示相册与手电筒', async () => {
  await render(true)
  expect(ui.camera?.barcodeScannerSettings?.barcodeTypes).toEqual(['qr', 'code128'])
  expect(ui.buttons.has('相册')).toBe(false)
  await act(async () => root.render(<NativeCamera mode="photo" onClose={ui.close} onPhoto={vi.fn()} />))
  expect(ui.camera?.facing).toBe('front')
  expect(ui.camera?.onBarcodeScanned).toBeUndefined()
  expect(ui.buttons.has('手电筒')).toBe(false)
})
