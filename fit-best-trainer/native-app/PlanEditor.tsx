import { useRef, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import type { Routine, Target } from './PlanScreen'
import { modeOf, pickedExerciseConfig } from '../src/openfit/upstream/frontend/src/lib/history.js'

type Props = {
  routine: Routine
  exercises: { id: string; n: string }[]
  weekdays: string[]
  initialDays: number[]
  displayName: (id: string) => string
  onCancel: () => void
  onSave: (routine: Routine, days: number[]) => Promise<void>
}

export default function PlanEditor({ routine, exercises, weekdays, initialDays, displayName, onCancel, onSave }: Props) {
  const [name, setName] = useState(routine.name)
  const [targets, setTargets] = useState(() => routine.ex.map((target, key) => ({ target, key })))
  const nextKey = useRef(routine.ex.length)
  const [days, setDays] = useState(initialDays)
  const [query, setQuery] = useState('')
  const [picking, setPicking] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const submitting = useRef(false)

  type NumericField = 'sets' | 'reps' | 'sec' | 'weight' | 'min' | 'speed'
  function update(key: number, field: NumericField, text: string) {
    const value = text.trim() ? Number(text.replace(',', '.')) : undefined
    if (value != null && (!Number.isFinite(value) || value < 0 ||
      ((field === 'sets' || field === 'reps' || field === 'sec') && !Number.isInteger(value)))) return
    setTargets(current => current.map(item => item.key === key
      ? { ...item, target: { ...item.target, [field]: value } } : item))
  }

  async function save() {
    if (submitting.current) return
    if (!name.trim() || !targets.length || targets.some(({ target }) => !(target.sets > 0 && target.sets <= 100))) {
      setError('请填写计划名称、添加动作，并为每个动作设置 1–100 组。')
      return
    }
    submitting.current = true
    setSaving(true)
    setError('')
    try {
      await onSave({ ...routine, name: name.trim(), ex: targets.map(item => item.target) }, days)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '保存失败，请重试。')
    } finally {
      setSaving(false)
      submitting.current = false
    }
  }

  function addExercise(id: string) {
    const target: Target = { id, ...pickedExerciseConfig(id, modeOf({ id })) }
    const key = nextKey.current++
    setTargets(current => [...current, { target, key }])
    setPicking(false)
    setQuery('')
  }

  const search = query.trim().toLowerCase()
  const matches = picking ? exercises.filter(item => item.n.toLowerCase().includes(search)).slice(0, 30) : []

  return <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
    <Text accessibilityRole="header" style={styles.title}>{routine.name ? '编辑计划' : '新建计划'}</Text>
    <TextInput accessibilityLabel="计划名称" placeholder="计划名称" editable={!saving}
      style={styles.input} maxLength={80} value={name} onChangeText={setName} />
    <Text style={styles.heading}>训练日</Text>
    <View style={styles.row}>
      {[1, 2, 3, 4, 5, 6, 0].map(day => <Pressable key={day} accessibilityRole="checkbox"
        accessibilityState={{ checked: days.includes(day) }} disabled={saving}
        onPress={() => setDays(current => current.includes(day) ? current.filter(value => value !== day) : [...current, day])}
        style={[styles.button, days.includes(day) && styles.active]}>
        <Text style={days.includes(day) ? styles.white : styles.label}>{weekdays[day]}</Text>
      </Pressable>)}
    </View>
    {targets.map(({ target, key }) => {
      const cardio = modeOf(target) === 'cardio'
      const timed = target.mode === 'time' || target.sec != null
      const fields: { id: NumericField; label: string }[] = cardio
        ? [{ id: 'sets', label: '组数' }, { id: 'min', label: '分钟' }, { id: 'speed', label: '速度' }]
        : [{ id: 'sets', label: '组数' }, timed ? { id: 'sec', label: '秒数' } : { id: 'reps', label: '次数' }, { id: 'weight', label: '重量' }]
      return <View key={key} style={styles.card}>
        <Text style={styles.heading}>{displayName(target.id)}</Text>
        <View style={styles.row}>
          {fields.map(({ id, label }) => <View key={id} style={styles.field}>
            <Text>{label}</Text>
            <TextInput accessibilityLabel={label} style={styles.input} editable={!saving}
              keyboardType={id === 'weight' || id === 'speed' || id === 'min' ? 'decimal-pad' : 'number-pad'}
              defaultValue={target[id] == null ? '' : String(target[id])}
              onChangeText={value => update(key, id, value)} />
          </View>)}
        </View>
        <Pressable accessibilityRole="button" disabled={saving} style={styles.button}
          onPress={() => setTargets(current => current.filter(item => item.key !== key))}><Text style={styles.error}>移除动作</Text></Pressable>
      </View>
    })}
    <Pressable accessibilityRole="button" disabled={saving} style={styles.button}
      onPress={() => setPicking(current => !current)}><Text>{picking ? '收起动作库' : '添加动作'}</Text></Pressable>
    {picking && <View style={styles.card}>
      <TextInput accessibilityLabel="搜索动作" placeholder="搜索动作" style={styles.input} editable={!saving} value={query} onChangeText={setQuery} />
      {matches.map(item => <Pressable key={item.id} accessibilityRole="button" disabled={saving}
        style={styles.button} onPress={() => addExercise(item.id)}><Text>{item.n}</Text></Pressable>)}
      {!matches.length && <Text>未找到匹配动作</Text>}
    </View>}
    {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
    <Pressable accessibilityRole="button" disabled={saving} style={[styles.button, styles.active]} onPress={() => void save()}>
      <Text style={styles.white}>{saving ? '保存中…' : '保存计划'}</Text>
    </Pressable>
    <Pressable accessibilityRole="button" disabled={saving} style={styles.button} onPress={onCancel}><Text>返回</Text></Pressable>
  </ScrollView>
}

const styles = StyleSheet.create({
  page: { padding: 20, gap: 12, paddingBottom: 32 },
  title: { fontSize: 24, fontWeight: '700', color: '#101113' },
  heading: { fontSize: 16, fontWeight: '600', color: '#101113' },
  label: { color: '#101113' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  field: { flexGrow: 1, minWidth: 64, gap: 4 },
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 14, gap: 10 },
  input: { minHeight: 44, borderRadius: 8, padding: 10, backgroundColor: '#fff', borderWidth: 1, borderColor: '#dde0e4' },
  button: { minHeight: 44, borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, backgroundColor: '#e9ebee' },
  active: { backgroundColor: '#101113' },
  white: { color: '#fff', fontWeight: '600' },
  error: { color: '#b42318' },
})
