import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, AppState, Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import { getAccessUserId } from '../src/api/client'
import { parseCmReportQr, parseCmReportViewQr } from '../src/api/cmReportImport'
import { readCmReportPreview } from '../src/api/cmReportPreview'
import { formatDeviceLoginName, parseDeviceLoginQr, submitDeviceLogin } from '../src/api/deviceLogin'
import { parseEquipmentLabel, parseNfcEquipmentLabel } from '../src/ble/equipmentLabel'
import { useDevices } from '../src/context/DeviceContext'
import { readTextOnce } from '../src/platform/nfc'
import { isCloudAuthed } from '../src/utils/auth'
import { stageCmReportDraft } from '../src/utils/cmReportDraft'
import NativeCamera from './NativeCamera'

export interface ScanResult {
  kind: 'equipment' | 'report-import' | 'report-view' | 'device-login'
  value: string
}

type Props = { mode: 'scan' | 'nfc'; onClose: () => void; onRoute: (result: ScanResult) => void }

export default function ScanFlow({ mode, onClose, onRoute }: Props) {
  const { machineNavigation, devices, connectDevice } = useDevices()
  const [processing, setProcessing] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])

  const process = useCallback(async (value: string) => {
    setProcessing(true)
    setError('')
    try {
      if (mode === 'scan') {
        const report = parseCmReportQr(value)
        if (report.kind === 'report') {
          if (!readCmReportPreview(report.qrPayload)) throw new Error('此体测报告码无法导入，请核对秤端报告。')
          const draft = await stageCmReportDraft(report.qrPayload, isCloudAuthed() ? getAccessUserId() ?? undefined : undefined)
          if (alive.current) onRoute({ kind: 'report-import', value: draft })
          return
        }
        if (report.kind !== 'unrecognized') throw new Error('当前无法识别此体测报告码，请在秤端重新出码。')
        const view = parseCmReportViewQr(value)
        if (view.kind === 'view') {
          onRoute({ kind: 'report-view', value: view.reportId })
          return
        }
        if (view.kind !== 'unrecognized') throw new Error('体测报告查看码不适用于当前 FitBest 环境。')
        const login = parseDeviceLoginQr(value)
        if (login) {
          if (!login.scanId) throw new Error('无法识别的登录二维码')
          onRoute({ kind: 'device-login', value: login.scanId })
          return
        }
      }
      const label = mode === 'scan' ? parseEquipmentLabel(value, machineNavigation) : parseNfcEquipmentLabel(value, machineNavigation)
      if (!label) throw new Error('无法识别的器械标签')
      const connected = devices[label.type].connected && (!label.name || devices[label.type].name.toLowerCase() === label.name.toLowerCase())
      if (!connected && !(await connectDevice(label.type, undefined, label.name || undefined, mode === 'nfc' ? 'case-sensitive' : Boolean(label.name)))) {
        throw new Error('未能连接器械，请重新扫描。')
      }
      if (alive.current) onRoute({ kind: 'equipment', value: label.type })
    } catch (reason) {
      if (alive.current) setError(reason instanceof Error ? reason.message : '扫描失败，请重试。')
    } finally {
      if (alive.current) setProcessing(false)
    }
  }, [mode, machineNavigation, devices, connectDevice, onRoute])

  const handleScan = useRef(process)
  handleScan.current = process

  useEffect(() => {
    if (mode !== 'nfc') return
    const controller = new AbortController()
    const listener = AppState.addEventListener('change', state => {
      if (state === 'background') {
        controller.abort()
        setError('NFC 读取已停止，请重新扫描。')
      }
    })
    void readTextOnce(controller.signal).then(value => {
      if (!controller.signal.aborted) void handleScan.current(value)
    }, reason => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'NFC 读取未成功，请重试。')
    })
    return () => {
      controller.abort()
      listener.remove()
    }
  }, [mode, attempt])

  if (mode === 'scan' && !processing && !error) {
    return <NativeCamera mode="scan" onClose={onClose} onScan={value => void process(value)} />
  }

  return <Modal transparent visible animationType="fade" onRequestClose={processing ? () => undefined : onClose}>
    <View style={styles.overlay}>
      <View style={styles.card} accessibilityViewIsModal>
        <Text accessibilityRole="header" style={styles.title}>{mode === 'nfc' ? '扫描 NFC' : '扫码连接'}</Text>
        <Text accessibilityLiveRegion="polite" style={error ? styles.error : styles.message}>
          {error || (processing ? mode === 'nfc' ? '正在连接指定器械，请稍候…' : '正在处理，请稍候…' : '请将手机靠近器械 NFC 标签')}
        </Text>
        {!processing && <View style={styles.actions}>
          <Pressable accessibilityRole="button" style={styles.secondary} onPress={onClose}><Text>返回</Text></Pressable>
          {!!error && <Pressable accessibilityRole="button" style={styles.primary} onPress={() => { setError(''); setAttempt(value => value + 1) }}>
            <Text style={styles.white}>重新扫描</Text>
          </Pressable>}
        </View>}
      </View>
    </View>
  </Modal>
}

