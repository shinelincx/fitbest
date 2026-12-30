import { distanceLabel, metresPerMile, kilometresPerMile } from './measurement'
import { readImperial } from './workoutPreferences'
import { type ReactNode, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useDevices, type DeviceType } from '../src/context/DeviceContext'
import { MACHINES, MODE_LABELS } from '../src/mock/data'
import type { MachineInfo, MachineSession, MachineType, TrainMode } from '../src/types'
import Bluetooth from 'lucide-react-native/icons/bluetooth'
import { SafeAreaView } from 'react-native-safe-area-context'
import HeartPulse from 'lucide-react-native/icons/heart-pulse'
import Nfc from 'lucide-react-native/icons/nfc'
import { BottomSheet } from './BottomSheet'
import Play from 'lucide-react-native/icons/play'
import Target from 'lucide-react-native/icons/target'
import { DetailHeader, detailStyles as ui } from './DetailUI'
import { MachineIcon } from './SportIcons'
import { INTERVAL_PRESETS } from '../src/utils/trainingGoals'
import { useSportMachines } from './useSportMachines'
import { currentUserId, isCloudAccount, isCloudAuthed } from '../src/utils/auth'
import { useTrainingOverview } from '../src/hooks/useTrainingOverview'
import { useMachineWorkout, type TrainingSettings } from './useMachineWorkout'
import { useWorkoutOrientation } from './useWorkoutOrientation'
import { showWorkoutConsole } from './workoutOrientation'
import WorkoutConsole from './WorkoutConsole'
import { movementCount } from './workoutTrack'
import { useWorkoutVoice } from './useWorkoutVoice'
import { useTrainingFeedback } from './useTrainingFeedback'
import { formatTime } from '../src/utils/format'
import { cadenceDisplay } from '../src/utils/cadence'

type Props = {
  sessionExpired?: boolean
  onClose: () => void
  onFinished?: (result?: MachineSession) => void
  connectedType?: DeviceType
} & (
  | { quickStart: true; preset: { machine: MachineType; settings?: TrainingSettings }; autoSearch?: never; onNfc?: never }
  | { quickStart?: false; preset?: { machine: MachineType; settings?: TrainingSettings }; autoSearch: boolean; onNfc: () => void }
)

function defaults(type?: DeviceType): TrainingSettings {
  const info = MACHINES.find(item => item.type === type)
  return { mode: 'free', distance: info?.targetDistances[0] ?? 1000, seconds: info?.targetTimes[0] ?? 600, interval: INTERVAL_PRESETS[0] }
}

function MainAction({ label, onPress, disabled, icon }: {
  label: string; onPress: () => void; disabled?: boolean; icon?: ReactNode
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled}
    style={({ pressed }) => [ui.primary, styles.main, disabled && styles.disabled, pressed && styles.pressed]} onPress={onPress}>
    {icon}
    <Text style={[ui.primaryText, styles.shrink]}>{label}</Text>
  </Pressable>
}

function Metric({ label, amount, unit }: { label: string; amount?: string | number; unit: string }) {
  return <View style={styles.metric}>
    <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit>
      {amount ?? '—'}{!!unit && <Text style={styles.unit}> {unit}</Text>}
    </Text>
    <Text style={ui.muted}>{label}</Text>
  </View>
}

function TrainingModes({ machine, settings, change, pending }: {
  machine: MachineInfo; settings: TrainingSettings; change: (patch: Partial<TrainingSettings>) => void; pending: boolean
}) {
  const { t } = useTranslation()
  function option(label: string, selected: boolean, patch: Partial<TrainingSettings>) {
    return <Pressable key={label} accessibilityRole="button" accessibilityState={{ selected }} disabled={pending}
      style={[styles.choice, selected && styles.choiceSelected]} onPress={() => change(patch)}>
      <Text style={[styles.choiceText, selected && styles.activeText]}>{label}</Text>
    </Pressable>
  }
  return <View style={ui.card}>
    <Text style={ui.section}>{t('训练模式')}</Text>
    <View style={styles.choiceRow}>
      {(Object.keys(MODE_LABELS) as TrainMode[]).map(mode => option(t(MODE_LABELS[mode]), settings.mode === mode, { mode }))}
    </View>
    {settings.mode !== 'free' && <View style={styles.presets}>
      {settings.mode === 'distance' && machine.targetDistances.map(distance =>
        option(distanceLabel(distance, readImperial()), settings.distance === distance, { distance }))}
      {settings.mode === 'time' && machine.targetTimes.map(seconds =>
        option(seconds / 60 + ' ' + t('分钟'), settings.seconds === seconds, { seconds }))}
      {settings.mode === 'interval' && INTERVAL_PRESETS.map(interval =>
        option(interval.work + 's / ' + interval.rest + 's × ' + interval.rounds, settings.interval === interval, { interval }))}
    </View>}
  </View>
}

