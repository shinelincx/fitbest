import PowerDashboard from './PowerDashboard'
import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Animated, Easing, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { workoutColors } from './workoutColors'
import WorkoutNumber from './WorkoutNumber'
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import type { MachineType } from '../src/types'
import { programProgress, programTargetText } from './customProgram'
import { formatTime } from '../src/utils/format'
import type { TrainingSettings, useMachineWorkout } from './useMachineWorkout'
import { animateLap, dialArc, dialPoint, lapCoordinates, lapMeters, lapProgress, lapRange, trackPath, trackPoint, trackSize } from './workoutTrack'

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

const Oval = memo(function Oval() {
  return <Svg width="100%" height="100%" viewBox="0 0 358 128">
    <Path d={trackPath} stroke="#292b36" strokeWidth={13.5} fill="none"/>
    <Rect x={86.3} y={.25} width={5.4} height={13.5} fill="#111"/>
    {[0, 1, 2, 3, 4].map(row => <Rect key={row} x={86.3 + (row % 2) * 2.7}
      y={.25 + row * 2.7} width={2.7} height={2.7} fill="#fff"/>)}
  </Svg>
})

const Trail = memo(function Trail({ fraction }: { fraction: number }) {
  const point = trackPoint(fraction)
  return <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" viewBox="0 0 358 128">
    {point.position > 0 && <Path d={trackPath} stroke="#ffab42" strokeWidth={2.35}
      strokeDasharray={[point.position, point.length]} fill="none"/>}
  </Svg>
})

const Ball = memo(function Ball() {
  return <Svg width="100%" height="100%" viewBox="-7 -7 14 14">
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
    <Circle cy={.55} r={6.25} fill="#111" opacity={.6}/>
    <Circle r={5.6} fill="url(#gold)" stroke="#ffd589" strokeWidth={.65}/>
    <Circle cx={-1.4} cy={-2.1} r={1.85} fill="#fff" opacity={.92}/>
    <Path d="M-3 3.3Q0 5.6 3 3.3" fill="none" stroke="#ffe39d" strokeWidth={.6}/>
  </Svg>
})

const Marker = memo(function Marker({ count, scale, running }: { count: number; scale: number; running: boolean }) {
  const [position] = useState(() => new Animated.Value(count))
  const previous = useRef(count)
  const transform = useMemo(() => {
    const fraction = Animated.modulo(position, 1)
    const { x, y } = lapCoordinates(scale)
    return [
      { translateX: fraction.interpolate({ inputRange: lapRange, outputRange: x }) },
      { translateY: fraction.interpolate({ inputRange: lapRange, outputRange: y }) },
    ]
  }, [position, scale])
  useLayoutEffect(() => {
    const animate = animateLap(previous.current, count, running)
    previous.current = count
    if (!animate) {
      position.setValue(count)
      return
    }
    const motion = Animated.timing(position, {
      toValue: count, duration: 350, easing: Easing.linear, useNativeDriver: true,
    })
    motion.start()
    return () => motion.stop()
  }, [position, count, running])
  return <Animated.View style={{ position: 'absolute', left: -7 * scale, top: -7 * scale,
    width: 14 * scale, height: 14 * scale, transform }}><Ball/></Animated.View>
})

const LapView = memo(function LapView({ machine, distance, running, imperial, scale }: {
  machine: MachineType; distance?: number; running: boolean; imperial: boolean; scale: number
}) {
  const { t, i18n } = useTranslation()
  const lap = lapProgress(distance, machine)
  const metres = lapMeters(machine)
  const length = imperial ? (metres / mile).toFixed(2) + ' mi' : metres + t('米')
  return <View style={{ width: 358 * scale, height: 128 * scale }}>
    <Oval/>
    {lap && <Trail fraction={lap.fraction}/>}
    {lap && <Marker count={lap.laps + lap.fraction} scale={scale} running={running}/>}
    <View style={[styles.lap, { top: 34 * scale }]}>
      <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.number, { fontSize: 32 * scale, fontWeight: '400' }]}>
        {lap?.laps ?? '—'}
      </Text>
      <Text style={[styles.unit, { fontSize: 9 * scale }]}> {t('圈')}</Text>
    </View>
    <Text style={[styles.caption, { top: 92 * scale, fontSize: 9 * scale }]}>
      {i18n.language.startsWith('zh') ? '1圈 = ' + length : t('每圈 {{length}}', { length })}
    </Text>
  </View>
})

