import { useEffect, useRef, useState } from 'react'
import { Alert, BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useDevices, type DeviceType } from '../src/context/DeviceContext'
import { MACHINES, MODE_LABELS } from '../src/mock/data'
import type { TrainMode } from '../src/types'
import { INTERVAL_PRESETS } from '../src/utils/trainingGoals'
import { machineCatalog } from '../src/utils/machineCatalog'
import MachineListLabel from '../src/components/MachineListLabel'
import { currentUserId, isCloudAccount, isCloudAuthed } from '../src/utils/auth'
import { useTrainingOverview } from '../src/hooks/useTrainingOverview'
import { useMachineWorkout, type TrainingSettings } from './useMachineWorkout'
import EquipmentControls from './EquipmentControls'
import MachineResult from './MachineResult'

interface Props {
  autoSearch: boolean
  onClose: () => void
  onNfc: () => void
  onRecords: (id: string) => void
  connectedType?: DeviceType
}

export default function Equipment({ autoSearch, onClose, onNfc, onRecords, connectedType }: Props) {
  const { t, i18n } = useTranslation()
  const { devices, connectDevice, disconnectDevice, scanAllDevices, allError, allScanning, machineNavigation } = useDevices()
  const catalog = machineCatalog(machineNavigation, i18n.resolvedLanguage ?? i18n.language)
  const overview = useTrainingOverview(currentUserId(), isCloudAccount() && !isCloudAuthed())
  const [selected, setSelected] = useState(connectedType)
  const [settings, setSettings] = useState<TrainingSettings>({ mode: 'free', distance: 1000, seconds: 600, interval: INTERVAL_PRESETS[0] })
  const alive = useRef(true)
  const startedSearch = useRef(false)
  const device = selected ? devices[selected] : undefined
  const machine = MACHINES.find(item => item.type === selected)
  const workout = useMachineWorkout(machine?.type, settings)
  const hasWorkout = workout.active
  const pending = workout.busy

  function select(type: DeviceType) {
    const info = MACHINES.find(item => item.type === type)
    setSettings({ mode: 'free', distance: info?.targetDistances[0] ?? 1000, seconds: info?.targetTimes[0] ?? 600, interval: INTERVAL_PRESETS[0] })
    setSelected(type)
  }

  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])

  async function search() {
    const type = await scanAllDevices()
    if (type && alive.current) select(type)
  }

  useEffect(() => {
    if (autoSearch && !startedSearch.current) {
      startedSearch.current = true
      void search()
    }
  }, [autoSearch])

  function back() {
    if (pending || hasWorkout || allScanning) return
    workout.clearResult()
    if (selected) setSelected(undefined)
    else onClose()
  }

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      back()
      return true
    })
    return () => subscription.remove()
  })

  if (workout.result && !hasWorkout && !pending) return <MachineResult session={workout.result} onBack={back}
    onRecords={onRecords} onRestart={() => {
      workout.clearResult()
      if (device?.connected) void workout.begin(false)
    }} />

  return <ScrollView contentContainerStyle={styles.content}>
    <View style={styles.heading}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('返回')} disabled={pending || hasWorkout || allScanning}
        onPress={back} style={styles.back}><Text style={styles.backText}>‹</Text></Pressable>
      <Text accessibilityRole="header" style={styles.title}>{selected ? t(catalog.find(item => item.type === selected)?.name ?? machine?.name ?? device?.name ?? '') : t('智能器械')}</Text>
      {!selected && <Pressable accessibilityRole="button" accessibilityLabel={t('扫描 NFC')} disabled={allScanning}
        onPress={onNfc} style={styles.secondary}><Text>NFC</Text></Pressable>}
    </View>
    {!selected ? <>
      <Text style={styles.description}>{t('选一台器械，开始单机训练')}</Text>
      {allError && <Text accessibilityLiveRegion="polite" style={styles.error}>{allError}</Text>}
      <Pressable accessibilityRole="button" style={styles.primary} onPress={() => void search()} disabled={allScanning}>
        <Text style={styles.primaryText}>{t(allScanning ? '搜索中' : '搜索设备')}</Text>
      </Pressable>
      <View style={styles.card}>
        {catalog.map(machine => {
          const state = devices[machine.type]
          const connecting = state.status === 'scanning' || state.status === 'connecting'
          const sessions = overview.week.filter(item => item.app === 'cardio' && item.machine === machine.type)
          const distance = sessions.reduce((total, item) => total + item.distanceM, 0)
          return <View style={styles.row} key={machine.type}>
            <Pressable accessibilityRole="button" style={styles.machine} onPress={() => select(machine.type)}>
              <MachineListLabel machine={machine.type} name={t(machine.name)} subtitle={sessions.length
                ? t('本周 {{count}} 次 · {{distance}}', { count: sessions.length, distance: `${(distance / 1000).toFixed(2)} km` })
                : t(machine.tagline)} />
            </Pressable>
            <Pressable accessibilityRole="button" style={styles.secondary} disabled={connecting || allScanning}
              onPress={() => {
                if (state.connected) select(machine.type)
                else void connectDevice(machine.type).then(connected => { if (connected && alive.current) select(machine.type) })
              }}>
              <Text style={styles.secondaryText}>{t(state.connected ? '已连接' : connecting ? '连接中' : '连接')}</Text>
            </Pressable>
          </View>
        })}
      </View>
      <View style={[styles.card, styles.row]}>
        <View style={styles.machine}>
          <Text style={styles.name}>{t('心率带')}</Text>
          {devices.heartRate.connected && <Text style={styles.description}>{devices.heartRate.metrics.heartRate ?? '—'} bpm</Text>}
        </View>
        <Pressable accessibilityRole="button" style={styles.secondary}
          disabled={allScanning || devices.heartRate.status === 'scanning' || devices.heartRate.status === 'connecting'}
          onPress={() => devices.heartRate.connected ? disconnectDevice('heartRate') : void connectDevice('heartRate')}>
          <Text style={styles.secondaryText}>{t(devices.heartRate.connected ? '断开' : '连接')}</Text>
        </Pressable>
      </View>
    </> : device?.connected || hasWorkout ? <>
      <View style={[styles.card, styles.row]}>
        <Text style={styles.machine}>{device?.name}</Text>
        {!hasWorkout && <Pressable accessibilityRole="button" style={styles.secondary} onPress={() => disconnectDevice(selected)}>
          <Text style={styles.secondaryText}>{t('断开')}</Text>
        </Pressable>}
      </View>
      {!hasWorkout && machine && <View style={[styles.card, styles.options]}>
        <Text style={styles.name}>{t('训练模式')}</Text>
        <View style={styles.choiceRow}>
          {(Object.keys(MODE_LABELS) as TrainMode[]).map(mode => <Pressable key={mode} accessibilityRole="button"
            accessibilityState={{ selected: settings.mode === mode }} disabled={pending}
            style={[styles.choice, settings.mode === mode && styles.choiceSelected]}
            onPress={() => setSettings(previous => ({ ...previous, mode }))}>
            <Text style={settings.mode === mode ? styles.primaryText : styles.secondaryText}>{t(MODE_LABELS[mode])}</Text>
          </Pressable>)}
        </View>
        {settings.mode === 'distance' && <View style={styles.choiceRow}>{machine.targetDistances.map(distance => <Pressable key={distance}
          accessibilityRole="button" accessibilityState={{ selected: settings.distance === distance }} disabled={pending}
          style={[styles.choice, settings.distance === distance && styles.choiceSelected]}
          onPress={() => setSettings(previous => ({ ...previous, distance }))}>
          <Text style={settings.distance === distance ? styles.primaryText : styles.secondaryText}>{distance / 1000} km</Text>
        </Pressable>)}</View>}
        {settings.mode === 'time' && <View style={styles.choiceRow}>{machine.targetTimes.map(seconds => <Pressable key={seconds}
          accessibilityRole="button" accessibilityState={{ selected: settings.seconds === seconds }} disabled={pending}
          style={[styles.choice, settings.seconds === seconds && styles.choiceSelected]}
          onPress={() => setSettings(previous => ({ ...previous, seconds }))}>
          <Text style={settings.seconds === seconds ? styles.primaryText : styles.secondaryText}>{seconds / 60} {t('分钟')}</Text>
        </Pressable>)}</View>}
        {settings.mode === 'interval' && <View style={styles.choiceRow}>{INTERVAL_PRESETS.map(interval => <Pressable key={interval.work}
          accessibilityRole="button" accessibilityState={{ selected: settings.interval === interval }} disabled={pending}
          style={[styles.choice, settings.interval === interval && styles.choiceSelected]}
          onPress={() => setSettings(previous => ({ ...previous, interval }))}>
          <Text style={settings.interval === interval ? styles.primaryText : styles.secondaryText}>{interval.work}s / {interval.rest}s · {interval.rounds}</Text>
        </Pressable>)}</View>}
      </View>}
      {workout.countdown > 0 && <Text style={styles.countdown} accessibilityLiveRegion="polite">{workout.countdown}</Text>}
      {workout.preparing && <Text style={styles.description} accessibilityLiveRegion="polite">{t('设备准备中')}</Text>}
      {hasWorkout && settings.mode !== 'free' && <Text style={styles.description}>
        {settings.mode === 'interval' ? `${workout.interval.round} / ${settings.interval.rounds} · ${workout.interval.remain}s` : `${Math.floor(workout.goal.progress)}%`}
      </Text>}
      <View style={styles.card}>
        {([
          ['已用时', workout.elapsed, 's'],
          ['速度', workout.metrics.speed, 'km/h'],
          ['距离', workout.metrics.distance === undefined ? undefined : (workout.metrics.distance / 1000).toFixed(2), 'km'],
          ['功率', workout.metrics.power, 'W'],
          ['消耗', workout.metrics.calories, 'kcal'],
          ['心率', devices.heartRate.metrics.heartRate ?? workout.metrics.heartRate, 'bpm'],
        ] as const).map(([label, amount, unit]) => <View key={label} style={styles.row}>
          <Text style={styles.description}>{t(label)}</Text>
          <Text style={styles.value}>{amount === undefined ? '—' : `${amount} ${unit}`}</Text>
        </View>)}
      </View>
      {machine && device?.connected && workout.state === 'running' && <EquipmentControls machine={machine.type} disabled={pending} />}
      {!!workout.error && <Text accessibilityLiveRegion="polite" style={styles.error}>{t(workout.error)}</Text>}
      <Pressable accessibilityRole="button" style={styles.primary} disabled={pending || !device?.connected || !machine}
        onPress={() => void (workout.state === 'running' ? workout.pause() : workout.begin(workout.state === 'paused'))}>
        <Text style={styles.primaryText}>{t(workout.state === 'running' ? '暂停' : workout.state === 'paused' ? '恢复训练' : '开始训练')}</Text>
      </Pressable>
      {hasWorkout && <Pressable accessibilityRole="button" style={styles.secondary} disabled={pending}
        onPress={() => Alert.alert(t('结束本次训练？'), undefined, [
          { text: t('取消'), style: 'cancel' },
          { text: t('结束训练'), style: 'destructive', onPress: () => void workout.finish(workout.goal.reached) },
        ])}><Text style={styles.error}>{t('结束训练')}</Text></Pressable>}
    </> : <>
      <Text style={styles.description}>{t(device?.status === 'failed' ? '连接失败，请重试' : '未连接')}</Text>
      <Pressable accessibilityRole="button" style={styles.primary}
        disabled={device?.status === 'connecting' || device?.status === 'scanning'}
        onPress={() => void connectDevice(selected)}><Text style={styles.primaryText}>{t('连接')}</Text></Pressable>
    </>}
  </ScrollView>
}

