import { useRef, useState } from 'react'
import { CameraView, useCameraPermissions, type CameraCapturedPicture } from 'expo-camera'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import { Pressable, StyleSheet, Text, View } from 'react-native'

type Props = { onClose: () => void } & (
  | { mode: 'scan'; onScan: (value: string) => void; inventory?: boolean }
  | { mode: 'photo'; onPhoto: (value: CameraCapturedPicture) => void }
)

export default function NativeCamera(props: Props) {
  const [permission, requestPermission] = useCameraPermissions()
  const camera = useRef<CameraView>(null)
  const delivered = useRef(false)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [mirror, setMirror] = useState(true)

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

  return <View style={styles.screen}>
    <View style={styles.top}>
      <Pressable accessibilityRole="button" style={styles.action} disabled={busy} onPress={props.onClose}>
        <Text style={styles.white}>关闭</Text>
      </Pressable>
      {props.mode === 'photo' && <Pressable accessibilityRole="button" style={styles.action} disabled={busy}
        onPress={() => setMirror(previous => !previous)}><Text style={styles.white}>镜像预览 {mirror ? '开' : '关'}</Text></Pressable>}
    </View>
    {permission?.granted ? <CameraView ref={camera} facing={props.mode === 'photo' ? 'front' : 'back'}
      mirror={false} style={[styles.camera, props.mode === 'photo' && mirror && styles.mirror]} onCameraReady={() => setReady(true)}
      onMountError={() => setError('相机无法启动，请稍后重试。')}
      barcodeScannerSettings={props.mode === 'scan' ? { barcodeTypes: props.inventory ? ['qr', 'code128'] : ['qr'] } : undefined}
      onBarcodeScanned={props.mode === 'scan' ? event => {
        if (delivered.current || !event.data) return
        delivered.current = true
        props.onScan(event.data)
      } : undefined} /> : <View style={styles.permission}>
      <Text style={styles.white}>请允许使用相机</Text>
      <Pressable accessibilityRole="button" style={styles.action} onPress={() => void requestPermission()}>
        <Text style={styles.white}>开启相机权限</Text>
      </Pressable>
    </View>}
    <View style={styles.bottom}>
      {!!error && <Text accessibilityLiveRegion="polite" style={styles.white}>{error}</Text>}
      {props.mode === 'scan' ? <Text style={styles.white}>将二维码对准镜头</Text>
        : <Pressable accessibilityRole="button" disabled={busy || !ready} style={styles.capture}
          onPress={() => void takePhoto()}><Text>拍摄</Text></Pressable>}
    </View>
  </View>
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#101113' },
  camera: { flex: 1 },
  mirror: { transform: [{ scaleX: -1 }] },
  top: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 12 },
  bottom: { alignItems: 'center', padding: 16, minHeight: 72, gap: 12 },
  action: { paddingHorizontal: 14, minHeight: 44, justifyContent: 'center' },
  permission: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 12 },
  capture: { minHeight: 48, minWidth: 62, alignItems: 'center', justifyContent: 'center', borderRadius: 24, backgroundColor: '#fff' },
  white: { color: '#fff', fontWeight: '600' },
})
