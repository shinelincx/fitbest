import { useState } from 'react'
import { ActivityIndicator, Platform, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import type { MachineType } from '../src/types'
import { formatTime } from '../src/utils/format'
import type { TrainingSettings, useMachineWorkout } from './useMachineWorkout'
import { dialArc, dialPoint, lapMeters, lapProgress, trackPath, trackPoint } from './workoutTrack'

type Props = {
  machine: MachineType
  workout: ReturnType<typeof useMachineWorkout>
  settings: TrainingSettings
  target?: string
  imperial: boolean
}

const mile = 1609.344
const mint = '#4be2be'
const ticks = Array.from({ length: 37 }, (_, index) => {
  const inner = dialPoint(index / 36, 86)
  const outer = dialPoint(index / 36, 90)
  return `M${inner.x} ${inner.y}L${outer.x} ${outer.y}`
}).join('')

function Oval({ fraction }: { fraction?: number }) {
  const point = fraction === undefined ? undefined : trackPoint(fraction)
  return <Svg width="100%" height="100%" viewBox="0 0 358 128">
    <Defs>
      <LinearGradient id="gold" x1="0%" y1="0%" x2="0%" y2="100%">
        <Stop offset="0%" stopColor="#ffedb5"/>
        <Stop offset="38%" stopColor="#ffd67b"/>
        <Stop offset="56%" stopColor="#e6a038"/>
        <Stop offset="64%" stopColor="#6c3206"/>
        <Stop offset="85%" stopColor="#422002"/>
        <Stop offset="100%" stopColor="#ed9f28"/>
      </LinearGradient>
    </Defs>
    <Path d={trackPath} stroke="#2b2c2d" strokeWidth={13.5} fill="none"/>
    {point && point.position > 0 && <Path d={trackPath} stroke="#ffab42" strokeWidth={2.35}
      strokeDasharray={[point.position, point.length]} fill="none"/>}
    <Rect x={86.3} y={.25} width={5.4} height={13.5} fill="#111"/>
    {[0, 1, 2, 3, 4].map(row => <Rect key={row} x={86.3 + (row % 2) * 2.7}
      y={.25 + row * 2.7} width={2.7} height={2.7} fill="#fff"/>)}
    {point && <G x={point.x} y={point.y}>
      <Circle cy={.55} r={6.25} fill="#111" opacity={.6}/>
      <Circle r={5.6} fill="url(#gold)" stroke="#ffd589" strokeWidth={.65}/>
      <Circle cx={-1.4} cy={-2.1} r={1.85} fill="#fff" opacity={.92}/>
      <Path d="M-3 3.3Q0 5.6 3 3.3" fill="none" stroke="#ffe39d" strokeWidth={.6}/>
    </G>}
  </Svg>
}

function LapView({ machine, workout, imperial, scale }: Props & { scale: number }) {
  const { t, i18n } = useTranslation()
  const lap = lapProgress(workout.metrics.distance, machine)
  const metres = lapMeters(machine)
  const length = imperial ? (metres / mile).toFixed(2) + ' mi' : metres + t('米')
  return <View style={{ width: 358 * scale, height: 128 * scale }}>
    <Oval fraction={lap?.fraction} />
    <View style={[styles.lap, { top: 34 * scale }]}>
      <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.number, { fontSize: 30 * scale }]}>
        {lap?.laps ?? '—'}
      </Text>
      <Text style={[styles.unit, { fontSize: 11 * scale }]}> {t('圈')}</Text>
    </View>
    <Text style={[styles.caption, { top: 88 * scale, fontSize: 11 * scale }]}>
      {i18n.language.startsWith('zh') ? '1圈=' + length : t('每圈 {{length}}', { length })}
    </Text>
  </View>
}

function GoalView({ workout, settings, target, imperial, scale }: Props & { scale: number }) {
  const { t } = useTranslation()
  const { goal, elapsed, metrics, interval } = workout
  const arc = dialArc(goal.progress)
  let title = target
  let amount = formatTime(elapsed)
  let unit = t('时长')
  if (settings.mode === 'interval') {
    title = interval.round + ' / ' + settings.interval.rounds
    amount = formatTime(interval.remain)
    unit = t(interval.phase === 'work' ? '运动' : '休息')
  } else if (settings.mode === 'distance') {
    const divisor = imperial ? mile : 1000
    unit = imperial ? 'mi' : 'km'
    title = Number((settings.distance / divisor).toFixed(3)) + ' ' + unit
    amount = metrics.distance === undefined ? '—' : (metrics.distance / divisor).toFixed(2)
  } else if (settings.calories) {
    unit = t('千卡')
    title = settings.calories + ' ' + unit
    amount = metrics.calories === undefined ? '—' : metrics.calories.toFixed(1)
  } else if (settings.mode === 'time') {
    title = settings.seconds % 60 ? formatTime(settings.seconds) : settings.seconds / 60 + t('分钟')
  }
  return <View style={{ width: 200 * scale, height: 172 * scale }}>
    <Svg width="100%" height="100%" viewBox="0 0 200 172">
      <Path d={ticks} fill="none" stroke="#868686" strokeWidth={.9}/>
      {arc && <Path d={arc} fill="none" stroke={mint} strokeWidth={4}/>}
    </Svg>
    <Text style={[styles.goal, { top: 31 * scale, fontSize: 16 * scale }]} numberOfLines={1} adjustsFontSizeToFit>
      {t('目标')} <Text style={styles.goalValue}>{title}</Text>
    </Text>
    <Text style={[styles.number, styles.amount, { top: 57 * scale, fontSize: 58 * scale }]}
      numberOfLines={1} adjustsFontSizeToFit>{amount}</Text>
    <Text style={[styles.caption, { top: 141 * scale, fontSize: 16 * scale }]}>{unit}</Text>
  </View>
}

export default function WorkoutTrackView(props: Props) {
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 })
  const goal = props.settings.mode !== 'free' || !!props.settings.calories
  const scale = goal ? Math.min(width / 210, height / 172)
    : Math.min(width * (width > height ? .67 : .93) / 358, height * .82 / 128)
  return <View pointerEvents="none" style={[styles.frame, !goal && { paddingBottom: height * .1 }]}
    onLayout={({ nativeEvent: { layout } }) => {
      if (layout.width !== width || layout.height !== height) setSize({ width: layout.width, height: layout.height })
    }}>
    {props.workout.preparing ? <ActivityIndicator color={mint}/>
      : scale > 0 && (goal ? <GoalView {...props} scale={scale}/> : <LapView {...props} scale={scale}/>)}
  </View>
}

const styles = StyleSheet.create({
  frame: { flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center', gap: 8 },
  lap: { position: 'absolute', width: '100%', flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center' },
  number: { color: 'white', fontWeight: '700', includeFontPadding: false, fontVariant: ['tabular-nums'], transform: [{ scaleX: .84 }],
    fontFamily: Platform.OS === 'android' ? 'sans-serif-condensed' : undefined },
  unit: { color: '#ddd', includeFontPadding: false },
  caption: { position: 'absolute', width: '100%', textAlign: 'center', color: '#a9a9a9', includeFontPadding: false },
  goal: { position: 'absolute', left: '17%', right: '17%', textAlign: 'center', color: '#d7d7d7', includeFontPadding: false },
  goalValue: { color: mint },
  amount: { position: 'absolute', left: '10%', right: '10%', textAlign: 'center' },
})
