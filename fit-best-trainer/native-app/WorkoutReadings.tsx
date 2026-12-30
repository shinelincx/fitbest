import { memo, useCallback, useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { useTranslation } from 'react-i18next'
import { workoutColors } from './workoutColors'
import WorkoutNumber from './WorkoutNumber'
import Svg, { Path } from 'react-native-svg'
import HeartPulse from 'lucide-react-native/icons/heart-pulse'
import Timer from 'lucide-react-native/icons/timer'
import Route from 'lucide-react-native/icons/route'
import Gauge from 'lucide-react-native/icons/gauge'
import Flame from 'lucide-react-native/icons/flame'
import Footprints from 'lucide-react-native/icons/footprints'
import Waves from 'lucide-react-native/icons/waves'
import Mountain from 'lucide-react-native/icons/mountain'
import Zap from 'lucide-react-native/icons/zap'
import Check from 'lucide-react-native/icons/check'
import X from 'lucide-react-native/icons/x'
import type { MachineType } from '../src/types'
import type { useMachineWorkout } from './useMachineWorkout'
import { workoutReadings, type Reading } from './workoutReadingValues'
import { readingCount, selectedReadings, toggleReading } from './readingSelection'

type Props = {
  machine: MachineType
  workout: ReturnType<typeof useMachineWorkout>
  target?: string
  imperial: boolean
  selection: readonly string[]
}

const blue = '#347fff'
const green = '#24cea1'
const accent = workoutColors.accent
const icons: Record<string, [typeof Gauge, string]> = {
  time: [Timer, blue], distance: [Route, green], calories: [Flame, '#ff3939'],
  pace: [Timer, green], averagePace: [Timer, blue], steps: [Footprints, blue],
  strokes: [Waves, blue], cadence: [Waves, '#f8bc34'], averageCadence: [Footprints, green],
  heart: [HeartPulse, '#ff3939'], resistance: [Zap, blue], power: [Zap, '#f8bc34'],
  incline: [Mountain, green], floors: [Mountain, blue], strides: [Footprints, blue],
}

function useReadings({ machine, workout, target, imperial, selection }: Props, pinned = selection) {
  const { elapsed, metrics, liveHeartRate } = workout
  const readings = useMemo(() => workoutReadings(machine, { elapsed, metrics, liveHeartRate }, imperial, pinned),
    [machine, elapsed, metrics, liveHeartRate, imperial, pinned])
  return { readings, keys: selectedReadings(machine, !!target, selection, readings) }
}

type Display = Pick<Reading, 'label' | 'unit' | 'value'>

const Caption = memo(function Caption({ label, unit, size, scenic }: Pick<Reading, 'label' | 'unit'> & { size: number; scenic?: boolean }) {
  const { t } = useTranslation()
  return <Text style={[styles.caption, scenic && styles.overlay, { fontSize: size }]} adjustsFontSizeToFit numberOfLines={1}>
    {t(label)}{unit ? '(' + t(unit) + ')' : ''}
  </Text>
})

const Metric = memo(function Metric({ label, unit, value, size, index, onPick, scenic }: Display & {
  scenic?: boolean; size: number; index: number; onPick: (index: number) => void
}) {
  return <Pressable accessibilityRole="button" onPress={() => onPick(index)}
    style={({ pressed }) => [styles.stat, pressed && styles.pressed]}>
    <WorkoutNumber style={[styles.value, scenic && styles.overlay, { fontSize: size, lineHeight: Math.ceil(size) }]}
      adjustsFontSizeToFit numberOfLines={1}>{value}</WorkoutNumber>
    <Caption scenic={scenic} label={label} unit={unit} size={Math.min(19, Math.max(11, size * .49))}/>
  </Pressable>
})

const HeartRing = memo(function HeartRing({ heart, ring }: { heart: string; ring: number }) {
  return <View style={[styles.hrm, { width: ring, height: ring }]}>
    <Svg width="100%" height="100%" viewBox="0 0 60 60" style={StyleSheet.absoluteFill}>
      <Path d="M11 49 A27 27 0 1 1 49 49" fill="none" stroke={heart === '—' ? '#a5a5a5' : '#ff4752'}
        strokeWidth={3.5} strokeLinecap="round"/>
    </Svg>
    {heart === '—' ? <HeartPulse color="#d7d7d7" size={ring * .34}/> :
      <WorkoutNumber style={[styles.value, { fontSize: ring * .36 }]}>{heart}</WorkoutNumber>}
    <Text style={{ color: '#bdbdbd', fontSize: ring * .19 }}>HRM</Text>
  </View>
})

export default function WorkoutReadings(props: Props & { scenic?: boolean; onPick: (index: number) => void }) {
  const { width, height } = useWindowDimensions()
  const size = Math.min(50, width * .032, height * .07)
  const ring = Math.min(90, width * .085, height * .18)
  const { readings, keys } = useReadings(props)
  const heart = readings.find(({ key }) => key === 'heart')!.value
  return <View style={[styles.bar, props.scenic && { paddingHorizontal: ring + 8, paddingRight: ring + 8 }]}>
    {keys.map((key, index) => {
      const { label, unit, value } = readings.find(r => r.key === key)!
      return <Metric scenic={props.scenic} key={key} label={label} unit={unit} value={value} index={index} size={size} onPick={props.onPick}/>
    })}
    {props.scenic ? <View style={{ position: 'absolute', right: 4, top: 0, bottom: 0, justifyContent: 'center' }}>
      <HeartRing heart={heart} ring={ring}/>
    </View> : <HeartRing heart={heart} ring={ring}/>}
  </View>
}

const Tile = memo(function Tile({ name, label, unit, value, scale, order, full, toggle, portrait }: Display & {
  name: string; scale: number; order: number; full: boolean; toggle: (key: string) => void; portrait: boolean
}) {
  const [Icon, color] = icons[name] ?? [Gauge, green]
  const selected = order > 0
  const disabled = full && !selected
  return <View style={[styles.cell, portrait && styles.portrait]}>
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: selected, disabled }}
      disabled={disabled} onPress={() => toggle(name)}
      style={({ pressed }) => [styles.tile, { height: Math.max(64, scale * 70) }, selected && styles.selected, pressed && styles.pressed]}>
      <View style={[styles.marker, { backgroundColor: color, width: scale * 17, height: scale * 17 }]}>
        <Icon color="#fff" size={scale * 12} strokeWidth={2.5}/>
      </View>
      {selected && <Text style={[styles.order, { width: 27 * scale, lineHeight: 19 * scale, fontSize: 12 * scale }]}>{order}</Text>}
      <WorkoutNumber style={[styles.value, { fontSize: scale * 24, maxWidth: '70%' }]} adjustsFontSizeToFit numberOfLines={1}>
        {value}
      </WorkoutNumber>
      <Caption label={label} unit={unit} size={Math.max(10, scale * 12)}/>
    </Pressable>
  </View>
})

