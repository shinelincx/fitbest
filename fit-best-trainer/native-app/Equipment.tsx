import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from 'react'
import { ActivityIndicator, Alert, BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useDevices, type DeviceType } from '../src/context/DeviceContext'
import { MACHINES, MODE_LABELS } from '../src/mock/data'
import type { MachineInfo, MachineType, TrainMode } from '../src/types'
import Bluetooth from 'lucide-react-native/icons/bluetooth'
import BluetoothConnected from 'lucide-react-native/icons/bluetooth-connected'
import HeartPulse from 'lucide-react-native/icons/heart-pulse'
import Nfc from 'lucide-react-native/icons/nfc'
import Pause from 'lucide-react-native/icons/pause'
import Play from 'lucide-react-native/icons/play'
import Target from 'lucide-react-native/icons/target'
import { DetailHeader, detailStyles as ui } from './DetailUI'
import { MachineIcon } from './SportIcons'
import { INTERVAL_PRESETS } from '../src/utils/trainingGoals'
import { useSportMachines } from './useSportMachines'
import { currentUserId, isCloudAccount, isCloudAuthed } from '../src/utils/auth'
import { useTrainingOverview } from '../src/hooks/useTrainingOverview'
import { useMachineWorkout, type TrainingSettings } from './useMachineWorkout'
import EquipmentControls from './EquipmentControls'
import { useTrainingAwake } from './useTrainingAwake'
import { useTrainingFeedback } from './useTrainingFeedback'
import { formatTime } from '../src/utils/format'
import { cadenceDisplay } from '../src/utils/cadence'
import MachineResult from './MachineResult'

type Props = {
  onClose: () => void
  onRecords: (id: string) => void
  connectedType?: DeviceType
} & (
  | { quickStart: true; preset: { machine: MachineType; settings?: never }; autoSearch?: never; onNfc?: never }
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
        option(distance / 1000 + ' km', settings.distance === distance, { distance }))}
      {settings.mode === 'time' && machine.targetTimes.map(seconds =>
        option(seconds / 60 + ' ' + t('分钟'), settings.seconds === seconds, { seconds }))}
      {settings.mode === 'interval' && INTERVAL_PRESETS.map(interval =>
        option(interval.work + 's / ' + interval.rest + 's × ' + interval.rounds, settings.interval === interval, { interval }))}
    </View>}
  </View>
}

