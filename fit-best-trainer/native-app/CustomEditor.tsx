import { themedStyles, usePalette } from './appTheme'
import { readImperial } from './workoutPreferences'
import { useMemo, useRef, useState, type ComponentRef } from 'react'
import {
  Animated, KeyboardAvoidingView, Modal, PanResponder, Pressable, ScrollView,
  StyleSheet, Text, TextInput, View,
} from 'react-native'
import { useTranslation } from 'react-i18next'
import Clock from 'lucide-react-native/icons/clock-3'
import GripVertical from 'lucide-react-native/icons/grip-vertical'
import Pencil from 'lucide-react-native/icons/pencil-line'
import X from 'lucide-react-native/icons/x'
import {
  firstSegment, maxProgramSeconds, programProfiles, reorder, targetValue, totalSeconds,
  type CustomProgram, type ProgramProfile, type ProgramSegment,
} from './customProgram'
import ProgramStepEditor from './ProgramStepEditor'

const accent = '#fb2637'
const rowHeight = 64
const spacing = 12

function clock(seconds: number, hours = false) {
  const pad = (n: number) => String(n).padStart(2, '0')
  const prefix = hours ? Math.floor(seconds / 3600) + ':' : ''
  return prefix + pad(hours ? Math.floor(seconds / 60) % 60 : Math.floor(seconds / 60)) + ':' + pad(seconds % 60)
}

function StepRow({ profile, segment, imperial, index, onMenu, move }: {
  profile: ProgramProfile; segment: ProgramSegment; imperial: boolean; index: number
  onMenu: () => void; move: (by: number) => void
}) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  const [dragging, setDragging] = useState(false)
  const [dy] = useState(() => new Animated.Value(0))
  const handle = useMemo(() => {
    function reset() { dy.setValue(0); setDragging(false) }
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => setDragging(true),
      onPanResponderMove: (_, gesture) => dy.setValue(gesture.dy),
      onPanResponderRelease: (_, gesture) => {
        reset()
        move(Math.round(gesture.dy / (rowHeight + spacing)))
      },
      onPanResponderTerminate: reset,
    })
  }, [dy, move])

  return <Animated.View style={[styles.row, dragging && styles.dragging, { transform: [{ translateY: dy }] }]}>
    <View {...handle.panHandlers} style={styles.grip} accessible accessibilityRole="adjustable"
      accessibilityLabel={t('调整顺序') + ' ' + (index + 1)}
      accessibilityActions={[{ name: 'decrement', label: t('上移') }, { name: 'increment', label: t('下移') }]}
      onAccessibilityAction={e => move(e.nativeEvent.actionName === 'increment' ? 1 : -1)}>
      <GripVertical size={21} color={palette.muted} strokeWidth={2.3} />
    </View>
    <Pressable accessibilityRole="button" accessibilityLabel={t('编辑') + ' ' + (index + 1) + ' ' + t(segment.kind)}
      onPress={onMenu} style={styles.cells}>
      <Text style={[styles.cell, styles.kind]} numberOfLines={1} adjustsFontSizeToFit>{t(segment.kind)}</Text>
      <Text style={[styles.cell, styles.time]}>{clock(segment.seconds)}</Text>
      <Text style={[styles.cell, styles.primary, { color: profile.primary.unit === 'km/h' ? palette.accent : palette.dark ? '#5cd3ff' : '#00779e' }]}
        numberOfLines={1} adjustsFontSizeToFit>{targetValue(profile.primary, segment.primary, imperial, 2)}</Text>
      <Text style={[styles.cell, styles.secondary]} numberOfLines={1} adjustsFontSizeToFit>
        {targetValue(profile.secondary, segment.secondary, imperial, 2)}
      </Text>
      <View style={styles.pencil}><Pencil size={14} color={palette.muted} /></View>
    </Pressable>
  </Animated.View>
}

