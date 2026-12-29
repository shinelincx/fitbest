import { powerReading } from './powerTarget'
import { memo, useMemo, type ComponentProps } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'
import HeartPulse from 'lucide-react-native/icons/heart-pulse'
import { programProgress, programTargetText } from './customProgram'
import { formatTime } from '../src/utils/format'
import { selectedReadings } from './readingSelection'
import { workoutReadings, type Reading } from './workoutReadingValues'
import type WorkoutTrackView from './WorkoutTrackView'
import WorkoutNumber from './WorkoutNumber'

type Props = ComponentProps<typeof WorkoutTrackView> & {
  selection: readonly string[]
  onPick: (index: number) => void
  onControl: () => void
}

function Goal({ workout, settings, imperial }: Pick<Props, 'workout' | 'settings' | 'imperial'>) {
  const { t } = useTranslation()
  const { goal, elapsed, interval, metrics } = workout
  const percent = Number.isFinite(goal.progress) ? Math.max(0, Math.min(100, goal.progress)) : 0
  let value: string
  if (settings.powerWatts) {
    const reading = powerReading(settings.powerWatts, metrics.power, settings.seconds, elapsed)
    return <>
      <WorkoutNumber style={[styles.amount, { fontSize: 26 }]}>{reading.clock}</WorkoutNumber>
      <View style={styles.progress}><View style={[styles.fill, { width: `${percent}%`, backgroundColor: reading.color }]}/></View>
      <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.goal, { maxWidth: '43%' }]}>
        {t('目标')} {settings.powerWatts} W　<Text style={[styles.amount, { color: reading.color }]}>
          {reading.amount} W · {t(reading.label)}
        </Text>
      </Text>
    </>
  } else if (settings.mode === 'time' && settings.program) {
    const step = programProgress(settings.program, elapsed)
    value = (step.index + 1) + ' / ' + step.count + '  '
      + programTargetText(settings.program.machine, step.segment, imperial, t) + ' ' + formatTime(step.remaining)
  } else if (settings.mode === 'interval') {
    value = interval.round + ' / ' + settings.interval.rounds + '  '
      + t(interval.phase === 'work' ? '运动' : '休息') + ' ' + formatTime(interval.remain)
  } else if (settings.mode === 'distance') {
    const divisor = imperial ? 1609.344 : 1000
    const actual = metrics.distance === undefined ? '—' : (metrics.distance / divisor).toFixed(2)
    value = actual + ' / ' + Number((settings.distance / divisor).toFixed(3)) + (imperial ? ' mi' : ' km')
  } else if (settings.calories) {
    value = (metrics.calories?.toFixed(1) ?? '—') + ' / ' + settings.calories + ' ' + t('千卡')
  } else if (settings.mode === 'time') {
    value = formatTime(elapsed) + ' / ' + formatTime(settings.seconds)
  } else {
    return null
  }
  return <>
    <Text style={styles.goal} numberOfLines={1} adjustsFontSizeToFit>
      {t(settings.program ? '训练分段' : '目标')}  <Text style={styles.amount}>{value}</Text>
    </Text>
    <View style={styles.progress} accessibilityRole="progressbar" accessibilityLabel={t('目标')}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(percent) }}>
      <View style={[styles.fill, { width: `${percent}%` }]}/>
    </View>
  </>
}

const Metric = memo(function Metric({ label, unit, value, size, index, onPick }:
  Pick<Reading, 'label' | 'unit' | 'value'> & Pick<Props, 'onPick'> & { size: number; index: number }) {
  const { t } = useTranslation()
  return <Pressable accessibilityRole="button" onPress={() => onPick(index)}
    style={({ pressed }) => [styles.metric, pressed && styles.pressed]}>
    <WorkoutNumber numberOfLines={1} adjustsFontSizeToFit style={[styles.number, { fontSize: size }]}>{value}</WorkoutNumber>
    <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.label, { fontSize: size * .45 }]}>
      {t(label)}{unit ? '(' + t(unit) + ')' : ''}
    </Text>
  </Pressable>
})

