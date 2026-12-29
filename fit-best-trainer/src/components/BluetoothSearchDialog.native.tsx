import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Animated, AppState, Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useSheetMotion } from './useSheetMotion.native'
import Bluetooth from 'lucide-react-native/icons/bluetooth'
import BluetoothSearching from 'lucide-react-native/icons/bluetooth-searching'
import ArrowLeft from 'lucide-react-native/icons/arrow-left'
import HeartPulse from 'lucide-react-native/icons/heart-pulse'
import { SafeAreaView } from 'react-native-safe-area-context'
import { nativeBleTransport } from '../platform/ble/index.native'
import { startSearchRound } from '../platform/ble/searchRound'
import type { BluetoothSearchRequest } from '../platform/ble/searchRequest'
import type { BleDeviceRef } from '../platform/ble/types'

export type { BluetoothSearchRequest } from '../platform/ble/searchRequest'

const Sheet = Animated.createAnimatedComponent(SafeAreaView)
const SHEET_FRACTION = 0.6

const quickHints = [
  '请开启手机蓝牙权限，若系统提示需要位置权限，请一并允许',
  '请确保设备电源已开启',
  '请确保左上角的设备类型正确',
  '如设备已连接手机系统蓝牙，请先断开再搜索',
  '请确保你的设备支持蓝牙功能',
]

function ScanningBadge({ reduced }: { reduced: boolean }) {
  const [progress] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (reduced) return
    const pulse = Animated.loop(Animated.timing(progress, {
      toValue: 1, duration: 1500, useNativeDriver: true, isInteraction: false,
    }))
    pulse.start()
    return () => pulse.stop()
  }, [progress, reduced])
  return <View style={styles.pulse}>
    {!reduced && <Animated.View style={[styles.wave, {
      opacity: progress.interpolate({ inputRange: [0, 0.8, 1], outputRange: [1, 0.68, 0] }),
      transform: [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [1, 2.3] }) }],
    }]}/>}
    <BluetoothSearching color="#fff" size={21} strokeWidth={1.5}/>
  </View>
}

