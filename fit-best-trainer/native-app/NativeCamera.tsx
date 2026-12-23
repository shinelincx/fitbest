import { useEffect, useRef, useState } from 'react'
import { CameraView, useCameraPermissions, type CameraCapturedPicture } from 'expo-camera'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import Camera from 'lucide-react-native/icons/camera'
import FlipHorizontal from 'lucide-react-native/icons/flip-horizontal'
import { useTranslation } from 'react-i18next'
import { DetailHeader, detailStyles as ui } from './DetailUI'
import { ActivityIndicator, AppState, BackHandler, Linking, Pressable, StyleSheet, Text, View } from 'react-native'

type Props = { onClose: () => void } & (
  | { mode: 'scan'; onScan: (value: string) => void; inventory?: boolean }
  | { mode: 'photo'; onPhoto: (value: CameraCapturedPicture) => void }
)

export default function NativeCamera(props: Props) {
  const { t } = useTranslation()
  const { onClose } = props
  const [permission, requestPermission, checkPermission] = useCameraPermissions()
  const camera = useRef<CameraView>(null)
  const delivered = useRef(false)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [mirror, setMirror] = useState(true)
  const [foreground, setForeground] = useState(AppState.currentState === 'active')
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const listener = AppState.addEventListener('change', state => {
      setForeground(state === 'active')
      setReady(false)
      if (state === 'active') void checkPermission().catch(() => setError('相机权限读取失败。'))
    })
    return () => listener.remove()
  }, [checkPermission])

  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!busy) onClose()
      return true
    })
    return () => listener.remove()
  }, [busy, onClose])

  async function permitCamera() {
    setError('')
    try {
      if (permission?.canAskAgain === false) await Linking.openSettings()
      else await requestPermission()
    } catch {
      setError('无法打开相机权限，请在系统设置中允许 FitBest 使用相机。')
    }
  }

  async function takePhoto() {
    if (props.mode !== 'photo' || delivered.current || !ready || !camera.current) return
    delivered.current = true
    setBusy(true)
    try {
      const photo = await camera.current.takePictureAsync({ quality: 0.85 })
      const context = ImageManipulator.manipulate(photo.uri)
      if (Math.max(photo.width, photo.height) > 1000) {
        context.resize(photo.width > photo.height ? { width: 1000 } : { height: 1000 })
      }
      const image = await context.renderAsync()
      const resized = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.9 })
      props.onPhoto({ ...photo, ...resized })
    } catch {
      delivered.current = false
      setError('拍摄失败，请重试。')
    } finally {
      setBusy(false)
    }
  }

  const scanning = props.mode === 'scan'
  const showing = foreground && !!permission?.granted && !failed
  return <View style={ui.screen}>
    <DetailHeader title={t(scanning ? '扫码' : '拍摄')} onBack={onClose} disabled={busy}
      right={!scanning && <Pressable accessibilityRole="switch" accessibilityLabel={t('镜像预览')} accessibilityState={{ checked: mirror }}
        disabled={busy} style={styles.mirrorSwitch} onPress={() => setMirror(previous => !previous)}>
        <FlipHorizontal size={19} color={mirror ? '#fb2637' : '#6e7274'} />
        <Text numberOfLines={1} style={mirror ? styles.enabled : ui.muted}>{t('镜像预览')}</Text>
      </Pressable>} />
    {!foreground || !permission ? <View style={styles.waiting}>
      <ActivityIndicator accessibilityLabel={t('加载中…')} color="#fb2637" />
    </View> : failed || !permission.granted ? <View style={styles.permission}>
      <View style={styles.symbol}><Camera size={38} color="#fb2637" /></View>
      <Text style={styles.permissionText}>{t(failed ? '相机无法启动，请检查权限或关闭其他相机应用。' : '请允许使用相机')}</Text>
      <Pressable accessibilityRole="button" style={[ui.primary, styles.allow]} onPress={failed ? () => setFailed(false) : permitCamera}>
        <Text style={ui.primaryText}>{t(failed ? '重试' : permission.canAskAgain ? '开启相机权限' : '前往系统设置')}</Text>
      </Pressable>
    </View> : <View style={styles.preview}>
      <CameraView ref={camera} facing={props.mode === 'photo' ? 'front' : 'back'}
        mirror={false} style={[styles.camera, props.mode === 'photo' && mirror && styles.mirror]} onCameraReady={() => setReady(true)}
        onMountError={() => { setReady(false); setFailed(true) }}
        barcodeScannerSettings={props.mode === 'scan' ? { barcodeTypes: props.inventory ? ['qr', 'code128'] : ['qr'] } : undefined}
        onBarcodeScanned={props.mode === 'scan' ? event => {
          if (delivered.current || !event.data) return
          delivered.current = true
          props.onScan(event.data)
        } : undefined} />
      <View style={styles.overlay} pointerEvents="none">
        {scanning && <View style={styles.frame}>
          <View style={[styles.corner, styles.topLeft]} /><View style={[styles.corner, styles.topRight]} />
          <View style={[styles.corner, styles.bottomLeft]} /><View style={[styles.corner, styles.bottomRight]} />
          <View style={styles.beam} />
        </View>}
        {!ready && <ActivityIndicator color="#fff" size="large" style={StyleSheet.absoluteFill} />}
      </View>
    </View>}
    {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{t(error)}</Text>}
    {showing && <View style={styles.bottom}>
      {props.mode === 'scan' ? <Text style={styles.white}>
        {t(props.inventory ? '将条码或二维码对准镜头' : '将二维码对准镜头')}
      </Text> : <Pressable accessibilityRole="button" accessibilityLabel={t('拍摄')} disabled={busy || !ready}
        style={[styles.capture, (busy || !ready) && styles.dim]} onPress={() => void takePhoto()}>
        {busy ? <ActivityIndicator color="#fff" /> : <View style={styles.shutter} />}
      </Pressable>}
    </View>}
  </View>
}

