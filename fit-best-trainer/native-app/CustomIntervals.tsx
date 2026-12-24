import { useEffect, useState } from 'react'
import { Alert, BackHandler, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { randomUUID } from 'expo-crypto'
import { useTranslation } from 'react-i18next'
import ArrowLeft from 'lucide-react-native/icons/arrow-left'
import Plus from 'lucide-react-native/icons/plus'
import Minus from 'lucide-react-native/icons/minus'
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import type { MachineType } from '../src/types'
import { currentUserId } from '../src/utils/auth'
import { formatTime } from '../src/utils/format'
import { loadJSON, saveJSON } from '../src/utils/storage'
import { INTERVAL_PRESETS, intervalProgress } from '../src/utils/trainingGoals'
import { BottomSheet } from './BottomSheet'
import { draftInterval, intervalSettings, isProgram, programDraft, programKey, type Draft, type Program } from './intervalPrograms'
import type { TrainingSettings } from './useMachineWorkout'
import { SportPreview } from './SportPreview'

type Props = { machine: MachineType; onClose: () => void; onStart: (settings: TrainingSettings) => void }

const fields = [
  ['name', '程序名称'], ['work', '运动时长（秒）'], ['rest', '休息时长（秒）'], ['rounds', '轮数'],
] as const

function EmptyIcon() {
  return <Svg width={64} height={60} viewBox="0 0 64 60" accessible={false}>
    <Defs><LinearGradient id="paper" x1="0" x2="0" y1="0%" y2="100%">
      <Stop offset={0} stopColor="#e6e6e6" /><Stop offset={1} stopColor="#d3d3d3" />
    </LinearGradient></Defs>
    <Rect x={5} y={10} width={42} height={47} rx={4} fill="#efefef" />
    <Rect x={11} y={2} width={43} height={49} rx={4} fill="url(#paper)" />
    <Path d="M20 14H45M20 23H45M20 32H33" stroke="white" strokeWidth={3} />
    <Path d="M38 43 40 36 60 18 65 23 45 42Z" fill="#e4e4e4" />
  </Svg>
}

export default function CustomIntervals({ machine, onClose, onStart }: Props) {
  const { t } = useTranslation()
  const [preview, setPreview] = useState(false)
  const [presets, setPresets] = useState(false)
  const open = () => setPreview(true)
  return <View style={styles.page}>
    <View style={styles.header}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('返回')} style={styles.back} onPress={onClose}>
        <ArrowLeft size={27} strokeWidth={2.3} color="#141719" />
      </Pressable>
      <Text accessibilityRole="header" style={styles.title}>{t('自定义')}</Text>
      <Pressable style={styles.intervals} accessibilityRole="button" onPress={() => setPresets(true)}>
        <Text style={styles.error}>{t('间歇训练')}</Text>
      </Pressable>
    </View>
    {presets && <BottomSheet onClose={() => setPresets(false)}>
      {close => <ScrollView contentContainerStyle={styles.card}>
        <Text style={styles.name} accessibilityRole="header">{t('间歇方案')}</Text>
        {INTERVAL_PRESETS.map(interval => <Pressable key={interval.work} style={styles.field} accessibilityRole="button"
          onPress={() => close(() => onStart(intervalSettings(machine, interval)))}>
          <Text style={styles.label}>{t('运动')} {formatTime(interval.work)}　{t('休息')} {formatTime(interval.rest)}　× {interval.rounds}</Text>
          <Text style={styles.subtitle}>{formatTime(intervalProgress(0, interval).total)}</Text>
        </Pressable>)}
      </ScrollView>}
    </BottomSheet>}
    <View style={styles.empty}>
      <Pressable accessibilityRole="button" onPress={open} style={styles.emptyAction}>
        <EmptyIcon /><Text style={styles.hint}>{t('创建你的第一个程序')}</Text>
      </Pressable>
    </View>
    <Pressable onPress={open} style={styles.add} accessibilityRole="button" accessibilityLabel={t('新建程序')}>
      <Plus size={35} color="#fff" strokeWidth={2.5} />
    </Pressable>
    {preview && <ProgramPreview onBack={() => setPreview(false)}/>}
  </View>
}

