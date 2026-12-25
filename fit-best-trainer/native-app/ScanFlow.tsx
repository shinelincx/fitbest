import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import Nfc from 'lucide-react-native/icons/nfc'
import MonitorSmartphone from 'lucide-react-native/icons/monitor-smartphone'
import TriangleAlert from 'lucide-react-native/icons/triangle-alert'
import { detailStyles as ui } from './DetailUI'
import { ActivityIndicator, Alert, AppState, BackHandler, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { getAccessUserId } from '../src/api/client'
import { parseCmReportQr, parseCmReportViewQr } from '../src/api/cmReportImport'
import { readCmReportPreview } from '../src/api/cmReportPreview'
import { formatDeviceLoginName, parseDeviceLoginQr, submitDeviceLogin } from '../src/api/deviceLogin'
import { parseEquipmentLabel, parseNfcEquipmentLabel } from '../src/ble/equipmentLabel'
import { useDevices } from '../src/context/DeviceContext'
import { readTextOnce } from '../src/platform/nfc'
import type { MachineType } from '../src/types'
import { isCloudAuthed } from '../src/utils/auth'
import { stageCmReportDraft } from '../src/utils/cmReportDraft'
import NativeCamera from './NativeCamera'
import { parseShareLink, type ShareLink } from './shareLink'

export type ScanResult =
  | { kind: 'equipment'; value: MachineType }
  | { kind: 'report-import' | 'report-view' | 'device-login'; value: string }

type Props = { mode: 'scan' | 'nfc'; onClose: () => void; onRoute: (result: ScanResult) => void; onShare: (link: ShareLink) => void }

export default function ScanFlow({ mode, onClose, onRoute, onShare }: Props) {
  const { t } = useTranslation()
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
        const share = parseShareLink(value)
        if (share) { onShare(share); return }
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
      if (!label) throw new Error(mode === 'scan' ? '二维码无法识别' : '无法识别的器械标签')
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
  }, [mode, machineNavigation, devices, connectDevice, onRoute, onShare])

  const handleScan = useRef(process)
  useLayoutEffect(() => { handleScan.current = process }, [process])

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

  useEffect(() => {
    if (!processing) return
    const listener = BackHandler.addEventListener('hardwareBackPress', () => true)
    return () => listener.remove()
  }, [processing])

  // The Bluetooth picker owns its own native modal while a connection is pending.
  if (processing) return <View style={styles.processing}>
    <ActivityIndicator size="large" color="#fb2637" />
    <Text style={styles.progressText} accessibilityLiveRegion="polite">
      {t(mode === 'nfc' ? '正在连接指定器械，请稍候…' : '正在处理，请稍候…')}
    </Text>
  </View>
  if (mode === 'scan' && !error) {
    return <NativeCamera mode="scan" onClose={onClose} onScan={value => void process(value)} />
  }

  const Icon = error ? TriangleAlert : Nfc
  return <Modal transparent visible animationType="slide" onRequestClose={onClose} statusBarTranslucent>
    <View style={styles.overlay}>
      <View style={styles.sheet} accessibilityViewIsModal>
        <View style={styles.handle} />
        <ScrollView contentContainerStyle={styles.content}>
          <Text accessibilityRole="header" style={styles.title}>{t(mode === 'nfc' ? '扫描 NFC' : '扫码')}</Text>
          <Text accessibilityLiveRegion="polite" style={error ? styles.error : styles.message}>
            {t(error || '请将手机靠近器械 NFC 标签')}
          </Text>
          <View style={[styles.signal, !!error && styles.problem]}>
            <Icon size={37} color={error ? '#fb2637' : '#fff'} />
          </View>
        </ScrollView>
        <View style={styles.actions}>
          {!!error && <Pressable accessibilityRole="button" style={ui.primary} onPress={() => { setError(''); setAttempt(value => value + 1) }}>
            <Text style={ui.primaryText}>{t('重新扫描')}</Text>
          </Pressable>}
          <Pressable accessibilityRole="button" style={styles.cancel} onPress={onClose}><Text style={ui.secondaryText}>{t('返回')}</Text></Pressable>
        </View>
      </View>
    </View>
  </Modal>
}