const styles = StyleSheet.create({
  content: { padding: 20, gap: 12, paddingBottom: 32 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  back: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: '#eef0f3' },
  backText: { fontSize: 29, color: '#6b7280' },
  title: { fontSize: 24, fontWeight: '700', color: '#0e0f11', flexShrink: 1 },
  description: { color: '#6b7280', fontSize: 14 },
  card: { backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: '#e1e4e9', overflow: 'hidden' },
  row: { minHeight: 58, padding: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#e1e4e9', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  machine: { flex: 1, gap: 4 },
  name: { fontSize: 17, fontWeight: '600', color: '#0e0f11' },
  value: { fontSize: 18, fontWeight: '700', color: '#0e0f11' },
  primary: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: '#0e0f11' },
  primaryText: { fontSize: 16, color: '#fff', fontWeight: '700' },
  secondary: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', alignItems: 'center', borderRadius: 10, borderWidth: 1, borderColor: '#e1e4e9', backgroundColor: '#fff' },
  secondaryText: { color: '#0e0f11', fontWeight: '600' },
  error: { color: '#b42318' },
  options: { padding: 12, gap: 10 },
  choiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  choice: { backgroundColor: '#eef0f3', minHeight: 40, paddingHorizontal: 10, justifyContent: 'center', borderRadius: 8 },
  choiceSelected: { backgroundColor: '#0e0f11' },
  countdown: { fontSize: 64, fontWeight: '700', textAlign: 'center' },
})
