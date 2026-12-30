import { themedStyles, usePalette } from './appTheme'
import { readImperial } from './workoutPreferences'
import { useMemo, useRef, useState, type ComponentRef } from 'react'
import { Animated, Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
  type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'
import { useTranslation } from 'react-i18next'
import ArrowLeft from 'lucide-react-native/icons/arrow-left'
import Watch from 'lucide-react-native/icons/watch'
import X from 'lucide-react-native/icons/x'
import Svg, { Circle, Path } from 'react-native-svg'
import { useDevices } from '../src/context/DeviceContext'
import type { MachineType } from '../src/types'
import { BottomSheet } from './BottomSheet'
import WorkoutMusic from './WorkoutMusic'
import { goalOptions, goalSettings, parseCustomGoal, type GoalKind } from './goalTarget'
import type { TrainingSettings } from './useMachineWorkout'

type Props = {
  machine: MachineType
  onClose: () => void
  onWatch: () => void
  onStart: (settings: TrainingSettings) => void
}

const accent = '#f92939'
const tabs = [
  { key: 'distance', title: '距离', unit: '公里' },
  { key: 'time', title: '时间', unit: '分钟' },
  { key: 'calories', title: '热量', unit: '千卡' },
] as const

function GoalWheel({ kind, options, selected, unit, step, onChange }: {
  kind: GoalKind; options: number[]; selected: number; unit: string; step: number; onChange: (value: number) => void
}) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const list = useRef<ComponentRef<typeof ScrollView>>(null)
  const [initial] = useState(() => ({ x: 0, y: options.indexOf(selected) * step }))
  const [offset] = useState(() => new Animated.Value(initial.y))

  function onScroll(event: NativeSyntheticEvent<NativeScrollEvent>) {
    const index = Math.round(event.nativeEvent.contentOffset.y / step)
    const next = options[Math.max(0, Math.min(index, options.length - 1))]
    if (next !== selected) onChange(next)
  }

  return <View style={{ height: step * 5 }}>
    <Animated.ScrollView ref={list} contentOffset={initial} style={styles.list}
      contentContainerStyle={{ paddingVertical: 2 * step }} showsVerticalScrollIndicator={false} bounces={false}
      snapToInterval={step} decelerationRate="fast" scrollEventThrottle={16}
      onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: offset } } }], { useNativeDriver: true, listener: onScroll })}>
      {options.map((value, index) => {
        const inputRange = [-2, -1, 0, 1, 2].map(delta => step * (index + delta))
        const scale = offset.interpolate({ inputRange, outputRange: [0.42, 0.59, 1, 0.59, 0.42], extrapolate: 'clamp' })
        const color = offset.interpolate({ inputRange, outputRange: [palette.line, palette.muted, palette.accent, palette.muted, palette.line], extrapolate: 'clamp' })
        const text = kind === 'distance' && Number.isInteger(value) ? value.toFixed(1) : String(value)
        return <Pressable key={value} accessibilityRole="button" accessibilityLabel={text + ' ' + unit}
          accessibilityState={{ selected: selected === value }} style={[styles.option, { height: step }]}
          onPress={() => {
            list.current?.scrollTo({ y: index * step, animated: false })
            onChange(value)
          }}>
          <Animated.Text numberOfLines={1} adjustsFontSizeToFit style={[styles.number, {
            fontSize: step * 0.76, color, transform: [{ scale }],
          }]}>{text}</Animated.Text>
        </Pressable>
      })}
    </Animated.ScrollView>
    <View style={styles.labels} pointerEvents="none">
      {kind === 'calories' && <View style={styles.fries}>
        <Svg width={26} height={30} viewBox="0 0 26 30">
          <Path fill="#ffb100" d="M4 15 1 6l3-1 2 5-1-8 3-.5 1.5 8L10 3h3l.5 7L15 1l3 .6-1 8L20 3l3 1-1 6 2-3 2 2-4 8Z" />
          <Path fill="#ff2945" d="M1 10q12 8 24 0l-4 19H5Z" />
          <Circle cx={13} cy={21} r={4} fill="#fff" />
        </Svg>
      </View>}
      <Text numberOfLines={1} adjustsFontSizeToFit style={styles.unit}>{unit}</Text>
    </View>
  </View>
}