function ProgramPreview({ onBack }: { onBack: () => void }) {
  const { t } = useTranslation()
  const [levels, setLevels] = useState<number[]>([])
  const [level, setLevel] = useState(1)
  const intensity = ['初级', '中级', '高级']
  return <SportPreview title={t('新建程序')} onBack={onBack}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <View style={styles.card}>
          <View style={styles.field}>
            <Text style={styles.name}>{t('程序名称')}</Text>
            <TextInput accessibilityLabel={t('程序名称')} style={styles.input}
              placeholder={t('请输入程序名称')} placeholderTextColor="#999" returnKeyType="done"/>
          </View>
          <View style={styles.field}>
            <Text style={styles.label}>{t('时长')}</Text>
            <Text style={styles.hint}>{levels.length} {t('分钟')}</Text>
          </View>
        </View>
        <View style={styles.card}>
          <Text style={styles.name}>{t('训练分段')}</Text>
          <View style={styles.chart}>
            {[1, 2, 3, 4].map(i => <View style={styles.guide} key={i}/>)}
            <View style={styles.graph}>
              {levels.map((value, index) => <View key={index} style={[styles.bar,
                { height: value * 28, backgroundColor: ['#39c5ee', '#1ac8ad', '#ffa636'][value - 1] }]}/>)}
            </View>
          </View>
          <Text style={styles.label}>{t('训练强度')}</Text>
          <View style={styles.actions}>
            {intensity.map((label, i) => <Pressable key={label} accessibilityRole="radio"
              accessibilityState={{ checked: level === i + 1 }} style={[styles.segment, level === i + 1 && styles.highlight]}
              onPress={() => setLevel(i + 1)}>
              <Text style={level === i + 1 ? styles.primaryText : styles.label}>{t(label)}</Text>
            </Pressable>)}
          </View>
          <View style={styles.actions}>
            <Pressable accessibilityRole="button" accessibilityLabel={t('时长') + ' −1 ' + t('分钟')}
              style={styles.segment} disabled={!levels.length} onPress={() => setLevels(items => items.slice(0, -1))}>
              <Minus size={20} color={levels.length ? '#fc2638' : '#ccc'}/>
            </Pressable>
            <Text style={styles.label}>1 {t('分钟')}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={t('时长') + ' +1 ' + t('分钟')}
              style={styles.segment} onPress={() => setLevels(items => [...items, level])}>
              <Plus size={20} color="#fc2638"/>
            </Pressable>
          </View>
        </View>
        <Pressable accessibilityRole="button" style={styles.primary} disabled>
          <Text style={styles.primaryText}>{t('保存')}</Text>
        </Pressable>
      </ScrollView>
    </SportPreview>
}

// FitBest's work/rest intervals are distinct from FitShow's custom programmes.
export function IntervalEditor(props: Props) {
  const storageKey = programKey(currentUserId() ?? 'guest', props.machine)
  return <ProgramList key={storageKey} storageKey={storageKey} {...props} />
}