type Panel = { type: 'step'; index: number } | { type: 'menu'; index: number }
  | { type: 'name' } | { type: 'discard' }

function MenuAction({ label, onPress, color }: { label: string; onPress: () => void; color?: string }) {
  const styles = stylesFor(usePalette())
  return <Pressable accessibilityRole="button" style={styles.option} onPress={onPress}>
    <Text style={[styles.actionText, !!color && { color }]}>{label}</Text>
  </Pressable>
}

export function CustomEditor({ program, onClose, onSave }: {
  program: CustomProgram; onClose: () => void; onSave: (program: CustomProgram) => void
}) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  const profile = programProfiles[program.machine]
  const imperial = readImperial()
  const [segments, setSegments] = useState(program.segments)
  const [panel, setPanel] = useState<Panel>()
  const [name, setName] = useState(program.name)
  const [error, setError] = useState('')
  const list = useRef<ComponentRef<typeof ScrollView>>(null)
  const scrollToEnd = useRef(false)
  const total = totalSeconds(segments)
  const dismiss = () => setPanel(undefined)

  function back() {
    if (panel) return dismiss()
    if (JSON.stringify(segments) === JSON.stringify(program.segments) && name === program.name) onClose()
    else setPanel({ type: 'discard' })
  }

  function title() {
    if (!segments.length) {
      dismiss()
      setError('请先添加程序')
    } else setPanel({ type: 'name' })
  }

  function apply(next: ProgramSegment[], append = false) {
    dismiss()
    if (totalSeconds(next) > maxProgramSeconds) return setError('程序总时长不能超过 24 小时。')
    scrollToEnd.current = append
    setError('')
    setSegments(next)
  }

  function setStep(index: number, step: ProgramSegment) {
    const next = [...segments]
    next[index] = step
    apply(next, index === segments.length)
  }

  return <Modal visible transparent animationType="slide" onRequestClose={back}
    statusBarTranslucent navigationBarTranslucent>
    <KeyboardAvoidingView style={styles.fill} behavior="height">
      <Pressable style={styles.overlay} accessibilityLabel={t('取消')} onPress={back} />
      <View style={styles.sheet} accessibilityElementsHidden={!!panel}
        importantForAccessibility={panel ? 'no-hide-descendants' : 'auto'}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" style={styles.headerButton} onPress={back}>
            <Text style={styles.buttonText}>{t('取消')}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" style={styles.headerButton} onPress={title}>
            <Text style={[styles.buttonText, styles.blue]}>{t('保存')}</Text>
          </Pressable>
        </View>
        <View style={styles.duration}>
          <Clock size={25} color={palette.text} strokeWidth={2.3}/>
          <Text style={styles.total}>{clock(total, true)}</Text>
        </View>
        <Pressable style={styles.add} accessibilityRole="button" onPress={() => setPanel({ type: 'step', index: segments.length })}>
          <Text style={styles.addText}>{t('添加程序')}</Text>
        </Pressable>
        {!!error && <Text accessibilityRole="alert" style={styles.error}>{t(error)}</Text>}
        <View style={styles.columns}>
          <Text numberOfLines={2} adjustsFontSizeToFit style={[styles.head, styles.kind]}>{t('程序')}</Text>
          <Text numberOfLines={2} adjustsFontSizeToFit style={[styles.head, styles.time]}>{t('时间')}</Text>
          <Text numberOfLines={2} adjustsFontSizeToFit style={[styles.head, styles.primary]}>{t(profile.primary.label)}</Text>
          <Text numberOfLines={2} adjustsFontSizeToFit style={[styles.head, styles.secondary]}>{t(profile.secondary.label)}</Text>
        </View>
        <ScrollView style={styles.fill} contentContainerStyle={styles.rows} ref={list}
          onContentSizeChange={() => {
            if (scrollToEnd.current) list.current?.scrollToEnd({ animated: true })
            scrollToEnd.current = false
          }}>
          {segments.map((segment, index) => <StepRow key={index} profile={profile} segment={segment} imperial={imperial} index={index}
            onMenu={() => setPanel({ type: 'menu', index })}
            move={by => setSegments(items => reorder(items, index, Math.max(0, Math.min(items.length - 1, index + by))))} />)}
        </ScrollView>
      </View>
      {panel && <View style={styles.layer} accessibilityViewIsModal>
        <Pressable style={styles.overlay} onPress={dismiss} accessibilityLabel={t('关闭')}/>
        {panel.type === 'step' && <View style={styles.step}>
          <ProgramStepEditor profile={profile} initial={segments[panel.index] ?? firstSegment(profile)}
            onClose={dismiss} onDone={step => setStep(panel.index, step)} />
        </View>}
        {panel.type === 'menu' && <View style={styles.actions}>
          <View style={styles.group}>
            <MenuAction label={t('编辑')} onPress={() => setPanel({ type: 'step', index: panel.index })} />
            <MenuAction label={t('复制')} onPress={() => {
              const next = [...segments]
              next.splice(panel.index + 1, 0, { ...segments[panel.index] })
              apply(next)
            }} />
            <MenuAction label={t('删除')} color={palette.accent} onPress={() => apply(segments.filter((_, i) => i !== panel.index))} />
          </View>
          <View style={styles.group}><MenuAction label={t('取消')} onPress={dismiss} /></View>
        </View>}
        {panel.type === 'discard' && <View style={styles.confirm}>
          <Text style={styles.question}>{t('是否保存已编辑的内容')}</Text>
          <View style={styles.buttons}>
            <Pressable style={styles.pill} accessibilityRole="button" onPress={onClose}>
              <Text style={styles.buttonText}>{t('放弃')}</Text>
            </Pressable>
            <Pressable style={[styles.pill, styles.red]} accessibilityRole="button" onPress={title}>
              <Text style={styles.addText}>{t('保存')}</Text>
            </Pressable>
          </View>
        </View>}
        {panel.type === 'name' && <View style={styles.naming}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('关闭')} hitSlop={8} onPress={dismiss} style={styles.close}>
            <X color={palette.text} size={14} />
          </Pressable>
          <Text accessibilityRole="header" style={styles.nameTitle}>{t('标题命名')}</Text>
          <TextInput keyboardAppearance={palette.dark ? "dark" : "light"} value={name} autoFocus onChangeText={setName} accessibilityLabel={t('程序名称')}
            selectionColor={accent} returnKeyType="done" style={styles.input} />
          <Pressable accessibilityRole="button" disabled={!name.trim()} style={[styles.save, !name.trim() && styles.disabled]}
            onPress={() => onSave({ ...program, segments, name: name.trim() })}>
            <Text style={styles.addText}>{t('保存')}</Text>
          </Pressable>
        </View>}
      </View>}
    </KeyboardAvoidingView>
  </Modal>
}