function GoalWatch({ onWatch }: Pick<Props, 'onWatch'>) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  const { devices } = useDevices()
  return <Pressable onPress={onWatch} accessibilityRole="button" accessibilityLabel={t('心率设备')} style={styles.icon}>
    <Watch size={27} color={devices.heartRate.connected ? palette.accent : palette.muted} strokeWidth={1.35} />
  </Pressable>
}

function GoalActions({ music, start }: { music: () => void; start?: () => void }) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  return <View style={styles.actions}>
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !start }} disabled={!start} onPress={start}
      style={[styles.start, !start && styles.disabled]}><Text style={styles.startText}>{t('开始运动')}</Text></Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel={t('音乐')} onPress={music} style={styles.sound}>
      <Svg width={24} height={24} viewBox="0 0 24 24">
        <Path fill={palette.text} d="M6 4.5 20 2v15c0 3.5-6 4.5-6.4 1.6-.3-2.5 2.4-3.5 5-3.6V7L7.5 9v10c0 3.4-6 4.4-6.4 1.6-.3-2.5 2.5-3.5 4.9-3.6Z" />
      </Svg>
    </Pressable>
  </View>
}

export default function GoalSetup({ machine, onClose, onWatch, onStart }: Props) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  const imperial = readImperial()
  const options = useMemo(() => goalOptions(machine, imperial), [machine, imperial])
  const [values, setValues] = useState(options.defaults)
  const [extra, setExtra] = useState<Partial<typeof options.defaults>>({})
  const [selectionId, setSelectionId] = useState(0)
  const [tab, setTab] = useState<typeof tabs[number]>(tabs[0])
  const [step, setStep] = useState(0)
  const [music, setMusic] = useState(false)
  const [input, setInput] = useState<string>()
  const unit = tab.key === 'distance' && imperial ? t('英里') : t(tab.unit)
  const customValue = extra[tab.key]
  const wheelOptions = customValue === undefined ? options[tab.key]
    : [...options[tab.key], customValue].sort((a, b) => a - b)
  const custom = input === undefined ? undefined : parseCustomGoal(tab.key, input, imperial)
  const closeCustom = () => setInput(undefined)

  function startCustom(value: number) {
    if (!options[tab.key].includes(value)) {
      setExtra(prev => ({ ...prev, [tab.key]: value }))
    }
    const next = { ...values, [tab.key]: value }
    setValues(next)
    // Recenter even when manual input matches a preset or a previous custom value.
    setSelectionId(id => id + 1)
    onStart(goalSettings(tab.key, next, imperial))
  }

  return <View style={styles.page}>
    <View style={styles.header}>
      <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={t('返回')} style={styles.icon}>
        <ArrowLeft size={25} strokeWidth={2.3} color={palette.text} />
      </Pressable>
      <Text style={styles.heading} accessibilityRole="header">{t('设定目标')}</Text>
      <GoalWatch onWatch={onWatch} />
    </View>
    <View accessibilityRole="tablist" style={styles.tabs}>
      {tabs.map(item => <Pressable key={item.key} accessibilityRole="tab" accessibilityState={{ selected: item === tab }}
        onPress={() => setTab(item)} style={styles.tab}>
        <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.tabText, item === tab && styles.active]}>{t(item.title)}</Text>
        {item === tab && <View style={styles.indicator} />}
      </Pressable>)}
    </View>
    <View style={styles.wheel} onLayout={event => setStep(Math.min(80, Math.floor(event.nativeEvent.layout.height / 5)))}>
      {step > 0 && <GoalWheel key={tab.key + step + ':' + selectionId} kind={tab.key} options={wheelOptions} selected={values[tab.key]}
        unit={unit} step={step} onChange={value => setValues(prev => ({ ...prev, [tab.key]: value }))} />}
    </View>
    <Pressable accessibilityRole="button" style={styles.custom} onPress={() => setInput('')}>
      <Text style={styles.customLabel}>{t('自定义')}</Text>
    </Pressable>
    <GoalActions music={() => setMusic(true)} start={() => onStart(goalSettings(tab.key, values, imperial))} />
    {input !== undefined && !music && <BottomSheet avoidKeyboard onClose={closeCustom} style={styles.sheet}>{close =>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.form}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('关闭')} style={styles.dismiss} onPress={() => close()}>
            <X size={14} color={palette.text} />
          </Pressable>
          <Text style={styles.customTitle} accessibilityRole="header">{t('自定义目标')}</Text>
          <Text style={styles.helper}>{t('设定一个目标，我们将激励你到达终点。')}</Text>
          <TextInput keyboardAppearance={palette.dark ? "dark" : "light"} autoFocus style={styles.field} accessibilityLabel={t(tab.title) + ' ' + unit}
            keyboardType={tab.key === 'distance' ? 'decimal-pad' : 'number-pad'} selectionColor={accent}
            value={input} onChangeText={setInput} maxLength={9} selectTextOnFocus />
          <Text style={styles.customUnit}>{unit}</Text>
          <View style={styles.warning}>
            {!!input && !custom && <Text accessibilityLiveRegion="polite" style={styles.error}>
              {t(tab.key === 'distance' ? '请输入有效距离，最多三位小数' : '请输入有效的正整数')}
            </Text>}
          </View>
          <GoalActions music={() => { Keyboard.dismiss(); setMusic(true) }}
            start={custom ? () => { Keyboard.dismiss(); close(() => startCustom(custom)) } : undefined} />
        </ScrollView>
    }</BottomSheet>}
    <WorkoutMusic visible={music} onClose={() => setMusic(false)}/>
  </View>
}