export function DeviceLogin({ scanId, onClose, onLogin }: { scanId: string; onClose: () => void; onLogin: () => void }) {
  const userId = isCloudAuthed() ? getAccessUserId() : null
  const [preview, setPreview] = useState<string>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const active = useRef<AbortController | undefined>(undefined)
  const close = useRef(onClose)
  close.current = onClose

  const submit = useCallback(async (operation: 'inspect' | 'confirm') => {
    if (!userId || active.current) return
    const controller = new AbortController()
    active.current = controller
    const timeout = setTimeout(() => controller.abort(), 10000)
    setBusy(true)
    setError('')
    try {
      const result = await submitDeviceLogin(operation, scanId, userId, controller.signal)
      if (active.current !== controller) return
      if (operation === 'inspect') setPreview(formatDeviceLoginName(result.deviceName) || '设备端应用')
      else {
        close.current()
        Alert.alert('设备登录成功')
      }
    } catch (reason) {
      if (active.current === controller) setError(reason instanceof Error ? reason.message : '设备登录未成功，请重试。')
    } finally {
      clearTimeout(timeout)
      if (active.current === controller) {
        active.current = undefined
        setBusy(false)
      }
    }
  }, [scanId, userId])

  useEffect(() => {
    void submit('inspect')
    return () => {
      active.current?.abort()
      active.current = undefined
    }
  }, [submit])

  return <Modal transparent visible animationType="slide" onRequestClose={onClose}>
    <View style={styles.overlay}>
      <View style={styles.card} accessibilityViewIsModal>
        <Text accessibilityRole="header" style={styles.title}>设备扫码登录</Text>
        <Text style={error ? styles.error : styles.message} accessibilityLiveRegion="polite">
          {error || (userId ? preview ?? '正在核对设备…' : '请先登录 FitBest，再确认设备登录。')}
        </Text>
        <View style={styles.actions}>
          <Pressable accessibilityRole="button" style={styles.secondary} onPress={onClose}><Text>取消</Text></Pressable>
          <Pressable accessibilityRole="button" style={styles.primary} disabled={busy}
            onPress={userId ? () => void submit(preview ? 'confirm' : 'inspect') : onLogin}>
            <Text style={styles.white}>{userId ? preview ? '确认登录设备' : '重试' : '登录'}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  </Modal>
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: '#0008', justifyContent: 'center', padding: 20 },
  card: { backgroundColor: '#fff', padding: 20, borderRadius: 16, gap: 16 },
  title: { fontSize: 22, fontWeight: '700', color: '#0e0f11' },
  message: { color: '#4b5563' },
  error: { color: '#b42318' },
  actions: { flexDirection: 'row', gap: 12 },
  secondary: { flex: 1, minHeight: 44, backgroundColor: '#eef0f3', alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  primary: { flex: 1, minHeight: 44, backgroundColor: '#0e0f11', alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  white: { color: '#fff', fontWeight: '600' },
})