export default function Equipment({ autoSearch, quickStart, onClose, onNfc, onRecords, connectedType, preset }: Props) {
  const { t } = useTranslation()
  const { devices, connectDevice, connectForQuickStart, disconnectDevice, scanAllDevices, allError, allScanning } = useDevices()
  const catalog = useSportMachines()
  const overview = useTrainingOverview(currentUserId(), isCloudAccount() && !isCloudAuthed(), !quickStart)
  const [selected, setSelected] = useState(connectedType ?? preset?.machine)
  const [settings, setSettings] = useState(() => preset?.settings ?? defaults(selected))
  const alive = useRef(true)
  const startedSearch = useRef(false)
  const device = selected ? devices[selected] : undefined
  const [picking, setPicking] = useState(!!quickStart && !device?.connected)
  const machine = MACHINES.find(item => item.type === selected)
  const workout = useMachineWorkout(machine?.type, settings)
  const hasWorkout = workout.active
  useTrainingAwake(hasWorkout)
  useTrainingFeedback(workout.result ? 'complete'
    : settings.mode === 'interval' && workout.state === 'running' && !workout.preparing && !workout.goal.reached
      ? workout.interval.phase : undefined)
  const pending = workout.busy
  const cadence = machine && cadenceDisplay(machine.type)
  const target = settings.calories ? settings.calories + ' ' + t('千卡')
    : settings.mode === 'time' ? formatTime(settings.seconds)
    : settings.mode === 'distance' ? (settings.distance / 1000) + ' km'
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
    setPicking(true)
    const result = await connectForQuickStart(selected)
    if (!alive.current) return
    if (result === 'cancelled') onClose()
    else setPicking(false)
  }

  const startSearch = useEffectEvent(() => {
    if (quickStart) {
      if (picking) void pickForQuickStart()
    } else void search()
  })
  useEffect(() => {
    if ((quickStart || autoSearch) && !startedSearch.current) {
      startedSearch.current = true
      startSearch()
    }
  }, [autoSearch, quickStart])

  function back() {
    if (workout.countdown) { workout.cancelStart(); return }
    if (pending || hasWorkout || allScanning) return
    workout.clearResult()
    if (selected && !preset) setSelected(undefined)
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

  const title = selected === 'heartRate' ? t('心率带')
    : selected ? t(catalog.find(item => item.type === selected)?.name ?? machine?.name ?? device?.name ?? '智能器械') : t('智能器械')
  const heart = devices.heartRate
  const heartBusy = heart.status === 'scanning' || heart.status === 'connecting'
  const connecting = device?.status === 'scanning' || device?.status === 'connecting'
  const connected = !!device?.connected
  const countdown = workout.countdown > 0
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
                  ? t('本周 {{count}} 次 · {{distance}}', { count: sessions.length, distance: (distance / 1000).toFixed(2) + ' km' })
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
  const status = workout.state === 'paused' ? t('已暂停') : workout.preparing ? t('设备准备中')
    : workout.state === 'running' ? t('训练中') : stateText
  const modeLabel = t(settings.calories ? '热量' : settings.mode === 'free' ? '快速开始' : MODE_LABELS[settings.mode])
  const canDisconnect = connected && !hasWorkout && !pending && !allScanning
  const showGoal = settings.mode !== 'free' || !!settings.calories
  if (quickStart && !hasWorkout) {
    // Keep the home screen visible underneath the native device picker.
    if (picking && !connecting) return null
    return <View style={styles.quickOverlay}>
      <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel={t('取消')} onPress={back}/>
      <View style={styles.quickSheet}>
        {countdown ? <Text style={styles.countdown} accessibilityLiveRegion="polite">{workout.countdown}</Text> : <>
          <View style={ui.row}>
            {connecting ? <ActivityIndicator color="#fb2637"/> : <Bluetooth size={24} color={connected ? '#00b8ad' : '#fb2637'}/>}
            <View style={styles.grow}>
              <Text style={styles.name}>{connected && device?.name || title}</Text>
              <Text style={ui.muted} accessibilityLiveRegion="polite">{stateText}</Text>
            </View>
            {canDisconnect && <Pressable accessibilityRole="button" style={styles.connect} onPress={() => { disconnectDevice(selected); onClose() }}>
              <Text style={styles.link}>{t('断开')}</Text>
            </Pressable>}
          </View>
          {!!workout.error && <Text accessibilityLiveRegion="polite" style={styles.link}>{t(workout.error)}</Text>}
        </>}
        {countdown ? <MainAction label={t('取消开始')} onPress={workout.cancelStart} />
          : <MainAction disabled={pending || connecting || picking || !machine || allScanning}
            label={t(connected ? '开始训练' : connecting ? '连接中…' : '重新搜索')}
            onPress={() => void (connected ? workout.begin(false) : pickForQuickStart())} />}
      </View>
    </View>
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
      {countdown && <View style={styles.preview}>
        <Text style={styles.countdown} accessibilityLiveRegion="polite">{workout.countdown}</Text>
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
      {hasWorkout && <View style={[ui.card, ui.row]}>
        {connected ? <BluetoothConnected size={20} color="#00b8ad" /> : <Bluetooth size={20} color="#fb2637" />}
        <Text style={[styles.name, styles.grow]} numberOfLines={1}>{device?.name || title}</Text>
        <Text style={connected && workout.state !== 'paused' ? styles.teal : styles.link}
          accessibilityLiveRegion="polite">{connected ? status : stateText}</Text>
      </View>}
      {hasWorkout && showGoal && <View style={ui.card}>
        <Text style={styles.name}>{settings.mode === 'interval'
          ? `${t(workout.interval.phase === 'work' ? '运动' : '休息')} · ${workout.interval.round} / ${settings.interval.rounds} · ${formatTime(workout.interval.remain)}`
          : `${t('目标')} ${target} · ${Math.floor(workout.goal.progress)}%`}</Text>
        <View style={styles.track} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(workout.goal.progress) }}>
          <View style={[styles.progress, { width: `${workout.goal.progress}%` }]} />
        </View>
      </View>}
      {(connected || hasWorkout) && !countdown && <View style={styles.metrics}>
        {([
          ['已用时', formatTime(workout.elapsed), ''],
          ['速度', workout.metrics.speed, 'km/h'],
          ['距离', workout.metrics.distance === undefined ? undefined : (workout.metrics.distance / 1000).toFixed(2), 'km'],
          ['功率', workout.metrics.power, 'W'],
          ['消耗', workout.metrics.calories, 'kcal'],
          ['心率', devices.heartRate.metrics.heartRate ?? workout.metrics.heartRate, 'bpm'],
          ...(cadence ? [[cadence.label, workout.metrics.cadence, cadence.unit] as const] : []),
          ['划次', workout.metrics.strokeCount, ''],
          ['步数', workout.metrics.strideCount, ''],
          ['楼层', workout.metrics.floors, ''],
          ['爬升', workout.metrics.elevationGain, 'm'],
        ] as const).map(([label, amount, unit], index) => index >= 6 && amount === undefined ? null :
          <Metric key={label} label={t(label)} amount={amount} unit={unit} />)}
      </View>}
      {machine && device?.connected && workout.state === 'running' && <EquipmentControls machine={machine.type} disabled={pending} />}
    </ScrollView>
    {!!workout.error && <Text accessibilityLiveRegion="polite" style={styles.error}>{t(workout.error)}</Text>}
    <View style={styles.footer}>
      {countdown ? <MainAction label={t('取消开始')} onPress={workout.cancelStart} />
        : workout.retrySave ? <MainAction disabled={pending} onPress={() => void workout.finish(false)} label={t('重新保存本次训练')} />
        : hasWorkout && !connected ? <MainAction disabled={pending || connecting} label={t('重新连接原器械')}
          onPress={() => void connectDevice(selected, workout.deviceId).then(ok => {
            if (!ok && alive.current) Alert.alert(t('未重新连接，请选择本次训练的原器械。'))
          })} />
        : !connected ? <MainAction disabled={connecting || allScanning || pending} onPress={() => void connectDevice(selected)}
          label={t(connecting ? '连接中…' : '连接')} icon={<Bluetooth size={20} color="#fff" />} />
        : <MainAction label={t(workout.state === 'running' ? '暂停' : workout.state === 'paused' ? '恢复训练' : '开始训练')}
          disabled={pending || !device?.connected || !machine}
          icon={workout.state === 'running' ? <Pause size={18} color="white" fill="white" /> : <Play size={18} color="white" fill="white" />}
          onPress={() => void (workout.state === 'running' ? workout.pause() : workout.begin(workout.state === 'paused'))} />}
      {hasWorkout && !countdown && !workout.retrySave && <Pressable accessibilityRole="button" style={[ui.secondary, styles.end, pending && styles.dim]} disabled={pending}
        onPress={() => Alert.alert(t('结束本次训练？'), undefined, [
          { text: t('取消'), style: 'cancel' },
          { text: t('结束训练'), style: 'destructive', onPress: () => void workout.finish(workout.goal.reached) },
        ])}><Text style={styles.link}>{t('结束训练')}</Text></Pressable>}
    </View>
  </View>
}

