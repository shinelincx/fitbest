import { Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { useTranslation } from 'react-i18next'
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
import X from 'lucide-react-native/icons/x'
import type { MachineType } from '../src/types'
import type { useMachineWorkout } from './useMachineWorkout'
import { defaultReadings, workoutReadings, type Reading } from './workoutReadingValues'

type Props = {
  machine: MachineType
  workout: ReturnType<typeof useMachineWorkout>
  target?: string
  imperial: boolean
}

const blue = '#347fff'
const green = '#24cea1'
const icons: Record<string, [typeof Gauge, string]> = {
  time: [Timer, blue], distance: [Route, green], calories: [Flame, '#ff3939'],
  pace: [Timer, green], averagePace: [Timer, blue], steps: [Footprints, blue],
  strokes: [Waves, blue], cadence: [Waves, '#f8bc34'], averageCadence: [Footprints, green],
  heart: [HeartPulse, '#ff3939'], resistance: [Zap, blue], power: [Zap, '#f8bc34'],
  incline: [Mountain, green], floors: [Mountain, blue], strides: [Footprints, blue],
}

function Caption({ reading, size }: { reading: Reading; size: number }) {
  const { t } = useTranslation()
  const { label, unit } = reading
  return <Text style={[styles.caption, { fontSize: size }]} adjustsFontSizeToFit numberOfLines={1}>
    {t(label)}{unit ? '(' + t(unit) + ')' : ''}
  </Text>
}

export default function WorkoutReadings({ machine, workout, target, imperial, selection, onPick }: Props & {
  selection: readonly string[]; onPick: (index: number) => void
}) {
  const { width, height } = useWindowDimensions()
  const size = Math.min(40, width * .044, height * .1)
  const ring = Math.min(80, width * .095, height * .2)
  const readings = workoutReadings(machine, workout, imperial)
  const heart = readings.find(({ key }) => key === 'heart')!.value
  return <View style={styles.bar}>
    {defaultReadings(machine, !!target).map((key, index) => {
      const item = readings.find(r => r.key === selection[index]) ?? readings.find(r => r.key === key)!
      return <Pressable key={index} accessibilityRole="button" onPress={() => onPick(index)}
        style={({ pressed }) => [styles.stat, pressed && styles.pressed]}>
        <Text style={[styles.value, { fontSize: size }]} adjustsFontSizeToFit numberOfLines={1}>{item.value}</Text>
        <Caption reading={item} size={Math.min(16, Math.max(10, size * .44))}/>
      </Pressable>
    })}
    <View style={[styles.hrm, { width: ring, height: ring }]}>
      <Svg width="100%" height="100%" viewBox="0 0 60 60" style={StyleSheet.absoluteFill}>
        <Path d="M11 49 A27 27 0 1 1 49 49" fill="none" stroke={heart === '—' ? '#a5a5a5' : '#ff4752'}
          strokeWidth={3.5} strokeLinecap="round"/>
      </Svg>
      {heart === '—' ? <HeartPulse color="#d7d7d7" size={ring * .34}/> :
        <Text style={[styles.value, { fontSize: ring * .36 }]}>{heart}</Text>}
      <Text style={{ color: '#bdbdbd', fontSize: ring * .19 }}>HRM</Text>
    </View>
  </View>
}

export function ReadingPicker({ machine, workout, imperial, onChoose, onClose }: Props & {
  onChoose: (key: string) => void; onClose: () => void
}) {
  const { t } = useTranslation()
  const { height, width } = useWindowDimensions()
  const scale = Math.min(1.9, Math.max(.75, width / 540), Math.max(1, height / 260))
  const readings = workoutReadings(machine, workout, imperial)
  return <View style={styles.picker} accessibilityViewIsModal>
    <View style={[styles.header, { height: Math.max(44, height * .18) }]}>
      <Text style={{ color: '#eee', fontSize: 16 * scale }}>{t('点击图标来改变数据')}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={t('关闭')} onPress={onClose} style={styles.close}>
        <View style={styles.round}><X size={14} color="white"/></View>
      </Pressable>
    </View>
    <ScrollView contentContainerStyle={styles.grid} showsVerticalScrollIndicator={false}>
      {readings.map(item => {
        const [Icon, color] = icons[item.key] ?? [Gauge, green]
        return <View key={item.key} style={styles.cell}>
          <Pressable accessibilityRole="button" onPress={() => onChoose(item.key)}
            style={({ pressed }) => [styles.tile, { height: Math.max(56, height * .204) }, pressed && styles.pressed]}>
            <View style={[styles.marker, { backgroundColor: color, width: scale * 14, height: scale * 14 }]}>
              <Icon color="#fff" size={scale * 10} strokeWidth={2.5}/>
            </View>
            <Text style={[styles.value, { fontSize: scale * 19, maxWidth: '66%' }]} adjustsFontSizeToFit numberOfLines={1}>{item.value}</Text>
            <Caption reading={item} size={Math.max(10, scale * 9)}/>
          </Pressable>
        </View>
      })}
    </ScrollView>
  </View>
}

const styles = StyleSheet.create({
  bar: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingRight: '2%' },
  stat: { flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2, gap: 5 },
  value: { color: '#fff', fontWeight: '700', fontFamily: Platform.OS === 'android' ? 'sans-serif-condensed' : undefined,
    includeFontPadding: false, fontVariant: ['tabular-nums'], maxWidth: '100%' },
  caption: { color: '#c1c1c1', maxWidth: '100%', includeFontPadding: false },
  hrm: { alignItems: 'center', justifyContent: 'center' },
  picker: { flex: 1, backgroundColor: '#1a1a1a' },
  header: { alignItems: 'center', justifyContent: 'center' },
  close: { position: 'absolute', right: 4, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  round: { backgroundColor: '#34393f', borderRadius: 15, width: 25, height: 25, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: '9%', paddingBottom: 12, rowGap: 12 },
  cell: { width: '25%', paddingHorizontal: '1%' },
  tile: { borderRadius: 7, backgroundColor: '#32373e', alignItems: 'center', justifyContent: 'center', gap: 5 },
  marker: { position: 'absolute', left: '6%', top: '11%', alignItems: 'center', justifyContent: 'center', borderRadius: 25 },
  pressed: { opacity: .65 },
})