const Control = memo(function Control({ onControl, height, busy }: Pick<Props, 'onControl'> & {
  height: number; busy: boolean
}) {
  const { t } = useTranslation()
  return <Pressable accessibilityRole="button" onPress={onControl} disabled={busy}
    style={({ pressed }) => [styles.control, { height }, pressed && styles.pressed]}>
    <Svg pointerEvents="none" width="100%" height="100%" style={StyleSheet.absoluteFill}>
      <Defs>
        <LinearGradient id="control" x1="0%" x2="0%" y1="0%" y2="100%">
          <Stop offset="0%" stopColor="#fff" stopOpacity={0}/>
          <Stop offset="100%" stopColor="#fff" stopOpacity={.2}/>
        </LinearGradient>
      </Defs>
      <Rect width="100%" height="100%" fill="url(#control)"/>
    </Svg>
    <Text style={styles.action}>{t('控制中心')}</Text>
  </Pressable>
})

export default function WorkoutTheme({ machine, workout, target, settings, imperial, selection, onControl, onPick }: Props) {
  const { width, height } = useWindowDimensions()
  const size = Math.min(72, width * .054, height * .12)
  const { elapsed, metrics, liveHeartRate } = workout
  const readings = useMemo(() => workoutReadings(machine, { elapsed, metrics, liveHeartRate }, imperial, selection),
    [machine, elapsed, metrics, liveHeartRate, imperial, selection])
  const keys = selectedReadings(machine, !!target, selection, readings)
  const heart = readings.find(item => item.key === 'heart')!.value
  const cells = keys.map((key, index) => {
    const { value, label, unit } = readings.find(item => item.key === key)!
    return <Metric key={key} value={value} label={label} unit={unit} size={size} index={index} onPick={onPick}/>
  })
  return <View style={styles.screen}>
    <View style={styles.top}>
      {workout.preparing && <ActivityIndicator color="#4be2be"/>}
      <Goal workout={workout} settings={settings} imperial={imperial}/>
      <View style={styles.heart}>
        <WorkoutNumber style={[styles.number, styles.rate]}>{heart}</WorkoutNumber>
        <HeartPulse size={22} color={heart === '—' ? '#bdbdbd' : '#ff3939'}/>
      </View>
    </View>
    <View style={styles.grid}>
      <View style={styles.row}>{cells.slice(0, 2)}</View>
      <View style={styles.row}>{cells.slice(2)}</View>
    </View>
    <Control height={Math.max(48, Math.min(104, height * .21))} onControl={onControl} busy={workout.busy}/>
  </View>
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignSelf: 'stretch' },
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: '4%', minHeight: 46, gap: 14 },
  goal: { color: '#d6d6d6', fontSize: 16, maxWidth: '60%' },
  amount: { color: '#fff', fontWeight: '700', fontVariant: ['tabular-nums'] },
  progress: { height: 8, flex: 1, borderRadius: 4, overflow: 'hidden', backgroundColor: '#555655' },
  fill: { height: '100%', backgroundColor: '#fff' },
  heart: { flexDirection: 'row', alignItems: 'center', marginLeft: 'auto', gap: 7 },
  rate: { fontSize: 23 },
  grid: { flex: 1, alignSelf: 'center', width: '72%' },
  row: { flex: 1, flexDirection: 'row', justifyContent: 'center' },
  metric: { width: '33.33%', justifyContent: 'center', paddingHorizontal: 6, gap: 4 },
  number: { color: '#fff', fontWeight: '700', textAlign: 'center', includeFontPadding: false,
    fontVariant: ['tabular-nums'] },
  label: { textAlign: 'center', color: '#bbb', includeFontPadding: false },
  control: { justifyContent: 'center', alignItems: 'center', overflow: 'hidden', borderTopLeftRadius: 18, borderTopRightRadius: 18 },
  action: { color: '#fff', fontSize: 18, fontWeight: '700' },
  pressed: { opacity: .65 },
})