const styles = StyleSheet.create({
  quickOverlay: { ...StyleSheet.absoluteFill, justifyContent: 'flex-end', backgroundColor: '#0008' },
  quickSheet: { backgroundColor: '#fff', borderTopLeftRadius: 14, borderTopRightRadius: 14, padding: 20, paddingBottom: 36, gap: 20 },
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
  countdown: { fontSize: 88, fontWeight: '800', color: '#fb2637', textAlign: 'center' },
  target: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#e8f9f6', alignItems: 'center', justifyContent: 'center' },
  targetValue: { fontSize: 19, color: '#111', fontWeight: '700' },
  choiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  presets: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#eee' },
  choice: { minHeight: 44, flexGrow: 1, paddingHorizontal: 11, paddingVertical: 10, borderRadius: 10, backgroundColor: '#f6f6f7', alignItems: 'center', justifyContent: 'center' },
  choiceSelected: { backgroundColor: '#fff0f1' },
  choiceText: { fontSize: 14, color: '#47484b', fontWeight: '500' },
  activeText: { color: '#fb2637', fontWeight: '700' },
  track: { height: 6, backgroundColor: '#f2f3f4', borderRadius: 3, overflow: 'hidden' },
  progress: { height: '100%', backgroundColor: '#fb2637', borderRadius: 3 },
  metrics: { ...ui.card, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 0, rowGap: 22, paddingVertical: 22 },
  metric: { width: '32%', gap: 4, alignItems: 'center' },
  value: { fontSize: 22, color: '#111', fontWeight: '700', fontVariant: ['tabular-nums'] },
  unit: { fontSize: 11, color: '#737579', fontWeight: '400' },
  error: { ...ui.error, paddingHorizontal: 15, paddingVertical: 8 },
  footer: { flexDirection: 'row', gap: 12, paddingHorizontal: 15, paddingTop: 12, paddingBottom: 17, backgroundColor: '#fff' },
  main: { flex: 1, flexDirection: 'row', gap: 7 },
  end: { flex: 1, backgroundColor: '#fff0f1' },
  pressed: { opacity: .8 },
  dim: { opacity: .45 },
  disabled: { backgroundColor: '#ff9aa3' },
})