const styles = StyleSheet.create({
  waiting: { flex: 1, justifyContent: 'center' },
  mirrorSwitch: { ...ui.row, minHeight: 44, gap: 4 },
  enabled: { color: '#fb2637', fontSize: 13 },
  permission: { flex: 1, padding: 24, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', gap: 22 },
  symbol: { width: 86, height: 86, alignItems: 'center', justifyContent: 'center', backgroundColor: '#ffeff0', borderRadius: 43 },
  permissionText: { ...ui.section, textAlign: 'center', lineHeight: 24 },
  allow: { alignSelf: 'stretch', maxWidth: 420, width: '100%', marginTop: 8 },
  preview: { flex: 1, backgroundColor: '#0a0b0e' },
  camera: { flex: 1 },
  mirror: { transform: [{ scaleX: -1 }] },
  overlay: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  frame: { width: '69%', maxWidth: 320, aspectRatio: 1, justifyContent: 'center' },
  corner: { position: 'absolute', width: 27, height: 27, borderColor: '#fff' },
  topLeft: { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 10 },
  topRight: { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 10 },
  bottomLeft: { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 10 },
  bottomRight: { bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 10 },
  beam: { marginHorizontal: 10, height: 2, backgroundColor: '#ff3544' },
  bottom: { backgroundColor: '#101114', alignItems: 'center', justifyContent: 'center', padding: 18, minHeight: 88 },
  capture: { height: 76, width: 76, alignItems: 'center', justifyContent: 'center', borderRadius: 38, borderWidth: 3, borderColor: '#fff' },
  shutter: { width: 61, height: 61, borderRadius: 31, backgroundColor: '#fff' },
  dim: { opacity: 0.5 },
  white: { color: '#fff', fontSize: 15, fontWeight: '500', textAlign: 'center' },
  error: { ...ui.error, padding: 16, textAlign: 'center' },
})
