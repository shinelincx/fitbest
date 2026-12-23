import { useEffect, useState } from 'react'
import { BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg'
import { useTranslation } from 'react-i18next'
import Watch from 'lucide-react-native/icons/watch'
import Bluetooth from 'lucide-react-native/icons/bluetooth'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import { useDevices, type DeviceState } from '../src/context/DeviceContext'
import { MACHINE_MAP } from '../src/mock/data'
import { DetailHeader, detailStyles as ui } from './DetailUI'

function EmptyBox() {
  return <Svg width={116} height={74} viewBox="0 0 116 74" accessible={false}>
    <Defs>
      <LinearGradient id="lid" x1="0%" y1="0%" x2="20%" y2="100%">
        <Stop offset="0%" stopColor="#f4f4f4" /><Stop offset="100%" stopColor="#e2e2e2"/>
      </LinearGradient>
      <LinearGradient id="side" x1="0%" y1="0%" x2="0%" y2="100%">
        <Stop offset="0%" stopColor="#e0e0e0"/><Stop offset="100%" stopColor="#efefef"/>
      </LinearGradient>
    </Defs>
    <Path d="M13 12 59 0 106 12 53 30Z" fill="url(#lid)"/>
    <Path d="M13 12 53 29V73L13 59Z" fill="url(#lid)"/>
    <Path d="M53 29 106 12V58L53 73Z" fill="url(#side)"/>
    <Path d="M13 12 53 29 39 48 0 30Z" fill="url(#lid)"/>
    <Path d="M53 29 106 12 115 31 59 52Z" fill="url(#side)"/>
  </Svg>
}

type Props = { heartOnly?: boolean; onClose: () => void; onOpen?: (device: DeviceState) => void }
export default function DeviceHub({ heartOnly = false, onClose, onOpen }: Props) {
  const { t } = useTranslation()
  const { devices, connectDevice, disconnectDevice, allScanning, allError, scanAllDevices } = useDevices()
  const [attempted, setAttempted] = useState(false)
  const connected = Object.values(devices).filter(d => d.connected && (d.type === 'heartRate') === heartOnly)
  const busy = allScanning || Object.values(devices).some(d => d.status === 'scanning' || d.status === 'connecting')
  const error = heartOnly ? devices.heartRate.status === 'failed' && t('连接失败，请重试') : allError
  useEffect(() => {
    const event = BackHandler.addEventListener('hardwareBackPress', () => { if (!busy) onClose(); return true })
    return () => event.remove()
  }, [busy, onClose])
  function search() {
    setAttempted(true)
    if (heartOnly) void connectDevice('heartRate')
    else void scanAllDevices()
  }
  return <View style={ui.screen}>
    <DetailHeader title={t(heartOnly ? '心率设备' : '我的设备')} disabled={busy} onBack={onClose}/>
    {connected.length ? <ScrollView contentContainerStyle={ui.content}>
      {connected.map(d => {
        const selectable = d.type in MACHINE_MAP && !!onOpen
        return <View style={[ui.card, ui.row]} key={d.type}>
          {heartOnly ? <Watch color="#00bdbc" size={25}/> : <Bluetooth color="#fb2637" size={24}/>}
          <Pressable accessibilityRole={selectable ? 'button' : undefined} disabled={!selectable || busy}
            style={styles.device} onPress={() => onOpen?.(d)}>
            <Text style={ui.section}>{d.name}</Text>
            <Text style={ui.muted}>{t('已连接')}{heartOnly ? ' · ' + (d.metrics.heartRate ?? '—') + ' bpm' : ''}</Text>
          </Pressable>
          {selectable && <ChevronRight size={18} color="#999"/>}
          <Pressable accessibilityRole="button" disabled={busy || d.running} style={styles.disconnect} onPress={() => disconnectDevice(d.type)}>
            <Text style={d.running ? ui.muted : ui.error}>{t('断开')}</Text>
          </Pressable>
        </View>
      })}
    </ScrollView> : <View style={[styles.empty, !heartOnly && styles.offset]}>
      {heartOnly && <EmptyBox/>}
      <Text style={styles.emptyLabel}>{t('暂无设备')}</Text>
    </View>}
    {attempted && !!error && !busy && <Text style={styles.notice}>{error}</Text>}
    {(!heartOnly || !connected.length) && <Pressable accessibilityRole="button" disabled={busy} onPress={search}
      style={[ui.secondary, styles.add, heartOnly && styles.heartAdd]}>
      <Text style={styles.addLabel}>{t(busy ? '搜索中' : '添加设备')}</Text>
    </Pressable>}
  </View>
}

const styles = StyleSheet.create({
  device: { flex: 1, gap: 5 },
  disconnect: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 5 },
  empty: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 9 },
  offset: { paddingTop: 82 },
  emptyLabel: { fontSize: 15, color: '#909090' },
  add: { marginHorizontal: 15, marginBottom: 20, minHeight: 60, boxShadow: '0 1px 14px rgba(0,0,0,.04)' },
  heartAdd: { marginHorizontal: 20, boxShadow: 'none' },
  addLabel: { fontSize: 16, fontWeight: '600', color: '#131518' },
  notice: { ...ui.error, margin: 15, textAlign: 'center' },
})
