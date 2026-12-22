import { randomUUID } from 'expo-crypto'
import { useEffect, useRef, useState } from 'react'
import { Alert, BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import Dumbbell from 'lucide-react-native/icons/dumbbell'
import { saveStrengthSession } from '../src/api'
import BluetoothSearchDialog from '../src/components/BluetoothSearchDialog'
import { useSmartPin } from '../src/hooks/useSmartPin'
import { PIN_MACHINES } from '../src/mock/pinMachines'
import { EXERCISE_MAP } from '../src/mock/strength'
import type { StrengthSet } from '../src/types'
import { currentUserId } from '../src/utils/auth'
import { formatTime } from '../src/utils/format'
import { summarizeStrength } from '../src/utils/strength'

export default function Strength({ onClose }: { onClose: () => void }) {
  const owner = useRef(currentUserId())
  const [machineId, setMachineId] = useState<string>()
  const machine = PIN_MACHINES.find(item => item.id === machineId)
  const exercise = machine && EXERCISE_MAP[machine.exerciseId]
  const pin = useSmartPin(machine ?? null, owner.current)
  const [sets, setSets] = useState<StrengthSet[]>([])
  const [started, setStarted] = useState(Date.now)
  const [restUntil, setRestUntil] = useState(0)
  const [clock, setClock] = useState(Date.now)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const last = useRef({ reps: 0, at: 0 })

  useEffect(() => {
    if (!machineId && pin.binding) setMachineId(pin.binding.machineId)
  }, [machineId, pin.binding])

  useEffect(() => {
    if (!machine) return
    const timer = setInterval(() => setClock(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [machine])

  function currentSet(): StrengthSet | undefined {
    return pin.live.reps > 0 && pin.live.weight > 0 ? {
      weight: pin.live.weight, reps: pin.live.reps, romCm: pin.live.romCm || undefined,
      tempoSec: pin.live.tempoSec || undefined, at: Date.now(),
    } : undefined
  }

  function closeSet() {
    const set = currentSet()
    if (!set) { setMessage('本组还没有检测到有效次数'); return }
    setSets(previous => [...previous, set])
    pin.resetReps()
    last.current = { reps: 0, at: 0 }
    setRestUntil(Date.now() + 90_000)
  }

  useEffect(() => {
    if (pin.status !== 'connected') return
    if (last.current.reps !== pin.live.reps) last.current = { reps: pin.live.reps, at: clock }
    if (pin.live.reps >= 3 && pin.live.phase === 'idle' && clock - last.current.at >= 6000) closeSet()
  }, [clock, pin.live.reps, pin.live.phase, pin.status])

  async function save() {
    if (!machine || !exercise || pending.current) return
    const current = currentSet()
    const all = current ? [...sets, current] : sets
    if (!all.length) { setMessage('至少完成一组再保存'); return }
    pending.current = true
    setBusy(true)
    try {
      await saveStrengthSession(summarizeStrength({
        kind: 'strength', id: randomUUID(), date: new Date(started).toISOString(), exerciseId: exercise.id,
        exerciseName: exercise.name, equipment: exercise.equipment, machineId: machine.id, source: 'pin',
        sets: all, durationSec: Math.max(1, Math.round((Date.now() - started) / 1000)), completed: true,
      }), owner.current)
      setSets([])
      pin.disconnect()
      setMessage('训练已保存')
      setStarted(Date.now())
    } catch {
      setMessage('保存失败，请重试')
    } finally {
      setBusy(false)
      pending.current = false
    }
  }

  function back() {
    if (sets.length || pin.live.reps > 0) {
      Alert.alert('离开本次训练？', '当前组数尚未保存。', [
        { text: '取消', style: 'cancel' },
        { text: '离开', style: 'destructive', onPress: onClose },
      ])
    } else onClose()
  }

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!busy) back()
      return true
    })
    return () => subscription.remove()
  })

  return <ScrollView contentContainerStyle={styles.page}>
    <Pressable accessibilityRole="button" style={styles.action} disabled={busy} onPress={back}><Text>‹ 返回</Text></Pressable>
    <Text accessibilityRole="header" style={styles.title}>{machine ? machine.name : '力量训练'}</Text>
    {!!message && <Text accessibilityLiveRegion="polite" style={styles.muted}>{message}</Text>}
    {!machine && <>
      <Pressable accessibilityRole="button" style={styles.primary} onPress={() => void pin.scan()}>
        <Text style={styles.white}>搜索智能插销</Text>
      </Pressable>
      {PIN_MACHINES.map(item => <Pressable accessibilityRole="button" style={styles.card} key={item.id}
        onPress={() => { setStarted(Date.now()); setMachineId(item.id) }}>
        <View style={styles.row}><Dumbbell size={20} color="#b74122" /><Text style={styles.name}>{item.name}　›</Text></View>
      </Pressable>)}
    </>}
    {machine && <View style={styles.card}>
      <Text style={styles.name}>{exercise?.name}</Text>
      <Text style={styles.muted}>{pin.device?.name ?? (pin.status === 'failed' ? '连接失败，请重试' : '尚未连接智能插销')}</Text>
      {pin.status === 'connected' ? <>
        <Text style={styles.title}>{pin.live.weight} kg · {pin.live.reps} 次</Text>
        <Text style={styles.muted}>幅度 {pin.live.romCm.toFixed(1)} cm · 电量 {pin.live.battery}%</Text>
        {pin.binding?.machineId !== machine.id && <Pressable accessibilityRole="button" style={styles.action}
          onPress={() => void pin.bindTo(machine.id).catch(() => setMessage('绑定失败，请重试'))}><Text>绑定到此器械</Text></Pressable>}
        {pin.binding?.machineId === machine.id && <Pressable accessibilityRole="button" style={styles.action}
          onPress={() => Alert.alert('解除插销绑定？', undefined, [
            { text: '取消', style: 'cancel' },
            { text: '解除绑定', onPress: () => void pin.unbind().catch(() => setMessage('解除绑定失败')) },
          ])}><Text>解除绑定</Text></Pressable>}
        <Pressable accessibilityRole="button" style={styles.action} disabled={busy} onPress={closeSet}><Text>结束本组</Text></Pressable>
      </> : <Pressable accessibilityRole="button" style={styles.action}
        disabled={pin.status === 'scanning' || pin.status === 'connecting'} onPress={() => void pin.connect()}><Text>连接智能插销</Text></Pressable>}
    </View>}
    {!!machine && !!sets.length && <View style={styles.card}>
      <Text style={styles.name}>训练组数</Text>
      {restUntil > clock && <Text style={styles.muted}>休息 {formatTime(Math.ceil((restUntil - clock) / 1000))}</Text>}
      {sets.map((set, index) => <View style={styles.row} key={set.at}><Text>第 {index + 1} 组</Text><Text>{set.weight} kg × {set.reps}</Text></View>)}
    </View>}
    {!!machine && <Pressable accessibilityRole="button" style={styles.primary} disabled={busy}
      onPress={() => void save()}><Text style={styles.white}>结束并保存</Text></Pressable>}
    {pin.searchRequest && <BluetoothSearchDialog request={pin.searchRequest} />}
  </ScrollView>
}

const styles = StyleSheet.create({
  page: { padding: 20, paddingBottom: 32, gap: 12 },
  title: { color: '#0e0f11', fontSize: 25, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { color: '#0e0f11', fontSize: 16, fontWeight: '600' },
  card: { backgroundColor: '#fff', padding: 14, borderRadius: 12, gap: 10 },
  muted: { color: '#6b7280' },
  action: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start', paddingHorizontal: 12, borderRadius: 8, backgroundColor: '#eef0f3' },
  primary: { minHeight: 44, justifyContent: 'center', alignItems: 'center', borderRadius: 8, backgroundColor: '#0e0f11' },
  white: { color: '#fff', fontWeight: '700' },
})