export default function Equipment({ autoSearch, quickStart, onClose, onFinished, onNfc, connectedType, preset, sessionExpired = false }: Props) {
  const { t, i18n } = useTranslation()
  const { devices, connectDevice, connectForQuickStart, disconnectDevice, scanAllDevices, allError, allScanning } = useDevices()
  const catalog = useSportMachines()
  const overview = useTrainingOverview(quickStart ? null : currentUserId(),
    !quickStart && isCloudAccount() && !isCloudAuthed(), !quickStart && !sessionExpired)
  const [selected, setSelected] = useState(connectedType ?? preset?.machine)
  const [settings, setSettings] = useState(() => preset?.settings ?? defaults(selected))
  const alive = useRef(true)
  const startedSearch = useRef(false)
  const device = selected ? devices[selected] : undefined
  const [picking, setPicking] = useState(!!quickStart && !device?.connected)
  const [connectionError, setConnectionError] = useState('')
  const machine = MACHINES.find(item => item.type === selected)
  const workout = useMachineWorkout(machine?.type, settings, sessionExpired)
  const hasWorkout = workout.active
  const showConsole = !!machine && showWorkoutConsole(workout, sessionExpired)
  const returningToPortrait = useWorkoutOrientation(showConsole)
  useWorkoutVoice(workout.voiceState, i18n?.language ?? 'zh')
  useTrainingFeedback(sessionExpired ? undefined : workout.result && workout.voiceState === 'end' ? 'complete'
    : settings.mode === 'interval' && workout.state === 'running' && !workout.preparing && !workout.goal.reached
      ? workout.interval.phase : undefined)
  const pending = workout.busy
  const cadence = machine && cadenceDisplay(machine.type)
  const counter = machine && movementCount(machine.type, workout.metrics)
  const imperial = readImperial()
  const target = settings.calories ? settings.calories + ' ' + t('千卡')
    : settings.mode === 'time' ? formatTime(settings.seconds)
    : settings.mode === 'distance' ? distanceLabel(settings.distance, imperial)
    : settings.mode === 'interval' ? settings.interval.work + 's / ' + settings.interval.rest + 's × ' + settings.interval.rounds
    : t('自由训练')

  function select(type: DeviceType) {
    setSettings(defaults(type))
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

  async function pickForQuickStart() {
    if (!selected) return
    setConnectionError('')
    setPicking(true)
    const result = await connectForQuickStart(selected)
    if (!alive.current) return
    if (result === 'cancelled') onClose()
    else {
      if (typeof result === 'object') setConnectionError(result.error)
      setPicking(false)
    }
  }

  const startSearch = useEffectEvent(() => {
    if (quickStart) {
      if (picking) void pickForQuickStart()
    } else void search()
  })
  useEffect(() => {
    if (!sessionExpired && (quickStart || autoSearch) && !startedSearch.current) {
      startedSearch.current = true
      startSearch()
    }
  }, [autoSearch, quickStart, sessionExpired])

  function back() {
    if (workout.countdown) { workout.cancelStart(); return }
    if (pending || hasWorkout || allScanning || workout.ending) return
    workout.clearResult()
    if (selected && !preset) setSelected(undefined)
    else onClose()
  }

  useEffect(() => {
    if (showConsole) return
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!sessionExpired) back()
      return true
    })
    return () => subscription.remove()
  })

  // Keep the original workout mounted until STOP and the owner-scoped local write have completed.
  const leaveWorkout = useEffectEvent(() => {
    if (sessionExpired && workout.error) Alert.alert(t(workout.error))
    if (!sessionExpired && onFinished) onFinished(workout.result)
    else onClose()
  })
  const ended = workout.ending === 'done' && !hasWorkout && !pending
  useLayoutEffect(() => {
    if (sessionExpired ? !hasWorkout && !pending : ended && !returningToPortrait) leaveWorkout()
  }, [sessionExpired, hasWorkout, pending, ended, returningToPortrait])

  if (sessionExpired) return <SafeAreaView style={ui.screen} accessibilityViewIsModal>
    {hasWorkout && <ScrollView contentContainerStyle={styles.expired}>
      <Text accessibilityRole="header" style={ui.section}>{t('登录已过期')}</Text>
      <Text style={ui.muted}>{t(workout.ending === 'short'
        ? '未达到最低记录条件，本次训练未保存' : '登录已过期，重新登录后继续同步训练记录')}</Text>
      {!!workout.error && <Text accessibilityLiveRegion="polite" style={ui.error}>{t(workout.error)}</Text>}
      {workout.confirmPanelPause && <Pressable accessibilityRole="button" style={styles.connect} onPress={workout.confirmPanelPause}>
        <Text style={styles.link}>{t('已在器械面板暂停')}</Text>
      </Pressable>}
      <View style={ui.row}>
        {workout.ending === 'short'
          ? <MainAction disabled={pending} label={t('好的')} onPress={workout.acknowledgeShort}/>
          : workout.state === 'running'
          ? <MainAction disabled={pending} label={t('暂停')} onPress={() => void workout.pause()} />
          : <MainAction disabled={pending} label={t(workout.retrySave ? '重新保存本次训练' : '结束训练')}
            onPress={() => void workout.finish(false)} />}
      </View>
      {pending && <ActivityIndicator color="#fb2637"/>}
    </ScrollView>}
  </SafeAreaView>

  if (ended || (returningToPortrait && !hasWorkout && !pending)) return <View style={styles.returning} />

  const title = selected === 'heartRate' ? t('心率带')
    : selected ? t(catalog.find(item => item.type === selected)?.name ?? machine?.name ?? device?.name ?? '智能器械') : t('智能器械')
  const heart = devices.heartRate
  const heartBusy = heart.status === 'scanning' || heart.status === 'connecting'
  const connecting = device?.status === 'scanning' || device?.status === 'connecting'
  const connected = !!device?.connected
  const countdown = workout.countdown > 0 || workout.waitingForStart
  const heartCard = <View style={[ui.card, ui.row]}>
    <View style={styles.symbol}><HeartPulse size={22} color="#fb2637" /></View>
    <View style={styles.grow}>
      <Text style={styles.name}>{t('心率带')}</Text>
      <Text style={ui.muted}>{heart.connected ? (heart.metrics.heartRate ?? '—') + ' bpm'
        : t(heartBusy ? '连接中…' : heart.status === 'failed' ? '连接失败，请重试' : '未连接')}</Text>
    </View>
    <Pressable accessibilityRole="button" style={styles.connect}
      disabled={allScanning || heartBusy || pending || connecting}
      onPress={() => heart.connected ? disconnectDevice('heartRate') : void connectDevice('heartRate')}>
      <Text style={styles.link}>{t(heart.connected ? '断开' : heartBusy ? '连接中…' : '连接')}</Text>
    </Pressable>
  </View>

  if (!selected) return <View style={ui.screen}>
    <DetailHeader title={title} onBack={back} disabled={pending || hasWorkout || allScanning}
      right={<Pressable accessibilityRole="button" accessibilityLabel={t('扫描 NFC')} disabled={allScanning} onPress={onNfc} style={styles.nfc}>
        <Nfc size={19} color="#161819" /><Text style={styles.caption}>NFC</Text>
      </Pressable>} />
    <ScrollView contentContainerStyle={ui.content}>
      <Text style={ui.muted}>{t('选一台器械，开始单机训练')}</Text>
      {!!allError && <Text accessibilityLiveRegion="polite" style={ui.error}>{allError}</Text>}
      {!!catalog.length && <View style={styles.catalog}>
        {catalog.map((item, index) => {
          const state = devices[item.type]
          const busy = state.status === 'scanning' || state.status === 'connecting'
          const sessions = overview.week.filter(session => session.app === 'cardio' && session.machine === item.type)
          const distance = sessions.reduce((total, session) => total + session.distanceM, 0)
          return <View style={[styles.row, index > 0 && styles.divider]} key={item.type}>
            <Pressable accessibilityRole="button" style={styles.machine} onPress={() => select(item.type)}>
              <View style={[styles.symbol, state.connected && styles.connected]}>
                <MachineIcon machine={item.type} color={state.connected ? '#00b5aa' : '#fb2637'} />
              </View>
              <View style={styles.grow}>
                <Text style={styles.name}>{t(item.name)}</Text>
                <Text style={ui.muted} numberOfLines={1}>{sessions.length
                  ? t('本周 {{count}} 次 · {{distance}}', { count: sessions.length, distance: (distance / (imperial ? metresPerMile : 1000)).toFixed(2) + (imperial ? ' mi' : ' km') })
                  : t(item.tagline)}</Text>
              </View>
            </Pressable>
            <Pressable accessibilityRole="button" style={styles.connect} disabled={busy || allScanning}
              onPress={() => {
                if (state.connected) select(item.type)
                else void connectDevice(item.type).then(ok => { if (ok && alive.current) select(item.type) })
              }}>
              <Text style={[styles.link, state.connected && styles.teal, (busy || allScanning) && styles.dim]}>
                {t(state.connected ? '已连接' : busy ? '连接中…' : '连接')}
              </Text>
            </Pressable>
          </View>
        })}
      </View>}
      {heartCard}
    </ScrollView>
    <View style={styles.footer}>
      <MainAction label={t(allScanning ? '搜索中' : '搜索设备')} icon={<Bluetooth size={21} color="#fff" />}
        onPress={() => void search()} disabled={allScanning} />
    </View>
  </View>

  const stateText = connected ? t('已连接') : t(connecting ? '连接中…' : device?.status === 'failed' ? '连接失败，请重试' : '未连接')
  const modeLabel = settings.course ? settings.course.title : settings.scenicUrl ? t('风景视频') : settings.powerWatts ? t('功率训练') + ' · ' + settings.powerWatts + ' W' : settings.program?.name
    ?? t(settings.calories ? '热量' : settings.mode === 'free' ? '快速开始' : MODE_LABELS[settings.mode])
  const canDisconnect = connected && !hasWorkout && !pending && !allScanning
  const showGoal = settings.mode !== 'free' || !!settings.calories
  if (machine && showConsole) {
    const originalDevice = connected && (!hasWorkout || device?.deviceId === workout.deviceId)
    return <WorkoutConsole machine={machine.type} name={device?.name || title} settings={settings}
      workout={workout} connected={originalDevice} connecting={connecting} target={showGoal ? target : undefined}
      reconnect={() => void connectDevice(selected, workout.deviceId).then(ok => {
        if (!ok && alive.current) Alert.alert(t('未重新连接，请选择本次训练的原器械。'))
      })}/>
  }
  if (quickStart) {
    // The search dialog owns the screen until the user selects a device.
    if (picking && !connecting) return null
    const locked = pending || picking || connecting || allScanning
    return <BottomSheet onClose={back} disabled={locked}>
      {close => <ScrollView contentContainerStyle={styles.quickSheet}>
        <View style={styles.handle}/>
        <View style={ui.row}>
          <View style={[styles.symbol, connected && styles.connected]}>
            {connecting ? <ActivityIndicator color="#fb2637"/> : machine
              ? <MachineIcon machine={machine.type} color={connected ? '#00b8ad' : '#fb2637'}/>
              : <Bluetooth size={24} color="#fb2637"/>}
          </View>
          <View style={styles.grow}>
            <Text numberOfLines={1} style={styles.name}>{connected && device?.name || title}</Text>
            <Text style={connected ? styles.teal : ui.muted} accessibilityLiveRegion="polite">{connectionError || stateText}</Text>
          </View>
          {canDisconnect && <Pressable accessibilityRole="button" style={styles.connect} disabled={locked}
            onPress={() => close(() => disconnectDevice(selected))}>
            <Text style={styles.link}>{t('断开')}</Text>
          </Pressable>}
        </View>
        {showGoal && <View style={styles.goal}>
          <Text style={[ui.muted, styles.grow]} numberOfLines={2}>{modeLabel}</Text>
          <Text style={styles.targetValue}>{target}</Text>
        </View>}
        {settings.program && <Text style={ui.muted}>{t('分段目标需手动调节。')}</Text>}
        {!!settings.calories && <Text style={ui.muted}>{t('热量以器械上报为准')}</Text>}
        {!!workout.error && <Text accessibilityLiveRegion="polite" style={styles.link}>{t(workout.error)}</Text>}
        <Pressable disabled={locked || !machine} accessibilityRole="button" accessibilityState={{ disabled: locked || !machine }}
          style={({ pressed }) => [ui.primary, styles.start, (locked || !machine) && styles.disabled, pressed && styles.pressed]}
          onPress={() => void (connected ? workout.begin(false) : pickForQuickStart())}>
          <Text style={ui.primaryText}>{t(connected ? '开始训练' : connecting ? '连接中…' : '重新搜索')}</Text>
        </Pressable>
      </ScrollView>}
    </BottomSheet>
  }
  return <View style={ui.screen}>
    <DetailHeader title={title} onBack={back} disabled={pending || hasWorkout || allScanning} />
    <ScrollView key={hasWorkout ? 'active' : selected} contentContainerStyle={ui.content}>
      {!hasWorkout && !countdown && <View style={styles.preview}>
        <View style={[styles.glyph, connected && styles.connected]}>
          {connecting ? <ActivityIndicator color="#fb2637" size="large" /> : machine
            ? <View style={styles.largeIcon}><MachineIcon machine={machine.type} color={connected ? '#00b8ad' : '#fb2637'} /></View>
            : selected === 'heartRate' ? <HeartPulse color="#fb2637" size={38} /> : <Bluetooth color="#fb2637" size={38} />}
        </View>
        <View style={styles.state} accessibilityLiveRegion="polite">
          <View style={[styles.dot, connected && styles.online]} />
          <Text style={[styles.stateText, connected && styles.teal]}>{stateText}</Text>
        </View>
        {connected && !!device?.name && <Text style={styles.name}>{device.name}</Text>}
        {connected && <Pressable accessibilityRole="button" disabled={!canDisconnect} style={styles.disconnect} onPress={() => disconnectDevice(selected)}>
          <Text style={styles.link}>{t('断开')}</Text>
        </Pressable>}
      </View>}
      {preset && !hasWorkout && machine && <View style={ui.card}>
        <View style={ui.row}>
          <View style={styles.target}><Target color="#00b5ae" size={23} /></View>
          <View style={styles.grow}>
            <Text style={ui.muted}>{modeLabel}</Text>
            <Text style={styles.targetValue}>{target}</Text>
          </View>
        </View>
        {!!settings.calories && <Text style={ui.muted}>{t('热量以器械上报为准')}</Text>}
      </View>}
      {connected && !hasWorkout && machine && !preset && !countdown && <TrainingModes machine={machine} settings={settings}
        pending={pending} change={patch => setSettings(previous => ({ ...previous, ...patch }))} />}
      {!hasWorkout && !countdown && machine && heartCard}
      {(connected || hasWorkout) && !countdown && <View style={styles.metrics}>
        {([
          ['已用时', formatTime(workout.elapsed), ''],
          ['速度', imperial && workout.metrics.speed != null ? (workout.metrics.speed / kilometresPerMile).toFixed(2) : workout.metrics.speed, imperial ? 'mph' : 'km/h'],
          ['距离', workout.metrics.distance === undefined ? undefined : (workout.metrics.distance / (imperial ? metresPerMile : 1000)).toFixed(2), imperial ? 'mi' : 'km'],
          ['功率', workout.metrics.power, 'W'],
          ['消耗', workout.metrics.calories, 'kcal'],
          ['心率', workout.liveHeartRate, 'bpm'],
          ...(cadence ? [[cadence.label, workout.metrics.cadence, cadence.unit] as const] : []),
          ...(counter ? [[counter.label, counter.value, ''] as const] : []),
          ['楼层', workout.metrics.floors, ''],
          ['爬升', workout.metrics.elevationGain, 'm'],
        ] as const).map(([label, amount, unit], index) => index >= 6 && amount === undefined ? null :
          <Metric key={label} label={t(label)} amount={amount} unit={unit} />)}
      </View>}
    </ScrollView>
    {!!workout.error && <Text accessibilityLiveRegion="polite" style={styles.error}>{t(workout.error)}</Text>}
    <View style={styles.footer}>
      {!connected ? <MainAction disabled={connecting || allScanning || pending} onPress={() => void connectDevice(selected)}
        label={t(connecting ? '连接中…' : '连接')} icon={<Bluetooth size={20} color="#fff" />} />
        : <MainAction label={t('开始训练')} disabled={pending || !machine} icon={<Play size={18} color="white" fill="white" />}
          onPress={() => void workout.begin(false)} />}
    </View>
  </View>
}