const Dial = memo(function Dial() {
  return <Svg width="100%" height="100%" viewBox="0 0 200 172">
    <Path d={ticks} fill="none" stroke="#868686" strokeWidth={.9}/>
  </Svg>
})

const Progress = memo(function Progress({ progress }: { progress: number }) {
  const arc = dialArc(progress)
  return <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" viewBox="0 0 200 172">
    {arc && <Path d={arc} fill="none" stroke={mint} strokeWidth={4}/>}
  </Svg>
})

function GoalView({ workout, settings, target, imperial, scale }: Props & { scale: number }) {
  const { t } = useTranslation()
  const { goal, elapsed, metrics, interval } = workout
  let title = target
  let amount = formatTime(elapsed)
  let unit = t('时长')
  if (settings.mode === 'time' && settings.program) {
    const step = programProgress(settings.program, elapsed)
    title = (step.index + 1) + ' / ' + step.count
    amount = formatTime(step.remaining)
    unit = programTargetText(settings.program.machine, step.segment, imperial, t)
  } else if (settings.mode === 'interval') {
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
  return <GoalFace progress={goal.progress} scale={scale} title={title} amount={amount} unit={unit}
    label={t(settings.program ? '训练分段' : '目标')}/>
}

const GoalFace = memo(function GoalFace({ progress, scale, title, amount, unit, label }: {
  progress: number; scale: number; title?: string; amount: string; unit: string; label: string
}) {
  return <View style={{ width: 200 * scale, height: 172 * scale }}>
    <Dial/>
    <Progress progress={progress}/>
    <Text style={[styles.goal, { top: 31 * scale, fontSize: 16 * scale }]} numberOfLines={1} adjustsFontSizeToFit>
      {label} <Text style={styles.goalValue}>{title}</Text>
    </Text>
    <WorkoutNumber style={[styles.number, styles.amount, { top: 57 * scale, fontSize: 54 * scale }]}
      numberOfLines={1} adjustsFontSizeToFit>{amount}</WorkoutNumber>
    <Text style={[styles.caption, { top: 141 * scale, fontSize: 16 * scale }]} numberOfLines={1} adjustsFontSizeToFit>{unit}</Text>
  </View>
})

export default function WorkoutTrackView(props: Props) {
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 })
  const goal = props.settings.mode !== 'free' || !!props.settings.calories
  const scale = goal ? Math.min(width / 210, height / 172)
    : Math.min(width * (width > height ? .67 : .93) / 358, height * .82 / 128)
  return <View pointerEvents="none" style={styles.frame}
    onLayout={({ nativeEvent: { layout } }) => {
      setSize(previous => trackSize(previous, layout.width, layout.height))
    }}>
    {scale > 0 && (props.settings.powerWatts ? <PowerDashboard machine={props.machine} workout={props.workout}
      watts={props.settings.powerWatts} seconds={props.settings.seconds} width={width} height={height}/> : goal ? <GoalView {...props} scale={scale}/> : <View style={{ marginBottom: height * .1 }}>
      <LapView scale={scale} distance={props.workout.metrics.distance} running={props.workout.state === 'running'}
        machine={props.machine} imperial={props.imperial}/>
    </View>)}
    {props.workout.preparing && <View style={styles.waiting}><ActivityIndicator color={mint}/></View>}
  </View>
}

const styles = StyleSheet.create({
  frame: { flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center', gap: 8 },
  waiting: { ...StyleSheet.absoluteFill, justifyContent: 'center', backgroundColor: workoutColors.screen },
  lap: { position: 'absolute', width: '100%', flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center' },
  number: { color: 'white', fontWeight: '700', includeFontPadding: false,
    fontVariant: ['tabular-nums'] },
  unit: { color: '#ddd', includeFontPadding: false },
  caption: { position: 'absolute', width: '100%', textAlign: 'center', color: '#a9a9a9', includeFontPadding: false },
  goal: { position: 'absolute', left: '17%', right: '17%', textAlign: 'center', color: '#d7d7d7', includeFontPadding: false },
  goalValue: { color: mint },
  amount: { position: 'absolute', left: '10%', right: '10%', textAlign: 'center' },
})