export default function BluetoothSearchDialog({ request }: { request: BluetoothSearchRequest }) {
  const { t } = useTranslation()
  const quick = !!request.quickStart && !request.autoSelect
  const [devices, setDevices] = useState<BleDeviceRef[]>([])
  const [attempt, setAttempt] = useState<{ id: string; failed: boolean }>()
  const connecting = !!attempt && !attempt.failed
  const [timedOut, setTimedOut] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [round, setRound] = useState(0)
  const finish = useRef<(device: BleDeviceRef | null) => void>(() => undefined)
  const interacting = useRef(false)
  const stopped = useRef<Promise<void>>(Promise.resolve())
  const close = () => finish.current(null)
  const sheetHeight = Math.ceil(useWindowDimensions().height * SHEET_FRACTION)
  const dragStart = useRef(0)
  const { shade, position, translateY, closing, stopMotion, setShown, reduced, onClosing, transition } = useSheetMotion(quick, sheetHeight)
  function resetDrag() {
    if (closing.current) return
    if (reduced) {
      position.setValue(1)
      shade.setValue(1)
    } else void transition(true)
  }

  useEffect(() => {
    interacting.current = false
    const search = startSearchRound({
      request, transport: nativeBleTransport, previous: stopped.current, showAll,
      isForeground: () => AppState.currentState !== 'background',
      onClosing: quick ? onClosing : undefined,
      onHeartAttempt: (device, failed) => setAttempt({ id: device.id, failed }),
      interacting: () => interacting.current, onDevices: setDevices, onTimeout: () => setTimedOut(true),
    })
    finish.current = search.finish
    const lifecycle = AppState.addEventListener('change', state => {
      if (state === 'background') {
        search.background()
        if (closing.current) stopMotion()
      }
    })
    return () => {
      lifecycle.remove()
      stopped.current = search.dispose()
    }
  }, [request, round, showAll, quick, onClosing, stopMotion, closing])

  if (request.autoSelect) return null

  const empty = !devices.length
  const showActions = !quick || !empty || (request.allowUnfiltered && (timedOut || showAll))
  const title = <Text accessibilityRole="header" style={[styles.title, quick && styles.quickTitle]}>
    {t(timedOut && empty ? '未发现设备' : empty ? '搜索中…' : '搜索智能器械')}
  </Text>
  function retry(toggleFilter = false) {
    if (closing.current) return
    if (toggleFilter) setShowAll(current => !current)
    setAttempt(undefined)
    setDevices([])
    setTimedOut(false)
    setRound(value => value + 1)
  }
  if (request.heartRate) return <Modal visible animationType="fade" statusBarTranslucent navigationBarTranslucent
    onShow={() => setShown(true)} onRequestClose={close}>
    <SafeAreaView style={styles.heartPage} accessibilityViewIsModal onAccessibilityEscape={close}>
      <Pressable style={styles.back} disabled={connecting} accessibilityRole="button" accessibilityLabel={t('返回')} onPress={close}>
        <ArrowLeft size={26} color="#131516"/>
      </Pressable>
      <View style={styles.heartHeader}>
        <Text accessibilityRole="header" style={styles.heartTitle}>{t('心率设备')}</Text>
        {!empty && !timedOut && !attempt && <ActivityIndicator color="#fa283a"/>}
      </View>
      {empty && !timedOut ? <View style={styles.heartScan}>
        <ScanningBadge reduced={reduced}/>
      </View> : <ScrollView contentContainerStyle={styles.heartResults}
        onScrollBeginDrag={() => { interacting.current = true }} onScrollEndDrag={() => { interacting.current = false }}>
        {empty ? <View style={styles.noSensor}>
          <HeartPulse color="#fb2637" size={44} strokeWidth={1.5}/>
          <Text style={styles.device}>{t('未发现设备')}</Text>
          <Text style={styles.hint}>{t('请佩戴心率带或开启手表的心率广播。')}</Text>
          <Text style={styles.hint}>{t('设备需支持标准蓝牙心率服务（HRS）。')}</Text>
        </View> : devices.map(device => <Pressable key={device.id} accessibilityRole="button" disabled={connecting}
          accessibilityState={{ disabled: connecting, busy: connecting && attempt?.id === device.id }}
          onPressIn={() => { interacting.current = true }} onPressOut={() => { interacting.current = false }}
          onPress={() => finish.current(device)} style={styles.heartRow}>
          <HeartPulse size={29} color="#25262a" strokeWidth={1.6}/>
          <View style={styles.heartName}>
            <Text style={styles.device} numberOfLines={2}>{device.name || t('未命名设备')}</Text>
            {attempt?.id === device.id && attempt.failed &&
              <Text accessibilityRole="alert" style={styles.heartError}>{t('连接失败，请重试')}</Text>}
          </View>
          <View style={[styles.connect, connecting && attempt?.id !== device.id && { opacity: 0.4 }]}>
            {connecting && attempt?.id === device.id ? <View style={styles.heartProgress}>
              <ActivityIndicator size="small" color="#fff"/>
              <Text style={styles.connectLabel}>{t('连接中…')}</Text>
            </View> : <Text style={styles.connectLabel}>{t('连接')}</Text>}
          </View>
        </Pressable>)}
      </ScrollView>}
      {!connecting && (timedOut || showAll || attempt?.failed) && <Pressable accessibilityRole="button" onPress={() => retry(true)} style={styles.action}>
        <Text style={styles.hint}>{t(showAll ? '支持标准蓝牙心率服务的设备' : '找不到设备？显示附近全部蓝牙设备')}</Text>
      </Pressable>}
      {!connecting && (timedOut || attempt?.failed) && <Pressable accessibilityRole="button" onPress={() => retry()} style={styles.heartRetry}>
        <Text style={styles.device}>{t('重新搜索')}</Text>
      </Pressable>}
    </SafeAreaView>
  </Modal>

  return <Modal transparent animationType={quick ? 'none' : 'slide'} visible onRequestClose={close}
    onShow={quick ? () => setShown(true) : undefined} statusBarTranslucent navigationBarTranslucent={quick}>
    <View style={styles.overlay}>
      <Animated.View pointerEvents="none" style={[styles.shade, { opacity: shade }]}/>
      <Pressable accessibilityRole="button" accessibilityLabel={t('取消')} style={StyleSheet.absoluteFill} onPress={close}/>
      <Sheet edges={['bottom']} accessibilityViewIsModal onAccessibilityEscape={close}
        style={[styles.sheet, quick && styles.quickSheet, { transform: [{ translateY }] }]}>
        <View onStartShouldSetResponder={() => quick && !closing.current}
          onResponderGrant={event => {
            if (closing.current) return
            stopMotion()
            dragStart.current = event.nativeEvent.pageY
          }}
          onResponderMove={event => {
            if (closing.current) return
            const distance = Math.max(0, event.nativeEvent.pageY - dragStart.current)
            const fraction = Math.max(0, 1 - distance / sheetHeight)
            position.setValue(fraction)
            shade.setValue(fraction)
          }}
          onResponderRelease={event => event.nativeEvent.pageY - dragStart.current > 65 ? close() : resetDrag()}
          onResponderTerminate={resetDrag}>
          <View style={styles.handle}/>
          {quick && title}
        </View>
        <ScrollView style={styles.list} contentContainerStyle={[styles.content, quick && styles.quickContent]} keyboardShouldPersistTaps="handled"
          onScrollBeginDrag={() => { interacting.current = true }}
          onScrollEndDrag={() => { interacting.current = false }}>
          {!quick && title}
          {empty && (timedOut ? quick ? <View style={styles.quickHelp}>
            {quickHints.map(hint => <View key={hint} style={styles.tipRow}>
              <View style={styles.bullet}/><Text style={styles.tip}>{t(hint)}</Text>
            </View>)}
          </View> : <View style={styles.help}>
            {['检查蓝牙权限并将器械开机', '确认器械类型与当前选择一致', '断开其他设备后重新搜索'].map((hint, i) =>
              <Text key={hint} style={styles.secondary}>{i + 1}. {t(hint)}</Text>)}
          </View> : <>
            <Text style={styles.hint}>{t('扫描附近可用的设备')}</Text>
            <View style={[styles.search, quick && styles.quickSearch]}>
              {quick ? <ScanningBadge reduced={reduced}/> : <View style={styles.badge}><Bluetooth color="#fff" size={24}/></View>}
            </View>
          </>)}
          {devices.map(device => <Pressable key={device.id} accessibilityRole="button"
            onPressIn={() => { interacting.current = true }} onPressOut={() => { interacting.current = false }}
            onPress={() => finish.current(device)} style={styles.row}>
            <Bluetooth size={22} color="#fb2637"/>
            <View style={styles.detail}>
              <Text style={styles.device}>{device.name || t('未命名设备')}</Text>
              <Text style={styles.secondary}>{request.deviceTypeLabel?.(device) ?? t('未知类型')}</Text>
            </View>
            {device.rssi !== undefined && <Text style={styles.secondary}>{device.rssi} dBm</Text>}
          </Pressable>)}
          {timedOut && !empty && <Text style={styles.hint}>{t('没找到想连接的设备？')}</Text>}
        </ScrollView>
        {timedOut && <Pressable accessibilityRole="button" onPress={() => retry()} style={[styles.retry, quick && !showActions && styles.quickRetry]}>
          <Text style={styles.retryLabel}>{t('重新搜索')}</Text>
        </Pressable>}
        {showActions && <View style={styles.actions}>
          {!!request.allowUnfiltered && <Pressable accessibilityRole="button" style={styles.action}
            onPress={() => retry(true)}>
            <Text style={styles.secondary}>{t(showAll ? '仅显示智能器械' : '查看全部蓝牙设备')}</Text>
          </Pressable>}
          <Pressable accessibilityRole="button" onPress={close} style={styles.action}>
            <Text style={styles.secondary}>{t('取消')}</Text>
          </Pressable>
        </View>}
      </Sheet>
    </View>
  </Modal>
}