export function ProgramChart({ segments, machine }: Pick<CustomProgram, 'segments' | 'machine'>) {
  const styles = stylesFor(usePalette())
  const { primary } = programProfiles[machine]
  return <View style={styles.chart}>
    {segments.map((s, i) => <View key={i} style={[styles.bar, {
      flex: s.seconds, height: (22 + 78 * s.primary / primary.max) + '%' as `${number}%`,
      backgroundColor: primary.unit === 'km/h' ? accent : '#00baff',
    }]} />)}
  </View>
}

const stylesFor = themedStyles(palette => StyleSheet.create({
  fill: { flex: 1 },
  overlay: { ...StyleSheet.absoluteFill, backgroundColor: '#0008' },
  sheet: { position: 'absolute', top: '12%', bottom: 0, left: 0, right: 0, backgroundColor: palette.card, borderTopLeftRadius: 12, borderTopRightRadius: 12, overflow: 'hidden' },
  header: { height: 73, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: palette.line },
  headerButton: { minHeight: 48, paddingHorizontal: 10, justifyContent: 'center' },
  buttonText: { fontSize: 17, color: palette.text },
  blue: { color: palette.dark ? '#7bbcff' : '#0066ce' },
  duration: { height: 98, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  total: { fontSize: 28, color: palette.text, fontWeight: '900', fontVariant: ['tabular-nums'] },
  add: { height: 63, marginHorizontal: 15, justifyContent: 'center', alignItems: 'center', backgroundColor: accent, borderRadius: 10 },
  addText: { color: '#fff', fontSize: 17, fontWeight: '500' },
  error: { color: palette.accent, textAlign: 'center', marginTop: 12, marginHorizontal: 16 },
  columns: { flexDirection: 'row', alignItems: 'center', height: 68, paddingLeft: 38, paddingRight: 30 },
  head: { fontSize: 12, textAlign: 'center', color: palette.text },
  kind: { flex: 1.15 }, time: { flex: .85 }, primary: { flex: .95 }, secondary: { flex: 1.05 },
  rows: { gap: spacing, paddingBottom: 48 },
  row: { height: rowHeight, flexDirection: 'row', alignItems: 'center', backgroundColor: palette.page },
  dragging: { zIndex: 1, elevation: 6, backgroundColor: palette.subtle },
  grip: { width: 38, paddingLeft: 5, height: rowHeight, justifyContent: 'center' },
  cells: { flex: 1, alignItems: 'center', flexDirection: 'row', height: rowHeight },
  cell: { fontSize: 14, textAlign: 'center', color: palette.text, fontVariant: ['tabular-nums'] },
  pencil: { width: 30, alignItems: 'center' },
  layer: { ...StyleSheet.absoluteFill, justifyContent: 'flex-end' },
  step: { height: '90%' },
  actions: { marginHorizontal: 23, marginBottom: 30, gap: 7 },
  group: { backgroundColor: palette.subtle, borderRadius: 12, overflow: 'hidden' },
  option: { height: 56, justifyContent: 'center', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, borderColor: palette.line },
  actionText: { fontSize: 20, color: palette.dark ? '#7bbcff' : '#0066ce' },
  confirm: { alignSelf: 'center', marginVertical: 'auto', width: '82%', paddingHorizontal: 36, paddingVertical: 16, borderRadius: 12, backgroundColor: palette.card },
  question: { color: palette.text, textAlign: 'center', fontSize: 17, marginTop: 20, marginBottom: 60 },
  buttons: { flexDirection: 'row', alignItems: 'center', gap: 15 },
  pill: { backgroundColor: palette.subtle, borderRadius: 23, flex: 1, minHeight: 45, justifyContent: 'center', alignItems: 'center' },
  red: { backgroundColor: accent },
  naming: { height: 420, maxHeight: '95%', backgroundColor: palette.page, paddingHorizontal: 15, paddingBottom: 40,
    borderTopLeftRadius: 12, borderTopRightRadius: 12, justifyContent: 'space-between' },
  close: { position: 'absolute', right: 20, top: 18, width: 30, height: 30, borderRadius: 15, backgroundColor: palette.subtle, alignItems: 'center', justifyContent: 'center' },
  nameTitle: { marginTop: 78, fontSize: 22, fontWeight: '700', color: palette.text, textAlign: 'center' },
  input: { backgroundColor: palette.card, height: 60, textAlign: 'center', color: palette.text, fontSize: 20, borderRadius: 7, paddingHorizontal: 10, marginBottom: 30 },
  save: { height: 60, borderRadius: 10, backgroundColor: accent, alignItems: 'center', justifyContent: 'center' },
  disabled: { backgroundColor: palette.line },
  chart: { height: 53, flexDirection: 'row', alignItems: 'flex-end', overflow: 'hidden' },
  bar: { borderRightWidth: StyleSheet.hairlineWidth, borderColor: palette.line, borderTopLeftRadius: 2, borderTopRightRadius: 2 },
}))