function ProgramList({ storageKey, machine, onClose, onStart }: Props & { storageKey: string }) {
  const { t } = useTranslation()
  const [items, setItems] = useState<Program[]>(() => {
    const saved = loadJSON<unknown>(storageKey, [])
    return Array.isArray(saved) ? saved.filter(isProgram) : []
  })
  const [draft, setDraft] = useState<Draft>()
  const [error, setError] = useState('')
  const editing = Boolean(draft)
  const interval = draft && draftInterval(draft)

  function edit(next?: Draft) {
    setDraft(next)
    setError('')
  }

  useEffect(() => {
    if (!editing) return
    const handler = BackHandler.addEventListener('hardwareBackPress', () => { edit(); return true })
    return () => handler.remove()
  }, [editing])

  function persist(next: Program[]) {
    saveJSON(storageKey, next)
    // saveJSON 遇到写入异常会静默返回，回读成功后再切换页面。
    if (JSON.stringify(loadJSON(storageKey, null)) !== JSON.stringify(next)) {
      Alert.alert(t('保存失败，请重试。'))
      return
    }
    setItems(next)
    edit()
  }

  function save() {
    if (!draft) return
    const name = draft.name.trim()
    if (!name) return setError(t('请输入程序名称'))
    if (!interval) return setError(t('运动秒数和轮数需为正整数，休息秒数可为 0，总时长不能超过 24 小时。'))
    const next: Program = { id: draft.id ?? randomUUID(), name, interval }
    persist(draft.id ? items.map(item => item.id === draft.id ? next : item) : [...items, next])
  }

  function confirmDelete(item: Program) {
    Alert.alert(t('删除程序'), t('确定删除「{{name}}」吗？', { name: item.name }), [
      { text: t('取消'), style: 'cancel' },
      { text: t('删除'), style: 'destructive', onPress: () => persist(items.filter(other => other.id !== item.id)) },
    ])
  }

  return <View style={styles.page}>
    <View style={styles.header}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('返回')} style={styles.back}
        onPress={() => draft ? edit() : onClose()}>
        <ArrowLeft size={27} strokeWidth={2.3} color="#141719" />
      </Pressable>
      <Text accessibilityRole="header" style={styles.title}>{t(!draft ? '自定义' : draft.id ? '编辑程序' : '新建程序')}</Text>
    </View>
    {draft ? <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
      <View style={styles.card}>
        {fields.map(([field, label]) => <View key={field} style={styles.field}>
          <Text style={styles.label}>{t(label)}</Text>
          <TextInput value={draft[field]} accessibilityLabel={t(label)} placeholder={field === 'name' ? t('请输入程序名称') : undefined}
            keyboardType={field === 'name' ? 'default' : 'number-pad'} placeholderTextColor="#959595"
            onChangeText={value => edit({ ...draft, [field]: field === 'name' ? value : value.normalize('NFKC') })}
            style={styles.input} />
        </View>)}
        <Text style={styles.subtitle}>{t('总时长')}　{interval ? formatTime(intervalProgress(0, interval).total) : '—'}</Text>
        {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      </View>
      <Pressable accessibilityRole="button" style={styles.primary} onPress={save}>
        <Text style={styles.primaryText}>{t('保存')}</Text>
      </Pressable>
    </ScrollView> : <>
      {items.length ? <ScrollView contentContainerStyle={styles.content}>
        {items.map(item => <View key={item.id} style={styles.card}>
          <Text style={styles.name}>{item.name}</Text>
          <Text style={styles.subtitle}>
            {t('运动')} {formatTime(item.interval.work)}　{t('休息')} {formatTime(item.interval.rest)}　× {item.interval.rounds}
          </Text>
          <Text style={styles.subtitle}>{t('总时长')}　{formatTime(intervalProgress(0, item.interval).total)}</Text>
          <View style={styles.actions}>
            <Pressable accessibilityRole="button" style={styles.textButton} onPress={() => edit(programDraft(item))}>
              <Text style={styles.label}>{t('编辑')}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" style={styles.textButton} onPress={() => confirmDelete(item)}>
              <Text style={styles.error}>{t('删除')}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" style={[styles.primary, styles.start]}
              onPress={() => onStart(intervalSettings(machine, item.interval))}>
              <Text style={styles.primaryText}>{t('开始运动')}</Text>
            </Pressable>
          </View>
        </View>)}
      </ScrollView> : <View style={styles.empty}>
        <Pressable style={styles.emptyAction} accessibilityRole="button" onPress={() => edit(programDraft())}>
          <EmptyIcon /><Text style={styles.hint}>{t('创建你的第一个程序')}</Text>
        </Pressable>
      </View>}
      <Pressable style={styles.add} accessibilityRole="button" accessibilityLabel={t('新建程序')}
        onPress={() => edit(programDraft())}>
        <Plus size={35} color="#fff" strokeWidth={2.5} />
      </Pressable>
    </>}
  </View>
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#f8f8f8' },
  header: { backgroundColor: '#fff', height: 56, justifyContent: 'center', alignItems: 'center' },
  back: { position: 'absolute', left: 5, width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
  intervals: { position: 'absolute', right: 14, maxWidth: '35%', minHeight: 44, justifyContent: 'center' },
  title: { color: '#111', fontSize: 18, fontWeight: '500' },
  empty: { flex: 1, alignItems: 'center' },
  emptyAction: { position: 'absolute', top: '25%', gap: 28, alignItems: 'center' },
  hint: { fontSize: 15, color: '#999' },
  chart: { marginVertical: 12, gap: 28 },
  guide: { height: StyleSheet.hairlineWidth, backgroundColor: '#dedee2' },
  graph: { ...StyleSheet.absoluteFill, flexDirection: 'row', alignItems: 'flex-end', overflow: 'hidden' },
  bar: { flex: 1, maxWidth: 25, borderRightWidth: StyleSheet.hairlineWidth, borderColor: '#fff' },
  segment: { flex: 1, justifyContent: 'center', alignItems: 'center', minHeight: 46, backgroundColor: '#f5f5f5', borderRadius: 10 },
  highlight: { backgroundColor: '#fc2638' },
  add: { position: 'absolute', right: 37, bottom: 35, width: 60, height: 60, borderRadius: 30, alignItems: 'center',
    justifyContent: 'center', backgroundColor: '#ff2635', elevation: 9, shadowOffset: { width: 0, height: 5 },
    shadowRadius: 12, shadowColor: '#000', shadowOpacity: 0.15 },
  content: { padding: 15, gap: 14, paddingBottom: 115 },
  card: { backgroundColor: '#fff', borderRadius: 16, padding: 18, gap: 12 },
  name: { color: '#141719', fontSize: 19, fontWeight: '700' },
  subtitle: { color: '#737373', fontSize: 14, fontVariant: ['tabular-nums'] },
  label: { fontSize: 15, color: '#141719', flexShrink: 1 },
  field: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomColor: '#ececec',
    borderBottomWidth: StyleSheet.hairlineWidth },
  input: { flex: 1, minHeight: 46, textAlign: 'right', color: '#141719', fontSize: 15 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  textButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  primary: { alignItems: 'center', justifyContent: 'center', minHeight: 46, backgroundColor: '#ff2635', borderRadius: 24 },
  primaryText: { fontSize: 16, fontWeight: '700', color: '#fff' },
  start: { flex: 1, marginLeft: 12 },
  error: { color: '#d32431', fontSize: 14 },
})