export function DeviceLogin({ scanId, onClose, onLogin }: { scanId: string; onClose: () => void; onLogin: () => void }) {
  const { t } = useTranslation()
  const userId = isCloudAuthed() ? getAccessUserId() : null
  const [preview, setPreview] = useState<string>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(!!userId)
  const active = useRef<AbortController | undefined>(undefined)
  const close = useRef(onClose)
  useLayoutEffect(() => { close.current = onClose }, [onClose])

  const submit = useCallback((operation: 'inspect' | 'confirm') => {
    if (!userId || active.current) return
    const controller = new AbortController()
    active.current = controller
    const timeout = setTimeout(() => controller.abort(), 10000)
    void submitDeviceLogin(operation, scanId, userId, controller.signal).then(result => {
      if (active.current !== controller) return
      if (operation === 'inspect') setPreview(formatDeviceLoginName(result.deviceName) || t('设备端应用'))
      else {
        close.current()
        Alert.alert(t('设备登录成功'))
      }
    }).catch(reason => {
      if (active.current === controller) setError(reason instanceof Error ? reason.message : '设备登录未成功，请重试。')
    }).finally(() => {
      clearTimeout(timeout)
      if (active.current === controller) {
        active.current = undefined
        setBusy(false)
      }
    })
  }, [scanId, userId, t])

  useEffect(() => {
    submit('inspect')
    return () => {
      active.current?.abort()
      active.current = undefined
    }
  }, [submit])

  return <Modal transparent visible animationType="slide" onRequestClose={onClose} statusBarTranslucent>
    <View style={styles.overlay}>
      <View style={styles.sheet} accessibilityViewIsModal>
        <View style={styles.handle} />
        <ScrollView contentContainerStyle={styles.content}>
          <Text accessibilityRole="header" style={styles.title}>{t('设备扫码登录')}</Text>
          <View style={styles.loginIcon}>
            {busy ? <ActivityIndicator size="large" color="#00b8b0" /> : <MonitorSmartphone size={46} color="#00b8b0" />}
          </View>
          {!!userId && !!preview && <Text style={styles.device}>{preview}</Text>}
          {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{t(error)}</Text>
            : (!userId || !preview) && <Text style={styles.message} accessibilityLiveRegion="polite">
              {t(userId ? '正在核对设备…' : '请先登录 FitBest，再确认设备登录。')}
            </Text>}
        </ScrollView>
        <View style={styles.actions}>
          <Pressable accessibilityRole="button" style={[ui.primary, busy && styles.disabled]} disabled={busy}
            onPress={userId ? () => {
              setBusy(true)
              setError('')
              submit(preview ? 'confirm' : 'inspect')
            } : onLogin}>
            <Text style={ui.primaryText}>{t(busy ? '正在处理，请稍候…' : userId ? preview ? '确认登录设备' : '重试' : '登录')}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" style={ui.secondary} onPress={onClose}>
            <Text style={ui.secondaryText}>{t('取消')}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  </Modal>
}

const styles = StyleSheet.create({
  processing: { flex: 1, backgroundColor: '#15161a', alignItems: 'center', justifyContent: 'center', gap: 16 },
  progressText: { color: 'white', textAlign: 'center', fontSize: 16 },
  overlay: { flex: 1, backgroundColor: '#0008', justifyContent: 'flex-end' },
  sheet: { maxHeight: '90%', backgroundColor: '#fff', borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingTop: 10 },
  handle: { backgroundColor: '#dedede', borderRadius: 3, height: 5, width: 50, alignSelf: 'center' },
  content: { alignItems: 'center', paddingHorizontal: 25, paddingTop: 32, paddingBottom: 36, gap: 20 },
  title: { fontSize: 20, fontWeight: '600', color: '#0d0e10', textAlign: 'center' },
  message: { color: '#858585', textAlign: 'center', fontSize: 14, lineHeight: 22 },
  error: { ...ui.error, textAlign: 'center' },
  signal: { justifyContent: 'center', alignItems: 'center', width: 100, height: 100, borderRadius: 50, backgroundColor: '#fa5361', marginVertical: 56 },
  problem: { backgroundColor: '#ffecee', marginVertical: 18 },
  loginIcon: { justifyContent: 'center', alignItems: 'center', width: 96, height: 96, borderRadius: 48, backgroundColor: '#dffaf7', marginVertical: 8 },
  device: { textAlign: 'center', fontSize: 18, color: '#131517', fontWeight: '700' },
  actions: { paddingHorizontal: 16, paddingBottom: 30, gap: 8 },
  disabled: { backgroundColor: '#d9dfe5' },
  cancel: { ...ui.secondary, backgroundColor: '#f7f7f7' },
})