const styles = StyleSheet.create({
  returning: { flex: 1, backgroundColor: '#1a1a1a' },
  expired: { flexGrow: 1, justifyContent: 'center', padding: 24, gap: 16 },
  quickSheet: { paddingTop: 10, paddingHorizontal: 20, paddingBottom: 20, gap: 20 },
  handle: { width: 42, height: 4, borderRadius: 2, alignSelf: 'center', backgroundColor: '#dfdfdf' },
  goal: { ...ui.row, justifyContent: 'space-between', paddingTop: 16, borderTopColor: '#eee', borderTopWidth: StyleSheet.hairlineWidth },
  start: { minHeight: 56, borderRadius: 10 },
  nfc: { ...ui.row, gap: 4, minHeight: 44, paddingHorizontal: 5 },
  caption: { fontSize: 13, fontWeight: '600', color: '#151819' },
  catalog: { backgroundColor: '#fff', borderRadius: 14, paddingHorizontal: 16 },
  row: { ...ui.row, minHeight: 78 },
  divider: { borderTopColor: '#eee', borderTopWidth: StyleSheet.hairlineWidth },
  machine: { ...ui.row, flex: 1, paddingVertical: 14 },
  grow: { flex: 1, gap: 3 },
  shrink: { flexShrink: 1 },
  symbol: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#fff0f2', alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 16, fontWeight: '600', color: '#141719' },
  connect: { minWidth: 50, minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  link: { color: '#fb2637', fontSize: 15, fontWeight: '600', textAlign: 'center' },
  preview: { ...ui.card, alignItems: 'center', paddingVertical: 26, gap: 10 },
  glyph: { width: 90, height: 90, borderRadius: 45, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff0f2' },
  largeIcon: { transform: [{ scale: 1.6 }] },
  connected: { backgroundColor: '#e8f9f6' },
  state: { ...ui.row, gap: 7 },
  dot: { height: 7, width: 7, borderRadius: 4, backgroundColor: '#b1b3b8' },
  online: { backgroundColor: '#00b5aa' },
  stateText: { fontSize: 18, fontWeight: '700', color: '#151819' },
  teal: { color: '#009b92', fontWeight: '600' },
  disconnect: { minHeight: 44, paddingHorizontal: 14, justifyContent: 'center', marginBottom: -14 },
  target: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#e8f9f6', alignItems: 'center', justifyContent: 'center' },
  targetValue: { fontSize: 19, color: '#111', fontWeight: '700' },
  choiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  presets: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#eee' },
  choice: { minHeight: 44, flexGrow: 1, paddingHorizontal: 11, paddingVertical: 10, borderRadius: 10, backgroundColor: '#f6f6f7', alignItems: 'center', justifyContent: 'center' },
  choiceSelected: { backgroundColor: '#fff0f1' },
  choiceText: { fontSize: 14, color: '#47484b', fontWeight: '500' },
  activeText: { color: '#fb2637', fontWeight: '700' },
  metrics: { ...ui.card, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 0, rowGap: 22, paddingVertical: 22 },
  metric: { width: '32%', gap: 4, alignItems: 'center' },
  value: { fontSize: 22, color: '#111', fontWeight: '700', fontVariant: ['tabular-nums'] },
  unit: { fontSize: 11, color: '#737579', fontWeight: '400' },
  error: { ...ui.error, paddingHorizontal: 15, paddingVertical: 8 },
  footer: { flexDirection: 'row', gap: 12, paddingHorizontal: 15, paddingTop: 12, paddingBottom: 17, backgroundColor: '#fff' },
  main: { flex: 1, flexDirection: 'row', gap: 7 },
  pressed: { opacity: .8 },
  dim: { opacity: .45 },
  disabled: { backgroundColor: '#ff9aa3' },
})