const styles = StyleSheet.create({
  heartPage: { flex: 1, backgroundColor: '#f8f8f8', paddingHorizontal: 20 },
  back: { width: 46, height: 56, marginLeft: -15, alignItems: 'center', justifyContent: 'center' },
  heartHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 29 },
  heartTitle: { fontSize: 22, color: '#111', fontWeight: '700' },
  heartScan: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: '42%' },
  heartResults: { flexGrow: 1, gap: 14, paddingVertical: 14 },
  heartName: { flex: 1, gap: 5 },
  heartError: { color: '#c42230', fontSize: 13 },
  heartProgress: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  heartRow: { flexDirection: 'row', alignItems: 'center', gap: 19, minHeight: 94, borderRadius: 14, padding: 20, backgroundColor: 'white' },
  noSensor: { flex: 1, gap: 14, justifyContent: 'center', alignItems: 'center', paddingBottom: 38 },
  connect: { minHeight: 30, paddingHorizontal: 21, justifyContent: 'center', backgroundColor: '#fb2637', borderRadius: 19 },
  connectLabel: { color: '#fff', fontSize: 13, fontWeight: '600' },
  heartRetry: { minHeight: 60, marginBottom: 20, backgroundColor: '#fff', borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  overlay: { flex: 1, justifyContent: 'flex-end' },
  shade: { ...StyleSheet.absoluteFill, backgroundColor: '#0008' },
  sheet: { height: `${SHEET_FRACTION * 100}%`, paddingHorizontal: 20, borderTopLeftRadius: 14, borderTopRightRadius: 14, backgroundColor: 'white' },
  quickSheet: { paddingHorizontal: 16 },
  quickTitle: { paddingTop: 27, paddingBottom: 24, fontWeight: '500' },
  quickContent: { paddingTop: 0 },
  quickSearch: { paddingBottom: 103 },
  pulse: { width: 60, height: 60, borderRadius: 30, backgroundColor: '#fb2637', alignItems: 'center', justifyContent: 'center' },
  wave: { ...StyleSheet.absoluteFill, borderRadius: 30, backgroundColor: '#fb2637' },
  quickHelp: { gap: 15, paddingHorizontal: 13, paddingTop: 6 },
  tipRow: { flexDirection: 'row', gap: 6 },
  bullet: { width: 6, height: 6, marginTop: 7, borderRadius: 3, backgroundColor: '#fb2637' },
  tip: { flex: 1, color: '#101010', fontSize: 14, lineHeight: 20 },
  quickRetry: { marginBottom: 40, minHeight: 60 },
  handle: { width: 50, height: 5, marginVertical: 10, alignSelf: 'center', borderRadius: 3, backgroundColor: '#ddd' },
  content: { flexGrow: 1, paddingVertical: 18 },
  title: { fontWeight: '600', color: '#0e0f11', fontSize: 21, textAlign: 'center', paddingBottom: 23 },
  hint: { color: '#888', fontSize: 14, textAlign: 'center' },
  search: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 16 },
  badge: { width: 102, height: 102, borderRadius: 51, backgroundColor: '#fc515f', justifyContent: 'center', alignItems: 'center' },
  help: { gap: 18, paddingHorizontal: 12, paddingTop: 20 },
  retry: { minHeight: 56, backgroundColor: '#fb2637', borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  retryLabel: { color: '#fff', fontSize: 16, fontWeight: '600' },
  actions: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', paddingBottom: 6 },
  action: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 },
  row: { minHeight: 68, borderRadius: 12, marginBottom: 8, padding: 12, backgroundColor: '#f7f7f8', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  detail: { flex: 1, gap: 4 },
  device: { fontWeight: '600', color: '#0e0f11', fontSize: 16 },
  secondary: { color: '#6b7280' },
  list: { flex: 1 },
})
