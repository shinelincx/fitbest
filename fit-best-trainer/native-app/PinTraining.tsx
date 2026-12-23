import { randomUUID } from 'expo-crypto'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import Bluetooth from 'lucide-react-native/icons/bluetooth'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import Dumbbell from 'lucide-react-native/icons/dumbbell'
import Trophy from 'lucide-react-native/icons/trophy'
import { DetailHeader, detailStyles as ui } from './DetailUI'
import Svg, { Polyline } from 'react-native-svg'
import { saveStrengthSession } from '../src/api'
import BluetoothSearchDialog from '../src/components/BluetoothSearchDialog'
import { useSmartPin } from '../src/hooks/useSmartPin'
import { PIN_MACHINES, PIN_MACHINE_MAP } from '../src/mock/pinMachines'
import { EXERCISE_MAP, MUSCLE_LABELS } from '../src/mock/strength'
import type { PinMachine, StrengthSession, StrengthSet } from '../src/types'
import { formatTime } from '../src/utils/format'
import { exercisePR, formatVolume, setVolume, summarizeStrength } from '../src/utils/strength'
import { WorkoutShareButton } from './SharedWorkout'
import { useTrainingAwake } from './useTrainingAwake'

interface Props {
  initialMachine?: PinMachine
  owner: string | null
  history: StrengthSession[]
  onClose: () => void
  onRecords: (id: string) => void
}

export function MachineList({ onSelect, disabled }: { onSelect: (machine: PinMachine) => void; disabled: boolean }) {
  const { t } = useTranslation()
  return <View style={styles.grid}>{PIN_MACHINES.map((item, index) =>
    <Pressable key={item.id} accessibilityRole="button" disabled={disabled} style={[styles.tile, index > 0 && styles.divider]}
      onPress={() => onSelect(item)}>
      <View style={styles.device}><Dumbbell size={20} color="#00b9b2" /></View>
      <View style={styles.grow}>
        <Text style={styles.name}>{t(item.name)}</Text>
        <Text style={ui.muted}>{item.muscles.map(key => t(MUSCLE_LABELS[key])).join(' / ')}</Text>
      </View>
      <Text style={styles.caption}>{item.plateKg} kg × {item.plates} {t('片')}</Text>
      <ChevronRight size={16} color="#aaa" />
    </Pressable>)}</View>
}

function SetRows({ sets }: { sets: StrengthSet[] }) {
  return <>{sets.map((set, index) => <View key={index} style={styles.set}>
    <View style={styles.badge}><Text style={styles.ordinal}>{index + 1}</Text></View>
    <View style={styles.grow}>
      <Text style={styles.name}>{set.weight} kg × {set.reps}</Text>
      {(!!set.romCm || !!set.tempoSec) && <Text style={ui.muted}>
        {set.romCm ? `${set.romCm} cm` : '—'} · {set.tempoSec ? `${set.tempoSec} s` : '—'}
      </Text>}
    </View>
    <Text style={styles.caption}>{formatVolume(setVolume(set))}</Text>
  </View>)}</>
}

function Metrics({ items }: { items: [string, string | number][] }) {
  return <View style={styles.metrics}>
    {items.map(([label, value]) => <View key={label} style={styles.stat}>
      <Text style={styles.metric} adjustsFontSizeToFit numberOfLines={1}>{value}</Text>
      <Text style={styles.caption}>{label}</Text>
    </View>)}
  </View>
}

