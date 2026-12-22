import { useEffect, useRef, useState } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { nativeBleTransport } from '../platform/ble/index.native'
import type { BluetoothSearchRequest } from '../platform/ble/searchRequest'
import type { BleDeviceRef } from '../platform/ble/types'

export type { BluetoothSearchRequest } from '../platform/ble/searchRequest'

export default function BluetoothSearchDialog({ request }: { request: BluetoothSearchRequest }) {
  const { t } = useTranslation()
  const [devices, setDevices] = useState<BleDeviceRef[]>([])
  const [timedOut, setTimedOut] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [round, setRound] = useState(0)
  const finish = useRef<(device: BleDeviceRef | null) => void>(() => undefined)
  const interacting = useRef(false)
  const stopped = useRef<Promise<void>>(Promise.resolve())

  useEffect(() => {
    let closed = false
    let ending: Promise<void> | undefined
    let scan: Promise<void> | undefined
    let hint: ReturnType<typeof setTimeout> | undefined
    const previous = stopped.current
    const found = new Map<string, BleDeviceRef>()
    let changed = false

    function publish() {
      if (closed || !changed || interacting.current) return
      changed = false
      setDevices([...found.values()].sort((a, b) => (b.rssi ?? -Infinity) - (a.rssi ?? -Infinity)))
    }

    function stop() {
      ending ??= previous.then(() => scan).catch(() => undefined).then(() => nativeBleTransport.stopScan()).catch(() => undefined)
      stopped.current = ending
      return ending
    }

    function complete(device: BleDeviceRef | null, error?: unknown) {
      if (closed) return
      closed = true
      void stop().then(() => request.finish(device, error))
    }

    setDevices([])
    setTimedOut(false)
    interacting.current = false
    finish.current = complete

    // Let React finish this effect before an advertisement can complete the request.
    const start = setTimeout(async () => {
      await previous
      if (closed) return
      scan = nativeBleTransport.startScan([], (device, services) => {
        if (closed || (!showAll && !request.matches(device, services))) return
        if (request.autoSelect) {
          complete(device)
          return
        }
        found.set(device.id, device)
        changed = true
        if (found.size === 1) publish()
      }, error => complete(null, error), !request.autoSelect)
      void scan.then(() => {
        if (closed) return
        hint = setTimeout(() => request.autoSelect ? complete(null) : setTimedOut(true), 30_000)
      }, error => complete(null, error))
    }, 0)
    const update = setInterval(publish, 3000)
    return () => {
      closed = true
      clearTimeout(start)
      clearTimeout(hint)
      clearInterval(update)
      void stop()
    }
  }, [request, round, showAll])

  if (request.autoSelect) return null

  return <Modal transparent animationType="slide" visible onRequestClose={() => finish.current(null)}>
    <View style={styles.overlay}>
      <View accessibilityViewIsModal style={styles.sheet}>
        <View style={styles.header}>
          <Text accessibilityRole="header" style={styles.title}>{t('搜索智能器械')}</Text>
          <Pressable accessibilityRole="button" onPress={() => finish.current(null)} style={styles.action}>
            <Text>{t('取消')}</Text>
          </Pressable>
        </View>
        {!!request.allowUnfiltered && <Pressable accessibilityRole="button" style={styles.action}
          onPress={() => setShowAll(current => !current)}>
          <Text>{t(showAll ? '仅显示智能器械' : '查看全部蓝牙设备')}</Text>
        </Pressable>}
        {timedOut && <View style={styles.header}>
          <Text style={styles.secondary}>{t('没找到想连接的设备？')}</Text>
          <Pressable accessibilityRole="button" onPress={() => setRound(value => value + 1)} style={styles.action}>
            <Text>{t('重新搜索')}</Text>
          </Pressable>
        </View>}
        <ScrollView style={styles.list} keyboardShouldPersistTaps="handled"
          onScrollBeginDrag={() => { interacting.current = true }}
          onScrollEndDrag={() => { interacting.current = false }}>
          {devices.map(device => <Pressable key={device.id} accessibilityRole="button"
            onPressIn={() => { interacting.current = true }} onPressOut={() => { interacting.current = false }}
            onPress={() => finish.current(device)} style={styles.row}>
            <View style={styles.detail}>
              <Text style={styles.device}>{device.name || t('未命名设备')}</Text>
              <Text style={styles.secondary}>{request.deviceTypeLabel?.(device) ?? t('未知类型')}</Text>
            </View>
            {device.rssi !== undefined && <Text style={styles.secondary}>{device.rssi} dBm</Text>}
          </Pressable>)}
          {!devices.length && <Text style={styles.empty}>{t('正在搜索附近的蓝牙设备…')}</Text>}
        </ScrollView>
      </View>
    </View>
  </Modal>
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#0008' },
  sheet: { height: '68%', padding: 20, paddingBottom: 32, borderTopLeftRadius: 22, borderTopRightRadius: 22, backgroundColor: '#f5f6f7', gap: 10 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { fontWeight: '700', color: '#0e0f11', fontSize: 22 },
  action: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 },
  row: { minHeight: 68, borderRadius: 12, marginBottom: 8, padding: 12, backgroundColor: '#fff', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  detail: { flex: 1, gap: 4 },
  device: { fontWeight: '600', color: '#0e0f11', fontSize: 16 },
  secondary: { color: '#6b7280' },
  list: { flex: 1 },
  empty: { paddingVertical: 28, textAlign: 'center', color: '#6b7280' },
})
