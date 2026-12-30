import { themedStyles, usePalette } from './appTheme'
import { useEffect, useState } from 'react'
import { Alert, BackHandler, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { randomUUID } from 'expo-crypto'
import { useTranslation } from 'react-i18next'
import ArrowLeft from 'lucide-react-native/icons/arrow-left'
import Plus from 'lucide-react-native/icons/plus'
import Ellipsis from 'lucide-react-native/icons/ellipsis'
import Play from 'lucide-react-native/icons/play'
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import type { MachineType } from '../src/types'
import { currentUserId } from '../src/utils/auth'
import { formatTime } from '../src/utils/format'
import { loadJSON, saveJSON } from '../src/utils/storage'
import { INTERVAL_PRESETS, intervalProgress } from '../src/utils/trainingGoals'
import { BottomSheet } from './BottomSheet'
import { draftInterval, intervalSettings, isProgram, programDraft, programKey, type Draft, type Program } from './intervalPrograms'
import type { TrainingSettings } from './useMachineWorkout'
import { DetailHeader } from './DetailUI'
import { customProgramKey, loadPrograms, programSettings, savePrograms,
  totalSeconds, type CustomProgram } from './customProgram'
import { CustomEditor, ProgramChart } from './CustomEditor'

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

export default function CustomIntervals(props: Props) {
  const storageKey = customProgramKey(currentUserId() ?? 'guest', props.machine)
  return <CustomPrograms key={storageKey} storageKey={storageKey} {...props} />
}

function CustomPrograms({ machine, onClose, onStart, storageKey }: Props & { storageKey: string }) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  const [programs, setPrograms] = useState(() => loadPrograms(storageKey, machine))
  const [editing, setEditing] = useState<CustomProgram>()
  const [selected, setSelected] = useState<CustomProgram>()
  const [presets, setPresets] = useState(false)
  const edit = (item?: CustomProgram) => setEditing(item ?? { id: randomUUID(), name: '', machine, segments: [] })

  function persist(next: CustomProgram[]) {
    if (!savePrograms(storageKey, machine, next)) {
      Alert.alert(t('保存失败，请重试。'))
      return
    }
    setPrograms(next)
    setEditing(undefined)
  }

  function save(program: CustomProgram) {
    persist(programs.some(item => item.id === program.id)
      ? programs.map(item => item.id === program.id ? program : item)
      : [program, ...programs])
  }

  function remove(item: CustomProgram) {
    Alert.alert(t('删除程序'), t('确定删除「{{name}}」吗？', { name: item.name }), [
      { text: t('取消'), style: 'cancel' },
      { text: t('删除'), style: 'destructive', onPress: () => persist(programs.filter(p => p.id !== item.id)) },
    ])
  }

  return <View style={styles.page}>
    <DetailHeader dark={palette.dark} title={t('自定义')} onBack={onClose} />
    {programs.length === 0 ? <View style={styles.empty}>
      <Pressable accessibilityRole="button" onPress={() => edit()} style={styles.emptyAction}>
        <EmptyIcon /><Text style={styles.hint}>{t('创建你的第一个程序')}</Text>
      </Pressable>
    </View> : <ScrollView contentContainerStyle={styles.content}>
      {programs.map(item => <View style={styles.card} key={item.id}>
        <View style={styles.row}>
          <Pressable accessibilityRole="button" style={styles.summary} onPress={() => edit(item)}>
            <Text numberOfLines={1} style={styles.name}>{item.name}</Text>
            <Text style={styles.subtitle}>{formatTime(totalSeconds(item.segments))}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={t('更多')} style={styles.textButton}
            onPress={() => setSelected(item)}><Ellipsis color={palette.text} size={24}/></Pressable>
        </View>
        <View style={styles.row}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('编辑程序')} style={styles.summary}
            onPress={() => edit(item)}><ProgramChart segments={item.segments} machine={machine} /></Pressable>
          <Pressable accessibilityRole="button" style={styles.play} accessibilityLabel={t('开始运动') + ' ' + item.name}
            onPress={() => onStart(programSettings(item))}><Play color="white" fill="white" size={20}/></Pressable>
        </View>
      </View>)}
    </ScrollView>}
    <Pressable onPress={() => edit()} onLongPress={() => setPresets(true)} accessibilityHint={t('间歇训练')}
      style={styles.add} accessibilityRole="button" accessibilityLabel={t('新建程序')}>
      <Plus size={35} color="#fff" strokeWidth={2.5} />
    </Pressable>
    {editing && <CustomEditor program={editing} onClose={() => setEditing(undefined)} onSave={save} />}
    {selected && <BottomSheet style={{ backgroundColor: palette.card }} onClose={() => setSelected(undefined)}>
      {close => <View style={styles.card}>
        <Pressable accessibilityRole="button" style={styles.textButton} onPress={() => close(() => edit(selected))}>
          <Text style={styles.label}>{t('编辑')}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" style={styles.textButton} onPress={() => close(() => remove(selected))}>
          <Text style={styles.error}>{t('删除')}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" style={styles.textButton} onPress={() => close()}>
          <Text style={styles.label}>{t('取消')}</Text>
        </Pressable>
      </View>}
    </BottomSheet>}
    {presets && <BottomSheet style={{ backgroundColor: palette.card }} onClose={() => setPresets(false)}>
      {close => <ScrollView contentContainerStyle={styles.card}>
        <Text style={styles.name} accessibilityRole="header">{t('间歇方案')}</Text>
        {INTERVAL_PRESETS.map(interval => <Pressable key={interval.work} style={styles.field} accessibilityRole="button"
          onPress={() => close(() => onStart(intervalSettings(machine, interval)))}>
          <Text style={styles.label}>{t('运动')} {formatTime(interval.work)}　{t('休息')} {formatTime(interval.rest)}　× {interval.rounds}</Text>
          <Text style={styles.subtitle}>{formatTime(intervalProgress(0, interval).total)}</Text>
        </Pressable>)}
      </ScrollView>}
    </BottomSheet>}
  </View>
}