export default function PinTraining({ initialMachine, owner, history, onClose, onRecords }: Props) {
  const { t } = useTranslation()
  const [machine, setMachine] = useState(initialMachine)
  const exercise = machine && EXERCISE_MAP[machine.exerciseId]
  const [startedAt, setStartedAt] = useState<number>()
  const [restUntil, setRestUntil] = useState(0)
  const [clock, setClock] = useState(Date.now)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [sets, setSets] = useState<StrengthSet[]>([])
  const [result, setResult] = useState<StrengthSession>()
  const [retry, setRetry] = useState<StrengthSession>()
  const pending = useRef(false)
  const logged = useRef<StrengthSet[]>([])
  const searched = useRef(false)

  const record = useCallback((newSets: StrengthSet[]) => {
    if (!newSets.length) return
    logged.current = [...logged.current, ...newSets]
    setSets(logged.current)
    setRestUntil(Date.now() + 90_000)
  }, [])

  function begin(selected: PinMachine) {
    const now = Date.now()
    setMachine(selected)
    setStartedAt(start => start ?? now)
    setClock(now)
  }

  const pin = useSmartPin(machine ?? null, owner, {
    onConnected(binding) {
      const selected = machine ?? (binding && PIN_MACHINE_MAP[binding.machineId])
      if (selected) begin(selected)
    },
    onFirstRep() {
      setRestUntil(0)
      setMessage('')
    },
    onInterrupted(interrupted) {
      record(interrupted)
      if (!logged.current.length) setStartedAt(undefined)
      setMessage(t(interrupted.length ? '连接中断，已保留本组次数。请重新连接或结束训练。' : '连接中断，请重新连接'))
    },
  })
  const { live, takeSets, connect } = pin
  const connected = pin.status === 'connected'
  const connecting = pin.status === 'scanning' || pin.status === 'connecting'
  const bound = pin.binding && PIN_MACHINE_MAP[pin.binding.machineId]
  const active = !!machine && !result && !retry && (connected || sets.length > 0)
  useTrainingAwake(active)

  useEffect(() => {
    if (initialMachine || searched.current) return
    searched.current = true
    void connect()
  }, [initialMachine, connect])

  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => {
      setClock(Date.now())
      const completed = takeSets(true)
      if (!completed.length) return
      record(completed)
      setMessage(t('检测到组结束，已自动记录'))
    }, 1000)
    return () => clearInterval(timer)
  }, [active, takeSets, record, t])

  function closeSet() {
    const completed = takeSets()
    if (!completed.length) { setMessage(t('本组还没有检测到有效次数')); return }
    record(completed)
    setMessage('')
  }

  function undo() {
    logged.current = logged.current.slice(0, -1)
    setSets(logged.current)
    setRestUntil(0)
    setMessage('')
  }

  async function save() {
    if (!machine || !exercise || pending.current) return
    record(takeSets())
    if (!logged.current.length) { setMessage(t('至少完成一组再保存')); return }
    pending.current = true
    setBusy(true)
    setMessage('')
    try {
      const now = Date.now()
      const start = startedAt ?? logged.current[0].at
      const session = retry ?? summarizeStrength({
        kind: 'strength', id: randomUUID(), date: new Date(start).toISOString(), exerciseId: exercise.id,
        exerciseName: exercise.name, equipment: exercise.equipment, machineId: machine.id, source: 'pin',
        sets: logged.current, durationSec: Math.max(1, Math.round((now - start) / 1000)), completed: true,
      })
      // 一次结束只产生一个快照，写入失败后沿用原 ID、时长和组数。
      setRetry(session)
      pin.disconnect()
      await saveStrengthSession(session, owner)
      setResult(session)
      setRetry(undefined)
    } catch {
      setMessage(t('保存失败，请重试'))
    } finally {
      setBusy(false)
      pending.current = false
    }
  }

  async function changeBinding(target?: PinMachine) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    try {
      if (target) {
        if (!await pin.bindTo(target.id)) return
        begin(target)
        setMessage(t('已绑定到 {{name}}', { name: t(target.name) }))
      } else {
        if (!await pin.unbind()) return
        setMessage(t('已解绑'))
      }
    } catch {
      setMessage(t(target ? '绑定失败，请重试' : '解绑失败，请重试'))
    } finally {
      setBusy(false)
      pending.current = false
    }
  }

  function confirmBinding(target?: PinMachine) {
    if (!pin.binding) { void changeBinding(target); return }
    Alert.alert(t(target ? '更换绑定器械？' : '解除插销绑定？'),
      target ? `${t(bound?.name ?? '器械已下架')} → ${t(target.name)}` : pin.device?.name, [
        { text: t('取消'), style: 'cancel' },
        { text: t(target ? '确认' : '解除绑定'), onPress: () => void changeBinding(target) },
      ])
  }

  function back() {
    if (pending.current) return
    if (!result && (logged.current.length || live.reps)) {
      Alert.alert(t('离开本次训练？'), t('当前组数尚未保存。'), [
        { text: t('取消'), style: 'cancel' },
        { text: t('结束并保存'), onPress: () => void save() },
        { text: t('放弃训练'), style: 'destructive', onPress: onClose },
      ])
    } else onClose()
  }

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true })
    return () => subscription.remove()
  })

  if (result) {
    const pr = exercisePR(history, result.exerciseId)
    return <View style={ui.screen}>
      <DetailHeader title={t('训练完成')} onBack={onClose} />
      <ScrollView key="result" contentContainerStyle={ui.content}>
        <View style={ui.card}>
          <View style={ui.row}>
            <View style={styles.grow}>
              <Text style={styles.value} adjustsFontSizeToFit numberOfLines={1}>{formatVolume(result.volumeKg)}</Text>
              <Text style={ui.muted}>{t(result.exerciseName)}</Text>
            </View>
            <View style={styles.award}><Trophy size={27} color="#ffaf00" /></View>
          </View>
          <Metrics items={[[t('时长'), formatTime(result.durationSec)], [t('组'), result.sets.length], [t('次数'), result.totalReps]]} />
        </View>
        {result.bestSet && <View style={ui.card}>
          <View style={ui.row}>
            <Trophy size={19} color="#ffae00" />
            <Text style={[ui.section, styles.grow]}>{t('最佳组')}</Text>
            <Text style={styles.name}>{result.bestSet.weight} kg × {result.bestSet.reps}</Text>
          </View>
          <Text style={ui.muted}>1RM · {result.e1rm} kg</Text>
          {pr > 0 && result.e1rm > pr && <Text style={styles.highlight}>{t('刷新个人最佳（原 {{pr}} kg）', { pr })}</Text>}
        </View>}
        <View style={ui.card}><SetRows sets={result.sets} /></View>
        <WorkoutShareButton session={result} />
      </ScrollView>
      <View style={styles.footer}>
        <Pressable accessibilityRole="button" style={ui.secondary} onPress={onClose}>
          <Text style={ui.secondaryText}>{t('返回器械')}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" style={[ui.primary, styles.grow]} onPress={() => onRecords(`strength:${result.id}`)}>
          <Text style={ui.primaryText}>{t('查看记录')}</Text>
        </Pressable>
      </View>
    </View>
  }

  const recent = !connected && machine && !sets.length ? history.filter(s => s.machineId === machine.id)
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date)).slice(0, 3) : []
  const wave = pin.waveRef.current
  const subtotal = sets.reduce((sum, set) => sum + setVolume(set), 0)
  return <View style={ui.screen}>
    <DetailHeader title={t(machine?.name ?? '连接插销')} onBack={back} disabled={busy}
      right={!!startedAt && <Text style={styles.elapsed}>{formatTime(retry?.durationSec ?? (clock - startedAt) / 1000)}</Text>} />
    <ScrollView contentContainerStyle={ui.content}>
      {!!message && <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text>}
      {!connected && !retry && <View style={styles.connection}>
        <View style={styles.signal}>
          {connecting ? <ActivityIndicator size="large" color="#fff" /> : <Bluetooth size={32} color="#fff" />}
        </View>
        <Text style={ui.section}>{t('连接智能插销')}</Text>
        {machine && <Text style={ui.muted}>{t('插片式 · {{weight}} kg × {{count}} 片', { weight: machine.plateKg, count: machine.plates })}</Text>}
        <Text style={ui.muted}>{t('连接后自动读取配重、次数与幅度')}</Text>
        {pin.status === 'failed' && <Text accessibilityLiveRegion="polite" style={ui.error}>{t('连接失败，请检查蓝牙和权限后重试')}</Text>}
        <Pressable accessibilityRole="button" style={[ui.primary, styles.search, (connecting || busy) && styles.disabled]} disabled={connecting || busy}
          onPress={() => { setMessage(''); void connect() }}>
          <Text style={ui.primaryText}>{t(connecting ? '连接中…' : '搜索并连接')}</Text>
        </Pressable>
      </View>}
      {connected && !machine && <>
        <View style={ui.row}><Bluetooth size={20} color="#00b9b2" /><Text style={ui.section}>{pin.device?.name}</Text></View>
        <Text style={ui.muted}>{t('选择要绑定的器械')}</Text>
        <MachineList disabled={busy} onSelect={confirmBinding} />
      </>}
      {connected && machine && <>
        <View style={[ui.card, ui.row]}>
          <View style={styles.device}><Bluetooth size={21} color="#00b9b2" /></View>
          <View style={styles.grow}>
            <Text style={styles.name}>{pin.device?.name}</Text>
            <Text style={ui.muted}>{t(bound?.name ?? '未绑定器械')}{live.sensorOnline ? ` · ${live.battery}%` : ''}</Text>
          </View>
          <Pressable accessibilityRole="button" style={styles.link} disabled={busy}
            onPress={() => confirmBinding(bound === machine ? undefined : machine)}>
            <Text style={styles.red}>{t(bound === machine ? '解绑' : '绑定到本机')}</Text>
          </Pressable>
        </View>
        <View style={ui.card}>
          <View style={ui.row}>
            <View style={styles.stat}>
              <Text style={styles.value} adjustsFontSizeToFit numberOfLines={1}>{live.weight || '—'}<Text style={styles.small}> kg</Text></Text>
              <Text style={ui.muted}>{t('配重')}</Text>
            </View>
            <View style={styles.stat}>
              <Text style={styles.value}>{live.reps}</Text>
              <Text style={ui.muted}>{t('本组次数')}</Text>
            </View>
          </View>
          <Text style={styles.center}>{live.sensorOnline ? t('第 {{plate}} 片 / 共 {{count}} 片', { plate: live.plate, count: machine.plates }) : t('等待插销数据')}</Text>
          {live.sensorOnline && !live.weight && <Text style={ui.error}>{t('配重无效，请检查插销位置和器械')}</Text>}
          <View style={styles.wave}>
            <Text style={styles.highlight}>{t(live.phase === 'pull' ? '向心收缩' : live.phase === 'return' ? '离心还原' : '等待动作')}</Text>
            <Svg width="100%" height={76} viewBox="0 0 600 52" preserveAspectRatio="none">
              <Polyline stroke="#00bdb4" strokeWidth={2} fill="none"
                points={wave.length > 1 ? wave.map((value, i) => `${600 - wave.length + i},${51 - value}`).join(' ') : '0,51 600,51'} />
            </Svg>
          </View>
          <Metrics items={[[t('动作幅度'), (live.romCm || '—') + ' cm'], [t('拉动速度'), (live.sensorOnline ? live.speedCmS : '—') + ' cm/s'],
            [t('单次节奏'), (live.tempoSec || '—') + ' s']]} />
          <Pressable accessibilityRole="button" style={styles.record} disabled={busy} onPress={closeSet}>
            <Text style={styles.red}>{t('结束本组并记录')}</Text>
          </Pressable>
        </View>
      </>}
      {!!sets.length && <View style={ui.card}>
        <View style={ui.row}>
          <Text style={[ui.section, styles.grow]}>{sets.length} {t('组')} · {formatVolume(subtotal)}</Text>
          {!retry && <Pressable accessibilityRole="button" style={styles.link} disabled={busy} onPress={undo}>
            <Text style={ui.muted}>{t('撤销上一组')}</Text>
          </Pressable>}
        </View>
        {restUntil > clock && !retry && <View style={styles.rest}>
          <Text style={[styles.highlight, styles.grow]}>{t('休息')} {formatTime(Math.ceil((restUntil - clock) / 1000))}</Text>
          <Pressable accessibilityRole="button" style={styles.link} onPress={() => setRestUntil(0)}>
            <Text style={styles.highlight}>{t('跳过休息')}</Text>
          </Pressable>
        </View>}
        <SetRows sets={sets} />
      </View>}
      {!!recent.length && <Text style={ui.section}>{t('最近训练')}</Text>}
      {recent.map(session => <Pressable key={session.id} accessibilityRole="button" style={ui.card} disabled={connecting}
        onPress={() => onRecords(`strength:${session.id}`)}>
        <View style={ui.row}>
          <Text style={[styles.name, styles.grow]}>{new Date(session.date).toLocaleDateString()}</Text>
          <Text style={styles.name}>{formatVolume(session.volumeKg)}</Text>
          <ChevronRight size={16} color="#aaa" />
        </View>
        <SetRows sets={session.sets} />
      </Pressable>)}
    </ScrollView>
    {!!machine && (connected || !!sets.length) && <View style={styles.footer}>
      <Pressable accessibilityRole="button" style={[ui.primary, styles.grow, (busy || connecting) && styles.disabled]} disabled={busy || connecting}
        onPress={() => void save()}><Text style={ui.primaryText}>{t(retry ? '重试保存' : '结束并保存')}</Text></Pressable>
    </View>}
    {pin.searchRequest && <BluetoothSearchDialog request={pin.searchRequest} />}
  </View>
}

