import { randomUUID } from 'expo-crypto'
import { useEffect, useRef, useState } from 'react'
import { Alert, Button, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { buildSessionEntries } from '../src/openfit/upstream/frontend/src/lib/session-start.js'
import { buildCompletedWorkout } from '../src/openfit/upstream/frontend/src/lib/finish-workout.js'
import { todayISO } from '../src/openfit/upstream/frontend/src/lib/format.js'
import { setSideField, toggleSide } from '../src/openfit/upstream/frontend/src/lib/workout-model.js'
import { localData } from '../src/platform/localData'
import { loadJSON } from '../src/utils/storage'

type Field = 'w' | 'r' | 'sec' | 'min' | 'speed'
type Side = 'L' | 'R'
type Values = Partial<Record<Field, number>> & { done?: boolean }
type Row = Values & { sides?: Record<Side, Values>; ts?: number }
type Entry = { id: string; target?: { mode?: string }; sets: Row[] }
type Props = {
  routine: { id: string; name: string; ex: { id: string; sets: number }[] }
  state: Record<string, unknown>
  draftKey: string
  displayName: (id: string) => string
  onSave: (workout: { id: string }) => Promise<void>
  onExit: () => void
}

type Session = { id: string; name: string; start: number; d: string; routineIds: string[]; entries: Entry[] }

export default function PlanWorkout({ routine, state, draftKey, displayName, onSave, onExit }: Props) {
  const [session, setSession] = useState(() => loadJSON<Session | null>(draftKey, null) ?? ({
    id: randomUUID(), name: routine.name, start: Date.now(), d: todayISO(), routineIds: [routine.id],
    entries: (buildSessionEntries(state, routine) as Entry[]).map(entry => ({ ...entry, rid: routine.id })),
  }))
  const saving = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const labels = { w: state.unit === 'lb' ? 'lb' : 'kg', r: '次数', sec: '秒', min: '分钟', speed: '速度' }

  useEffect(() => {
    localData.setItem(draftKey, JSON.stringify(session))
  }, [draftKey, session])

  function editRow(entryIndex: number, rowIndex: number, update: (row: Row) => Row) {
    setSession(current => ({
      ...current,
      entries: current.entries.map((entry, i) => i === entryIndex
        ? { ...entry, sets: entry.sets.map((row, j) => j === rowIndex ? update(row) : row) }
        : entry),
    }))
  }

  async function save() {
    if (saving.current) return
    const completed = buildCompletedWorkout(session)
    if (!completed.entries.length) {
      setError('请先完成至少一组训练。')
      return
    }
    saving.current = true
    setBusy(true)
    setError('')
    try {
      await onSave(completed)
      localData.removeItem(draftKey)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '保存训练失败，请重试。')
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  return <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
    <Text style={styles.title} accessibilityRole="header">{routine.name}</Text>
    {error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text> : null}
    {session.entries.map((entry, i) => <View key={i} style={styles.card}>
      <Text style={styles.name}>{displayName(entry.id)}</Text>
      {entry.sets.map((row, j) => <View key={j} style={styles.set}>
        <Text>第 {j + 1} 组</Text>
        {(row.sides ? (['L', 'R'] as const) : [null]).map(side => {
          const values = side ? row.sides?.[side] : row
          const fields: Field[] = row.min != null || entry.target?.mode === 'cardio' ? ['min', 'speed']
            : row.sec != null || entry.target?.mode === 'time' ? ['sec', 'w'] : ['w', 'r']
          return <View key={side ?? 'set'} style={styles.row}>
            {side && <Text>{side === 'L' ? '左' : '右'}</Text>}
            {fields.map(field => <TextInput key={field} style={styles.input} placeholder={labels[field]}
              accessibilityLabel={labels[field]} keyboardType="decimal-pad" editable={!busy && !values?.done}
              defaultValue={values?.[field] == null ? '' : String(values[field])}
              onChangeText={value => {
                const number = Number(value.replace(',', '.'))
                if (Number.isFinite(number) && number >= 0) editRow(i, j, old => side
                  ? setSideField(old, side, field, number) : { ...old, [field]: number })
              }} />)}
            <Button disabled={busy} title={values?.done ? '撤销' : '完成此组'} onPress={() =>
              editRow(i, j, old => side ? toggleSide(old, side) : { ...old, done: !old.done, ts: old.done ? undefined : Date.now() })} />
          </View>
        })}
      </View>)}
    </View>)}
    <Button disabled={busy} title={busy ? '保存中…' : '结束并保存'} onPress={() => void save()} />
    <Button disabled={busy} title="放弃训练" onPress={() => Alert.alert('放弃训练？', '本次训练不会保存。', [
      { text: '继续训练', style: 'cancel' }, { text: '放弃', style: 'destructive', onPress: () => {
        localData.removeItem(draftKey)
        onExit()
      } },
    ])} />
  </ScrollView>
}

const styles = StyleSheet.create({
  page: { padding: 20, gap: 12 },
  title: { fontSize: 24, fontWeight: '700' },
  name: { fontSize: 17, fontWeight: '600' },
  card: { padding: 14, backgroundColor: '#fff', borderRadius: 12, gap: 10 },
  set: { gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: { flex: 1, minWidth: 48, minHeight: 44, backgroundColor: '#eef0f3', borderRadius: 8, padding: 8 },
  error: { color: '#b42318' },
})
