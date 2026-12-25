import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CameraView, scanFromURLAsync, useCameraPermissions, type CameraCapturedPicture } from 'expo-camera'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import { launchImageLibraryAsync } from 'expo-image-picker'
import ArrowLeft from 'lucide-react-native/icons/arrow-left'
import Camera from 'lucide-react-native/icons/camera'
import Flashlight from 'lucide-react-native/icons/flashlight'
import FlipHorizontal from 'lucide-react-native/icons/flip-horizontal'
import Images from 'lucide-react-native/icons/images'
import { useTranslation } from 'react-i18next'
import { DetailHeader, detailStyles as ui } from './DetailUI'
import { ActivityIndicator, AppState, BackHandler, Linking, Pressable, StatusBar, StyleSheet, Text, View } from 'react-native'

type Props = { onClose: () => void } & (
  | { mode: 'scan'; onScan: (value: string) => void; inventory?: boolean }
  | { mode: 'photo'; onPhoto: (value: CameraCapturedPicture) => void }
)

export default function NativeCamera(props: Props) {
  const { t } = useTranslation()
  const { onClose } = props
  const scanning = props.mode === 'scan'
  const profileScan = scanning && !props.inventory
  const [permission, requestPermission, checkPermission] = useCameraPermissions()
  const camera = useRef<CameraView>(null)
  const delivered = useRef(false)
  const picking = useRef(false)
  const [torch, setTorch] = useState(false)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [mirror, setMirror] = useState(true)
  const [foreground, setForeground] = useState(AppState.currentState === 'active')
  const [failed, setFailed] = useState(false)

  // Block late camera events and picker results as soon as the route is closed.
  useLayoutEffect(() => {
    delivered.current = false
    return () => { delivered.current = true }
  }, [])

  const close = useCallback(() => {
    if (delivered.current) return
    delivered.current = true
    onClose()
  }, [onClose])

  useEffect(() => {
    const listener = AppState.addEventListener('change', state => {
      setForeground(state === 'active')
      if (state === 'active') void checkPermission().catch(() => setError('相机权限读取失败。'))
      else {
        setReady(false)
        setTorch(false)
      }
    })
    return () => listener.remove()
  }, [checkPermission])

  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!busy || profileScan) close()
      return true
    })
    return () => listener.remove()
  }, [busy, close, profileScan])

  async function permitCamera() {
    setError('')
    try {
      if (permission?.canAskAgain === false) await Linking.openSettings()
      else await requestPermission()
    } catch {
      setError('无法打开相机权限，请在系统设置中允许 FitBest 使用相机。')
    }
  }

  async function readImage() {
    if (props.mode !== 'scan' || props.inventory || delivered.current || picking.current) return
    // A native detection may still arrive before React hides the preview.
    picking.current = true
    setBusy(true)
    setTorch(false)
    setReady(false)
    setError('')
    let selected = false
    let value: string | undefined
    try {
      const result = await launchImageLibraryAsync({ mediaTypes: ['images'] })
      if (result.canceled || delivered.current) return
      selected = true
      const codes = await scanFromURLAsync(result.assets[0].uri, ['qr'])
      if (delivered.current) return
      const values = [...new Set(codes.map(code => code.raw || code.data).filter(Boolean))]
      if (values.length !== 1) {
        setError(values.length ? '图片中有多个二维码，请只保留一个。' : '二维码无法识别')
        return
      }
      value = values[0]
    } catch {
      if (!delivered.current) setError(selected ? '二维码无法识别' : '无法选择图片，请重试。')
    } finally {
      picking.current = false
      if (!value && !delivered.current) setBusy(false)
    }
    if (value) {
      delivered.current = true
      props.onScan(value)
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

  const showing = foreground && !!permission?.granted && !failed
  return <View style={[ui.screen, profileScan && styles.dark]}>
    {profileScan ? <View style={styles.bar}>
      <StatusBar barStyle="light-content" />
      <Pressable onPress={close} style={styles.icon} accessibilityRole="button" accessibilityLabel={t('返回')}>
        <ArrowLeft size={26} color="#fff" />
      </Pressable>
      <Text style={styles.heading} accessibilityRole="header">{t('扫码')}</Text>
      <Pressable onPress={readImage} disabled={busy} style={[styles.icon, busy && styles.dim]}
        accessibilityRole="button" accessibilityLabel={t('相册')}>
        <Images size={23} color="#fff" />
      </Pressable>
    </View> : <DetailHeader title={t(scanning ? '扫码' : '拍摄')} onBack={close} disabled={busy}
      right={!scanning && <Pressable accessibilityRole="switch" accessibilityLabel={t('镜像预览')} accessibilityState={{ checked: mirror }}
        disabled={busy} style={styles.mirrorSwitch} onPress={() => setMirror(previous => !previous)}>
        <FlipHorizontal size={19} color={mirror ? '#fb2637' : '#6e7274'} />
        <Text numberOfLines={1} style={mirror ? styles.enabled : ui.muted}>{t('镜像预览')}</Text>
      </Pressable>} />}
    {!foreground || !permission || (profileScan && busy) ? <View style={styles.waiting}>
      <ActivityIndicator accessibilityLabel={t('加载中…')} color="#fb2637" />
    </View> : failed || !permission.granted ? <View style={[styles.permission, profileScan && styles.dark]}>
      <View style={styles.symbol}><Camera size={38} color="#fb2637" /></View>
      <Text style={[styles.permissionText, profileScan && styles.white]}>{t(failed ? '相机无法启动，请检查权限或关闭其他相机应用。' : '请允许使用相机')}</Text>
      <Pressable accessibilityRole="button" style={[ui.primary, styles.allow]} onPress={failed ? () => setFailed(false) : permitCamera}>
        <Text style={ui.primaryText}>{t(failed ? '重试' : permission.canAskAgain ? '开启相机权限' : '前往系统设置')}</Text>
      </Pressable>
    </View> : <View style={styles.preview}>
      <CameraView ref={camera} facing={props.mode === 'photo' ? 'front' : 'back'} enableTorch={profileScan && torch}
        mirror={false} style={[styles.camera, props.mode === 'photo' && mirror && styles.mirror]} onCameraReady={() => setReady(true)}
        onMountError={() => { setReady(false); setTorch(false); setFailed(true) }}
        barcodeScannerSettings={props.mode === 'scan' ? { barcodeTypes: props.inventory ? ['qr', 'code128'] : ['qr'] } : undefined}
        onBarcodeScanned={props.mode === 'scan' ? event => {
          const value = profileScan ? event.raw || event.data : event.data
          if (delivered.current || picking.current || AppState.currentState !== 'active' || !value) return
          delivered.current = true
          props.onScan(value)
        } : undefined} />
      <View style={styles.overlay} pointerEvents={profileScan ? 'box-none' : 'none'}>
        {scanning && <View style={[styles.frame, profileScan && styles.scanFrame]} pointerEvents="none">
          <View style={[styles.corner, styles.topLeft]} /><View style={[styles.corner, styles.topRight]} />
          <View style={[styles.corner, styles.bottomLeft]} /><View style={[styles.corner, styles.bottomRight]} />
          <View style={styles.beam} />
        </View>}
        {profileScan && <Pressable accessibilityRole="switch" accessibilityState={{ checked: torch }}
          accessibilityLabel={t('手电筒')} style={[styles.light, !ready && styles.dim]} disabled={!ready}
          onPress={() => setTorch(value => !value)}>
          <Flashlight size={23} color={torch ? '#ffca42' : '#fff'} />
          <Text style={styles.hint}>{t('手电筒')}</Text>
        </Pressable>}
        {!ready && <ActivityIndicator color="#fff" size="large" style={StyleSheet.absoluteFill} />}
      </View>
    </View>}
    {!!error && <Text accessibilityLiveRegion="polite" style={[styles.error, profileScan && styles.scanError]}>{t(error)}</Text>}
    {showing && !profileScan && <View style={styles.bottom}>
      {props.mode === 'scan' ? <Text style={styles.white}>
        {t('将条码或二维码对准镜头')}
      </Text> : <Pressable accessibilityRole="button" accessibilityLabel={t('拍摄')} disabled={busy || !ready}
        style={[styles.capture, (busy || !ready) && styles.dim]} onPress={() => void takePhoto()}>
        {busy ? <ActivityIndicator color="#fff" /> : <View style={styles.shutter} />}
      </Pressable>}
    </View>}
  </View>
}

const styles = StyleSheet.create({
  dark: { backgroundColor: '#15161a' },
  bar: { ...ui.row, justifyContent: 'space-between', paddingHorizontal: 8, height: 56 },
  icon: { width: 44, height: 48, alignItems: 'center', justifyContent: 'center' },
  heading: { color: '#fff', fontWeight: '600', fontSize: 18 },
  scanFrame: { width: '70%', maxWidth: 330, maxHeight: '68%', borderWidth: 1, borderColor: '#ffffff44' },
  light: { marginTop: 28, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 12,
    borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.42)' },
  hint: { color: '#fff', fontSize: 14, lineHeight: 22 },
  scanError: { color: '#ff919a' },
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