const styles = StyleSheet.create({
  grid: { paddingHorizontal: 15, backgroundColor: '#fff', borderRadius: 14 },
  tile: { ...ui.row, paddingVertical: 14 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#eee' },
  device: { width: 42, height: 42, backgroundColor: '#def9f8', borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  grow: { flex: 1, gap: 3 },
  name: { color: '#141618', fontSize: 15, fontWeight: '600' },
  value: { color: '#101113', fontSize: 34, fontWeight: '800', fontVariant: ['tabular-nums'] },
  small: { fontSize: 14, fontWeight: '500' },
  elapsed: { fontSize: 14, color: '#313438', fontWeight: '600', fontVariant: ['tabular-nums'] },
  caption: { fontSize: 13, color: '#787a7c' },
  center: { ...ui.muted, textAlign: 'center' },
  set: { ...ui.row, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#eee' },
  badge: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#ffedee', alignItems: 'center', justifyContent: 'center' },
  ordinal: { color: '#fb2637', fontWeight: '700', fontSize: 13 },
  metrics: { ...ui.row, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#eee' },
  stat: { flex: 1, gap: 5, alignItems: 'center', paddingTop: 6 },
  metric: { color: '#141618', fontSize: 18, fontWeight: '800', fontVariant: ['tabular-nums'] },
  message: { backgroundColor: '#fff', padding: 15, borderRadius: 12, color: '#343537', lineHeight: 21 },
  award: { width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff5dc' },
  connection: { ...ui.card, alignItems: 'center', paddingTop: 28, paddingBottom: 20, gap: 10 },
  signal: { width: 86, height: 86, borderRadius: 43, backgroundColor: '#fa5561', alignItems: 'center', justifyContent: 'center', marginBottom: 9 },
  search: { marginTop: 12, width: '100%' },
  disabled: { backgroundColor: '#d9dfe5' },
  link: { minHeight: 44, justifyContent: 'center' },
  red: { color: '#ee2637', fontSize: 15, fontWeight: '600' },
  highlight: { color: '#008f89', fontSize: 14, fontWeight: '600' },
  wave: { gap: 8, padding: 12, backgroundColor: '#f1fbfa', borderRadius: 12 },
  record: { ...ui.secondary, backgroundColor: '#ffecee' },
  rest: { ...ui.row, borderRadius: 12, backgroundColor: '#e5fbf8', paddingHorizontal: 12 },
  footer: { ...ui.row, paddingHorizontal: 15, paddingTop: 10, paddingBottom: 16, backgroundColor: '#fff' },
})