const stylesFor = themedStyles(palette => StyleSheet.create({
  page: { flex: 1, backgroundColor: palette.card, paddingBottom: 36 },
  header: { height: 56, flexDirection: 'row', alignItems: 'center', paddingLeft: 5, paddingRight: 13 },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  heading: { flex: 1, textAlign: 'center', color: palette.text, fontWeight: '500', fontSize: 18, includeFontPadding: false },
  tabs: { height: 47, flexDirection: 'row', borderBottomWidth: 1, borderColor: palette.line },
  tab: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  tabText: { color: palette.muted, fontSize: 14, fontWeight: '700', includeFontPadding: false },
  active: { color: palette.text },
  indicator: { position: 'absolute', bottom: 0, backgroundColor: palette.text, width: 32, height: 3, borderRadius: 2 },
  wheel: { flex: 1, justifyContent: 'center' },
  list: { flex: 1 },
  option: { justifyContent: 'center', alignItems: 'center' },
  number: { fontWeight: '800', includeFontPadding: false, maxWidth: '56%' },
  labels: { ...StyleSheet.absoluteFill, justifyContent: 'center' },
  fries: { position: 'absolute', alignSelf: 'center', right: '78%' },
  unit: { position: 'absolute', left: '78%', right: 8, fontSize: 14, color: palette.muted, includeFontPadding: false },
  custom: { alignSelf: 'center', justifyContent: 'center', alignItems: 'center', minWidth: 155, minHeight: 40, marginBottom: 72,
    backgroundColor: palette.card, paddingHorizontal: 16, borderWidth: 1, borderColor: palette.line, borderRadius: 22 },
  customLabel: { color: palette.muted, fontSize: 14 },
  actions: { flexDirection: 'row', paddingHorizontal: 15, gap: 5, minHeight: 60 },
  start: { flex: 1, backgroundColor: accent, justifyContent: 'center', alignItems: 'center', borderRadius: 10 },
  startText: { fontSize: 16, color: '#fff', fontWeight: '500' },
  disabled: { backgroundColor: palette.line },
  sound: { alignItems: 'center', justifyContent: 'center', width: 60, minHeight: 60, borderRadius: 10,
    borderColor: palette.line, borderWidth: StyleSheet.hairlineWidth },
  sheet: { height: '92%', backgroundColor: palette.page },
  form: { paddingTop: 54, paddingBottom: 28 },
  dismiss: { position: 'absolute', top: 18, right: 20, height: 30, width: 30, alignItems: 'center', justifyContent: 'center',
    borderRadius: 15, backgroundColor: palette.subtle },
  customTitle: { fontSize: 21, color: palette.text, fontWeight: '800', textAlign: 'center' },
  helper: { color: palette.muted, fontSize: 14, marginTop: 24, marginHorizontal: 15, textAlign: 'center' },
  field: { color: palette.text, height: 60, marginTop: 44, marginHorizontal: 15, fontSize: 30, fontWeight: '600',
    backgroundColor: palette.card, textAlign: 'center', borderRadius: 6, paddingVertical: 0 },
  customUnit: { textAlign: 'center', marginTop: 22, color: palette.text, fontSize: 15 },
  warning: { minHeight: 50, justifyContent: 'center', paddingHorizontal: 15 },
  error: { color: palette.accent, textAlign: 'center', fontSize: 13 },
}))
