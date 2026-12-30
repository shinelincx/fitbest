import { themedStyles, usePalette } from './appTheme'
import { useEffect, useState } from 'react'
import { BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import Svg, { Defs, LinearGradient, Path, Rect, Circle, Stop } from 'react-native-svg'
import { useTranslation } from 'react-i18next'
import Watch from 'lucide-react-native/icons/watch'
import Bluetooth from 'lucide-react-native/icons/bluetooth'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import { useDevices, type DeviceState } from '../src/context/DeviceContext'
import { DetailHeader, detailStylesFor } from './DetailUI'
import { isSportMachine } from './showMachines'
import { useSportMachines } from './useSportMachines'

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

function SensorArt({ watch }: { watch: boolean }) {
  return <Svg width={64} height={66} viewBox="0 0 64 66" accessible={false}>
    <Defs>
      <LinearGradient id="metal" x1="0%" y1="0%" x2="100%" y2="80%">
        <Stop offset="0%" stopColor="#202126"/><Stop offset="38%" stopColor="#676971"/>
        <Stop offset="55%" stopColor="#202127"/><Stop offset="100%" stopColor="#111116"/>
      </LinearGradient>
    </Defs>
    {watch ? <>
      <Rect x="19" y="1" width="26" height="64" rx="7" fill="url(#metal)"/>
      <Rect x="52" y="24" width="5" height="9" rx="2" fill="#15151a"/>
      <Circle cx="32" cy="33" r="23" fill="url(#metal)"/>
      <Circle cx="32" cy="33" r="19" fill="#111216" stroke="#686975"/>
      <Path d="M32 20v2 M32 44v2 M19 33h2 M43 33h2 M24 27l8 6 8-9" fill="none" stroke="#fff" strokeWidth={1.6} strokeLinecap="round"/>
      <Path d="M32 33l9 7" stroke="#ff323e" strokeWidth={1.5}/>
    </> : <>
      <Path d="M20 10Q34 -1 44 9Q53 20 43 55Q40 67 25 60Q6 54 20 10Z" fill="url(#metal)"/>
      <Path d="M25 16Q35 9 38 18L33 48Q26 58 22 45Z" fill="#f4f4f5"/>
      <Rect x="19" y="9" width="23" height="28" rx="9" fill="#101114" stroke="#414249" transform="rotate(10,30,23)"/>
      <Path d="M24 23h4l2-5 3 10 2-5h3" stroke="#fc4353" strokeWidth="1.4" fill="none"/>
    </>}
  </Svg>
}

type Props = { heartOnly?: boolean; onClose: () => void; onOpen?: (device: DeviceState) => void }
export default function DeviceHub({ heartOnly = false, onClose, onOpen }: Props) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const ui = detailStylesFor(palette)
  const { t } = useTranslation()
  const { devices, connectDevice, disconnectDevice, allScanning, allError, scanAllDevices } = useDevices()
  const [attempted, setAttempted] = useState(false)
  const [chooseSensor, setChooseSensor] = useState(false)
  const catalog = useSportMachines()
  const connected = Object.values(devices).filter(d => d.connected && (heartOnly ? d.type === 'heartRate' : isSportMachine(d.type)))
  const noEquipment = !heartOnly && !catalog.length
  const busy = allScanning || Object.values(devices).some(d => d.status === 'scanning' || d.status === 'connecting')
  const error = heartOnly ? devices.heartRate.status === 'failed' && t('连接失败，请重试') : allError
  useEffect(() => {
    const event = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!busy) {
        if (chooseSensor && !connected.length) setChooseSensor(false)
        else onClose()
      }
      return true
    })
    return () => event.remove()
  }, [busy, chooseSensor, connected.length, onClose])
  function search() {
    setAttempted(true)
    if (heartOnly) void connectDevice('heartRate').then(ok => { if (ok) setChooseSensor(false) })
    else if (catalog.length) void scanAllDevices(false, catalog.map(item => item.type))
  }
  if (heartOnly && chooseSensor && !connected.length) return <View style={ui.screen}>
    <DetailHeader dark={palette.dark} title={t('心率设备')} disabled={busy} onBack={() => setChooseSensor(false)}/>
    <ScrollView contentContainerStyle={styles.sensorList}>
      {['心率带 / 臂带', '智能手表'].map((label, index) =>
        <Pressable key={label} accessibilityRole="button" disabled={busy} onPress={search}
          style={({ pressed }) => [styles.sensor, pressed && { opacity: 0.65 }]}>
          <SensorArt watch={index === 1}/>
          <Text style={[styles.addLabel, styles.device]}>{t(label)}</Text>
        </Pressable>)}
      <Text style={ui.muted}>{t('请在手表上开启蓝牙心率广播，再搜索设备。')}</Text>
      {busy && <Text style={styles.notice}>{t('连接中…')}</Text>}
      {attempted && !!error && !busy && <Text style={styles.notice}>{error} · {t('设备需支持标准蓝牙心率服务（HRS）。')}</Text>}
    </ScrollView>
  </View>
  return <View style={ui.screen}>
    <DetailHeader dark={palette.dark} title={t(heartOnly ? '心率设备' : '我的设备')} disabled={busy} onBack={onClose}/>
    {connected.length ? <ScrollView contentContainerStyle={ui.content}>
      {connected.map(d => {
        const selectable = !!onOpen && catalog.some(item => item.type === d.type)
        return <View style={[ui.card, ui.row]} key={d.type}>
          {heartOnly ? <Watch color="#00bdbc" size={25}/> : <Bluetooth color="#fb2637" size={24}/>}
          <Pressable accessibilityRole={selectable ? 'button' : undefined} disabled={!selectable || busy}
            style={styles.device} onPress={() => onOpen?.(d)}>
            <Text style={ui.section}>{d.name}</Text>
            <Text style={ui.muted}>{t('已连接')}{heartOnly ? ' · ' + (d.metrics.heartRate ? d.metrics.heartRate + ' bpm' : t('等待心率数据')) : ''}</Text>
          </Pressable>
          {selectable && <ChevronRight size={18} color={palette.muted}/>}
          <Pressable accessibilityRole="button" disabled={busy || d.running} style={styles.disconnect} onPress={() => disconnectDevice(d.type)}>
            <Text style={d.running ? ui.muted : ui.error}>{t('断开')}</Text>
          </Pressable>
        </View>
      })}
    </ScrollView> : <View style={[styles.empty, !heartOnly && styles.offset]}>
      {heartOnly && <EmptyBox/>}
      <Text style={styles.emptyLabel}>{t(noEquipment ? '暂无可用器械' : '暂无设备')}</Text>
    </View>}
    {(attempted || heartOnly) && !!error && !busy && <Text style={styles.notice}>{error}</Text>}
    {!noEquipment && (!heartOnly || !connected.length) && <Pressable accessibilityRole="button" disabled={busy}
      onPress={() => heartOnly ? setChooseSensor(true) : search()}
      style={[ui.secondary, styles.add, heartOnly && styles.heartAdd]}>
      <Text style={styles.addLabel}>{t(busy ? '搜索中' : '添加设备')}</Text>
    </Pressable>}
  </View>
}

const stylesFor = themedStyles(palette => StyleSheet.create({
  sensorList: { paddingHorizontal: 16, paddingVertical: 26, gap: 24 },
  sensor: { paddingVertical: 12, paddingHorizontal: 14, backgroundColor: palette.card, borderRadius: 12, minHeight: 90, flexDirection: 'row', alignItems: 'center', gap: 21 },
  device: { flex: 1, gap: 5 },
  disconnect: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 5 },
  empty: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 9 },
  offset: { paddingTop: 82 },
  emptyLabel: { fontSize: 15, color: palette.muted },
  add: { marginHorizontal: 15, marginBottom: 20, minHeight: 60, boxShadow: '0 1px 14px rgba(0,0,0,.04)' },
  heartAdd: { marginHorizontal: 20, boxShadow: 'none' },
  addLabel: { fontSize: 16, fontWeight: '600', color: palette.text },
  notice: { ...detailStylesFor(palette).error, margin: 15, textAlign: 'center' },
}))