// FitBest's work/rest intervals are distinct from FitShow's custom programmes.
export function IntervalEditor(props: Props) {
  const storageKey = programKey(currentUserId() ?? 'guest', props.machine)
  return <ProgramList key={storageKey} storageKey={storageKey} {...props} />
}

function ProgramList({ storageKey, machine, onClose, onStart }: Props & { storageKey: string }) {
  const palette = usePalette()
  const styles = stylesFor(palette)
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
    if (!name) return setError('请输入程序名称')
    if (!interval) return setError('运动秒数和轮数需为正整数，休息秒数可为 0，总时长不能超过 24 小时。')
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
        <ArrowLeft size={27} strokeWidth={2.3} color={palette.text} />
      </Pressable>
      <Text accessibilityRole="header" style={styles.title}>{t(!draft ? '自定义' : draft.id ? '编辑程序' : '新建程序')}</Text>
    </View>
    {draft ? <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
      <View style={styles.card}>
        {fields.map(([field, label]) => <View key={field} style={styles.field}>
          <Text style={styles.label}>{t(label)}</Text>
          <TextInput keyboardAppearance={palette.dark ? "dark" : "light"} value={draft[field]} accessibilityLabel={t(label)} placeholder={field === 'name' ? t('请输入程序名称') : undefined}
            keyboardType={field === 'name' ? 'default' : 'number-pad'} placeholderTextColor={palette.muted}
            onChangeText={value => edit({ ...draft, [field]: field === 'name' ? value : value.normalize('NFKC') })}
            style={styles.input} />
        </View>)}
        <Text style={styles.subtitle}>{t('总时长')}　{interval ? formatTime(intervalProgress(0, interval).total) : '—'}</Text>
        {!!error && <Text accessibilityRole="alert" style={styles.error}>{t(error)}</Text>}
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

const stylesFor = themedStyles(palette => StyleSheet.create({
  page: { flex: 1, backgroundColor: palette.page },
  header: { backgroundColor: palette.card, height: 56, justifyContent: 'center', alignItems: 'center' },
  back: { position: 'absolute', left: 5, width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
  title: { color: palette.text, fontSize: 18, fontWeight: '500' },
  empty: { flex: 1, alignItems: 'center' },
  emptyAction: { position: 'absolute', top: '25%', gap: 28, alignItems: 'center' },
  hint: { fontSize: 15, color: palette.muted },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  summary: { flex: 1, gap: 6 },
  play: { width: 44, height: 44, paddingLeft: 2, borderRadius: 22, backgroundColor: '#ff2635', alignItems: 'center', justifyContent: 'center' },
  add: { position: 'absolute', right: 37, bottom: 35, width: 60, height: 60, borderRadius: 30, alignItems: 'center',
    justifyContent: 'center', backgroundColor: '#ff2635', elevation: 9, shadowOffset: { width: 0, height: 5 },
    shadowRadius: 12, shadowColor: '#000', shadowOpacity: 0.15 },
  content: { padding: 15, gap: 14, paddingBottom: 115 },
  card: { backgroundColor: palette.card, borderRadius: 16, padding: 18, gap: 12 },
  name: { color: palette.text, fontSize: 19, fontWeight: '700' },
  subtitle: { color: palette.muted, fontSize: 14, fontVariant: ['tabular-nums'] },
  label: { fontSize: 15, color: palette.text, flexShrink: 1 },
  field: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomColor: palette.line,
    borderBottomWidth: StyleSheet.hairlineWidth },
  input: { flex: 1, minHeight: 46, textAlign: 'right', color: palette.text, fontSize: 15 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  textButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  primary: { alignItems: 'center', justifyContent: 'center', minHeight: 46, backgroundColor: '#ff2635', borderRadius: 24 },
  primaryText: { fontSize: 16, fontWeight: '700', color: '#fff' },
  start: { flex: 1, marginLeft: 12 },
  error: { color: palette.accent, fontSize: 14 },
}))