export function ReadingPicker(props: Props & { onChoose: (keys: string[]) => void; onClose: () => void }) {
  const { t } = useTranslation()
  const { height, width } = useWindowDimensions()
  const portrait = width < height
  const scale = Math.max(.8, Math.min(1.65, width / (portrait ? 375 : 750), height / 332))
  // Freeze the grid while editing. A temporary BLE gap must not move a cell under a finger.
  const [options] = useState(() => workoutReadings(props.machine, props.workout, props.imperial, props.selection).map(item => item.key))
  const { readings, keys } = useReadings(props, options)
  const [draft, setDraft] = useState(() => [...keys])
  const toggle = useCallback((key: string) => setDraft(previous => toggleReading(previous, key)), [])
  const full = draft.length === readingCount
  return <View style={styles.picker} accessibilityViewIsModal>
    <View style={[styles.header, { height: Math.max(48, 65 * scale) }]}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('取消')} onPress={props.onClose} style={styles.action}>
        <View style={[styles.round, { width: scale * 34, height: scale * 34 }]}><X size={19 * scale} color="white"/></View>
      </Pressable>
      <Text style={[styles.title, { fontSize: 16 * scale }]} numberOfLines={1} adjustsFontSizeToFit>
        {t('点击图标来改变数据')}  {draft.length}/{readingCount}
      </Text>
      <Pressable accessibilityRole="button" accessibilityLabel={t('确定')} accessibilityState={{ disabled: !full }}
        disabled={!full} onPress={() => props.onChoose(draft)} style={styles.action}>
        <View style={[styles.round, { width: scale * 34, height: scale * 34 }, full && styles.done]}>
          <Check size={20 * scale} color={full ? '#fff' : '#80858d'}/>
        </View>
      </Pressable>
    </View>
    <ScrollView contentContainerStyle={[styles.grid, portrait && styles.portraitGrid]} showsVerticalScrollIndicator={false}>
      {readings.filter(item => options.includes(item.key)).map(({ key, label, unit, value }) =>
        <Tile key={key} name={key} label={label} value={value} unit={unit}
        order={draft.indexOf(key) + 1} full={full} toggle={toggle} scale={scale} portrait={portrait}/>)}
    </ScrollView>
  </View>
}

const styles = StyleSheet.create({
  overlay: { color: '#fff', textShadowColor: '#061829a6', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 4 },
  bar: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingRight: '2%' },
  stat: { flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2, gap: 2 },
  value: { color: '#fff', fontWeight: '800',
    includeFontPadding: false, fontVariant: ['tabular-nums'], maxWidth: '100%' },
  caption: { color: '#e0e0e5', fontWeight: '400', maxWidth: '96%', includeFontPadding: false },
  hrm: { alignItems: 'center', justifyContent: 'center' },
  picker: { flex: 1, backgroundColor: workoutColors.panel },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: '4%' },
  title: { flex: 1, textAlign: 'center', color: '#fff', paddingHorizontal: 6 },
  action: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  round: { backgroundColor: workoutColors.divider, borderRadius: 40, alignItems: 'center', justifyContent: 'center' },
  done: { backgroundColor: accent },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: '9%', paddingBottom: 12, rowGap: 12 },
  portraitGrid: { paddingHorizontal: '5%' },
  cell: { width: '25%', paddingHorizontal: '1%' },
  portrait: { width: '50%', paddingHorizontal: '2%' },
  tile: { borderWidth: 2, borderColor: workoutColors.button, borderRadius: 7, backgroundColor: workoutColors.button, alignItems: 'center',
    justifyContent: 'center', gap: 4, paddingTop: 9, overflow: 'hidden' },
  selected: { borderColor: accent },
  order: { position: 'absolute', right: 0, top: 0, color: '#fff', backgroundColor: accent, borderBottomLeftRadius: 14,
    textAlign: 'center', fontWeight: '700', includeFontPadding: false },
  marker: { position: 'absolute', left: '5%', top: '9%', alignItems: 'center', justifyContent: 'center', borderRadius: 25 },
  pressed: { opacity: .65 },
})
