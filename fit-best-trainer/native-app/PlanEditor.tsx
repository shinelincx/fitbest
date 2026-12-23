import { useEffect, useRef, useState } from 'react'
import { Alert, BackHandler, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import ArrowUp from 'lucide-react-native/icons/arrow-up'
import ArrowDown from 'lucide-react-native/icons/arrow-down'
import Plus from 'lucide-react-native/icons/plus'
import Trash from 'lucide-react-native/icons/trash-2'
import ChevronDown from 'lucide-react-native/icons/chevron-down'
import ChevronUp from 'lucide-react-native/icons/chevron-up'
import { DetailHeader, detailStyles as ui } from './DetailUI'
import { ExerciseList, ExerciseSearch, OrderBadge, PlanFooter, WeekDays } from './PlanUI'
import type { Exercise, Routine, Target } from './planModel'
import { cleanupSg, modeOf, moveRoutineEntry, pairAdjacent, pickedExerciseConfig, unpairSuperset } from '../src/openfit/upstream/frontend/src/lib/history.js'

type Props = {
  routine: Routine
  exercises: Exercise[]
  unit: 'kg' | 'lb'
  initialDays: number[]
  startPicking?: boolean
  displayName: (id: string) => string
  onCancel: () => void
  onSave: (routine: Routine, days: number[]) => void
}

export default function PlanEditor({ routine, exercises, unit, initialDays, startPicking, displayName, onCancel, onSave }: Props) {
  const { t } = useTranslation()
  const [name, setName] = useState(routine.name)
  const [targets, setTargets] = useState(() => routine.ex.map((target, key) => ({ ...target, key })))
  const [advanced, setAdvanced] = useState<number>()
  const [limit, setLimit] = useState(30)
  const nextKey = useRef(routine.ex.length)
  const [days, setDays] = useState(initialDays)
  const [query, setQuery] = useState('')
  const [picking, setPicking] = useState(!!startPicking)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const submitting = useRef(false)

  function cancel() {
    if (saving) return
    if (picking) {
      if (startPicking && nextKey.current === routine.ex.length) return onCancel()
      setPicking(false)
      return
    }
    const changed = name !== routine.name || days.join() !== initialDays.join() ||
      JSON.stringify(targets.map(({ key: _key, ...target }) => target)) !== JSON.stringify(routine.ex)
    if (!changed) return onCancel()
    Alert.alert('放弃本次编辑？', '尚未保存的更改将丢失。', [
      { text: '继续编辑', style: 'cancel' }, { text: '放弃更改', style: 'destructive', onPress: onCancel },
    ])
  }

  useEffect(() => {
    const event = BackHandler.addEventListener('hardwareBackPress', () => { cancel(); return true })
    return () => event.remove()
  })

  function modify(key: number, change: Partial<Target>) {
    setTargets(current => current.map(item => item.key === key ? { ...item, ...change } : item))
  }

  type NumericField = 'sets' | 'reps' | 'sec' | 'weight' | 'min' | 'speed' | 'restSec' | 'warmupSets' | 'inc'
  function update(key: number, field: NumericField, text: string) {
    const value = text.trim() ? Number(text.replace(',', '.')) : undefined
    const whole = field !== 'weight' && field !== 'speed' && field !== 'min' && field !== 'inc'
    const valid = value == null || (Number.isFinite(value) && value >= 0 && (!whole || Number.isInteger(value)))
    modify(key, { [field]: valid ? value : NaN, ...(field === 'restSec' ? { restOff: value === 0 } : {}) })
  }

  function save() {
    if (submitting.current) return
    if (!name.trim() || !targets.length || targets.some(item => !(item.sets > 0 && item.sets <= 100))) {
      setError('请填写计划名称、添加动作，并为每个动作设置 1–100 组。')
      return
    }
    for (const item of targets) {
      const mode = modeOf(item)
      const count = mode === 'cardio' ? item.min : mode === 'time' ? item.sec : item.reps
      if (Object.values(item).some(n => Number.isNaN(n)) || !(count && count > 0) ||
        (mode === 'reps' && item.side && count % 2 !== 0) || (item.warmupSets ?? 0) > 5) {
        setError(displayName(item.id) + ' 的设置无效，请填写有效次数或时长。双侧总次数须为偶数，热身最多 5 组。')
        return
      }
    }
    submitting.current = true
    setSaving(true)
    setError('')
    try {
      const ex = targets.map(({ key: _key, ...target }) => target)
      cleanupSg(ex)
      onSave({ ...routine, name: name.trim(), ex }, days)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '保存失败，请重试。')
    } finally {
      setSaving(false)
      submitting.current = false
    }
  }

  function addExercise(id: string) {
    const target: Target = { id, ...pickedExerciseConfig(id) }
    const key = nextKey.current++
    setTargets(current => [...current, { ...target, key }])
    setPicking(false)
    setQuery('')
  }

  const search = query.trim().toLowerCase()
  const matches = picking ? exercises.filter(item => (displayName(item.id) + ' ' + item.n + ' ' + (item.eq ?? '')).toLowerCase().includes(search)) : []

  return <>
    <View style={[ui.screen, picking && styles.hidden]}>
      <DetailHeader title={t(routine.name ? '编辑计划' : '新建计划')} onBack={cancel} disabled={saving} />
      <ScrollView contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
        <View style={ui.card}>
          <Text style={ui.section}>{t('计划名称')}</Text>
          <TextInput accessibilityLabel={t('计划名称')} placeholder={t('计划名称')} editable={!saving} placeholderTextColor="#999"
            style={ui.input} maxLength={80} value={name} onChangeText={setName} />
          <Text style={ui.section}>{t('训练日')}</Text>
          <WeekDays checked={days} disabled={saving}
            onChange={day => setDays(current => current.includes(day) ? current.filter(value => value !== day) : [...current, day])} />
        </View>
        <View style={ui.row}>
          <Text style={[ui.section, styles.grow]}>{t('训练安排')}</Text>
          <Text style={ui.muted}>{t('{{count}} 个动作', { count: targets.length })}</Text>
        </View>
        {targets.map((target, index) => {
          const { key } = target
          const cardio = modeOf(target) === 'cardio'
          const timed = target.mode === 'time' || target.sec != null
          const fields: { id: NumericField; label: string }[] = cardio
            ? [{ id: 'sets', label: '组数' }, { id: 'min', label: '分钟' }, { id: 'speed', label: '速度' }]
            : [{ id: 'sets', label: '组数' }, timed ? { id: 'sec', label: '秒数' } : { id: 'reps', label: target.side ? '双侧总次数' : '次数' }, { id: 'weight', label: '重量 ' + unit }]
          if (advanced === key) {
            fields.push({ id: 'restSec', label: '休息秒数（0 关闭）' })
            if (!cardio) fields.push({ id: 'warmupSets', label: '热身组数' })
            if (!cardio && !timed) fields.push({ id: 'inc', label: '进阶增量 ' + unit })
          }
          return <View key={key} style={ui.card}>
            <View style={ui.row}>
              <OrderBadge index={index} />
              <Text style={[ui.section, styles.grow]}>{displayName(target.id)}{target.sg ? ' · ' + t('超级组') : ''}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel={t('移除') + ' ' + displayName(target.id)} disabled={saving}
                hitSlop={8} style={styles.remove} onPress={() => setTargets(items => {
                  const next = items.filter(item => item.key !== key).map(item => ({ ...item }))
                  cleanupSg(next)
                  return next
                })}><Trash size={19} color="#929699" /></Pressable>
            </View>
            <View style={styles.fields}>
              {fields.map(({ id, label }) => <View key={id} style={styles.field}>
                <Text style={styles.fieldLabel}>{t(label)}</Text>
                <TextInput accessibilityLabel={t(label)} style={[ui.input, styles.value]} editable={!saving}
                  keyboardType={id === 'weight' || id === 'speed' || id === 'min' || id === 'inc' ? 'decimal-pad' : 'number-pad'}
                  defaultValue={id === 'restSec' && target.restOff ? '0' : target[id] == null ? '' : String(target[id])}
                  onChangeText={value => update(key, id, value)} />
              </View>)}
            </View>
            <View style={styles.toolbar}>
              <Pressable style={styles.more} accessibilityRole="button" accessibilityState={{ expanded: advanced === key }}
                onPress={() => setAdvanced(advanced === key ? undefined : key)}>
                <Text style={styles.label}>{t(advanced === key ? '收起设置' : '更多设置')}</Text>
                {advanced === key ? <ChevronUp size={16} color="#666" /> : <ChevronDown size={16} color="#666" />}
              </Pressable>
              {([-1, 1] as const).map(direction => {
                const disabled = index + direction < 0 || index + direction >= targets.length
                const Arrow = direction < 0 ? ArrowUp : ArrowDown
                return <Pressable key={direction} style={styles.arrow} accessibilityRole="button" disabled={disabled || saving}
                  accessibilityLabel={t(direction < 0 ? '上移' : '下移')}
                  onPress={() => setTargets(items => moveRoutineEntry(items, index, direction) ?? items)}>
                  <Arrow size={18} color={disabled ? '#ccc' : '#161819'} />
                </Pressable>
              })}
            </View>
            {advanced === key && <>
              {!cardio && !timed && <View style={styles.options}>
                {(['linear', 'off'] as const).map(value =>
                  <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: target.prog === value }}
                    style={[styles.option, target.prog === value && styles.active]} onPress={() => modify(key, { prog: value })}>
                    <Text style={target.prog === value ? styles.highlight : styles.label}>{t(value === 'linear' ? '线性进阶' : '关闭进阶')}</Text>
                  </Pressable>)}
              </View>}
              {target.sg ? <Pressable style={ui.secondary} accessibilityRole="button"
                onPress={() => setTargets(items => unpairSuperset(items, index))}><Text style={styles.highlight}>{t('解除超级组')}</Text></Pressable>
                : index < targets.length - 1 && <Pressable style={ui.secondary} accessibilityRole="button"
                  onPress={() => setTargets(items => pairAdjacent(items, index, index + 1))}>
                  <Text style={styles.highlight}>{t('与下一动作组成超级组')}</Text>
                </Pressable>}
            </>}
          </View>
        })}
        <Pressable accessibilityRole="button" disabled={saving} style={[ui.secondary, styles.add]} onPress={() => setPicking(true)}>
          <Plus size={20} color="#fb2637" /><Text style={styles.highlight}>{t('添加动作')}</Text>
        </Pressable>
      </ScrollView>
      <PlanFooter label={t(saving ? '保存中…' : '保存计划')} disabled={saving} onPress={save} error={error} />
    </View>
    {picking && <View style={ui.screen}>
      <DetailHeader title={t('添加动作')} onBack={cancel} />
      <View style={styles.search}><ExerciseSearch value={query} onChange={value => { setQuery(value); setLimit(30) }} /></View>
      <ScrollView contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
        <ExerciseList adding items={matches} limit={limit} displayName={displayName}
          onPick={item => addExercise(item.id)} onMore={() => setLimit(value => value + 30)} />
      </ScrollView>
    </View>}
  </>
}

const styles = StyleSheet.create({
  hidden: { display: 'none' },
  grow: { flex: 1 },
  fields: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 8, rowGap: 12, alignItems: 'flex-end' },
  field: { flexBasis: '30%', flexGrow: 1, gap: 6 },
  fieldLabel: { color: '#858789', fontSize: 12, textAlign: 'center' },
  value: { textAlign: 'center', fontSize: 17, fontWeight: '600', paddingHorizontal: 4, fontVariant: ['tabular-nums'] },
  remove: { padding: 5 },
  toolbar: { flexDirection: 'row', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#efefef', marginBottom: -7 },
  more: { flex: 1, minHeight: 42, flexDirection: 'row', gap: 4, alignItems: 'center' },
  arrow: { width: 44, minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  options: { flexDirection: 'row', gap: 10 },
  option: { paddingHorizontal: 6, flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: '#f7f7f7' },
  active: { backgroundColor: '#ffedef' },
  label: { color: '#383838', fontSize: 14 },
  highlight: { color: '#ef2637', fontWeight: '600', fontSize: 15 },
  add: { flexDirection: 'row', gap: 6 },
  search: { marginHorizontal: 15, marginTop: 14 },
})
