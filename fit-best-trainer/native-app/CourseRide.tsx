import { programTargetValues, type CustomProgram } from './customProgram'
import { courseUnit, courseValue } from './measurement'
import { useEffect, useState } from 'react'
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { useTranslation } from 'react-i18next'
import { formatTime } from '../src/utils/format'
import type { DeviceMetrics } from '../src/ble/ftms'
import type { MachineType } from '../src/types'
import { courseWindow, phases, units, type Course, type courseProgress } from './course'
import WorkoutNumber from './WorkoutNumber'

type Stage = Course['stages'][number]
const colors: Record<string, string> = { warmup: '#45c6ff', recovery: '#64aafa', work: '#52edc4', cooldown: '#b0a5ff' }

function amount(stage: Stage, value: number, imperial: boolean) {
  if (stage.by === 'time') return formatTime(Math.ceil(value))
  return imperial ? Math.ceil(value / 0.3048) + ' ft' : Math.ceil(value) + ' m'
}

function range(stage: Stage, imperial: boolean) {
  const a = stage.intensity
  if (!a || !Object.hasOwn(units, a.metric) || !Number.isFinite(a.min) || !Number.isFinite(a.max)) return ''
  const show = (v: number) => courseValue(a.metric, v, imperial)
  return show(a.min) + (a.min === a.max ? '' : '–' + show(a.max)) + ' ' + courseUnit(a.metric, units[a.metric], imperial)
}

function gauge(machine: MachineType, stage: Stage, m: DeviceMetrics) {
  const metric = stage.intensity?.metric ?? (machine === 'treadmill' ? 'speed_kmh' :
    machine === 'rower' || machine === 'ski' || machine === 'stair' ? 'stroke_rate' : 'cadence_rpm')
  switch (metric) {
    case 'speed_kmh': return [metric, m.speed] as const
    case 'incline_pct': return [metric, m.incline] as const
    case 'power_w': return [metric, m.power] as const
    case 'level': return [metric, m.resistance] as const
    case 'pace_s_km': return [metric, m.speed ? 3600 / m.speed : undefined] as const
    case 'pace_s_500m': return [metric, m.speed ? 1800 / m.speed : undefined] as const
    default: return [metric, m.cadence] as const
  }
}

export default function CourseRide({ course, progress, metrics, imperial, machine, program, localInterval }: {
  program?: CustomProgram; localInterval?: boolean
  course: Course; progress: ReturnType<typeof courseProgress>; metrics: DeviceMetrics; imperial: boolean; machine: MachineType
}) {
  const { t } = useTranslation()
  const { height } = useWindowDimensions()
  const { cursor: { index }, stage, remaining } = progress
  const [announced, setAnnounced] = useState(-1)
  useEffect(() => {
    const timer = setTimeout(() => setAnnounced(index), 1150)
    return () => clearTimeout(timer)
  }, [index])
  if (!stage) return <Text style={s.done}>{t('已完成')}</Text>
  const { next, bars, start, total, fraction } = courseWindow(course, index, remaining)
  const [metric, value] = gauge(machine, stage, metrics)
  const target = stage.intensity
  const live = value == null || !Number.isFinite(value) ? undefined : value
  const high = target && Number.isFinite(target.max) && target.max > 0 ? target.max : undefined
  const scale = high ? high * 1.3 : undefined
  function phaseLabel(item: Stage, position: number) {
    const segment = program?.segments[position]
    if (segment) return t(segment.kind)
    if (localInterval) return t(item.phase === 'work' ? '运动' : '休息')
    return t(phases[item.phase])
  }
  function heading(item: Stage, position: number) {
    const step = localInterval
      ? (Math.floor(position / course.stages.length) + 1) + '/' + course.repeats
      : (position + 1) + '/' + total
    return step + '　' + phaseLabel(item, position)
  }
  function targets(item: Stage, position: number) {
    const segment = program?.segments[position]
    return segment ? programTargetValues(machine, segment, imperial, t) : range(item, imperial)
  }
  const targetText = targets(stage, index)
  const color = colors[stage.phase]
  const size = Math.max(24, Math.min(42, height * .098))
  const max = Math.max(1, ...bars.map(b => b.intensity?.metric === metric ? b.intensity.max || 0 : 0))
  return <View pointerEvents="none" style={s.root}>
    <View style={s.row}>
      <View style={s.stack}>
        <View style={s.card}>
          <Text style={[s.label, { color }]} numberOfLines={1} adjustsFontSizeToFit>{heading(stage, index)}</Text>
          <WorkoutNumber numberOfLines={1} adjustsFontSizeToFit style={[s.value, { fontSize: size }]}>{amount(stage, remaining, imperial)}</WorkoutNumber>
          {!!targetText && <Text style={s.label} numberOfLines={1} adjustsFontSizeToFit>{t('目标')}  {targetText}</Text>}
          <View style={s.line}><View style={{ backgroundColor: color, width: `${fraction * 100}%`, height: 4 }}/></View>
        </View>
        {next && <View style={s.card}>
          <Text style={s.dim} numberOfLines={1} adjustsFontSizeToFit>↳ {heading(next, index + 1)}</Text>
          <Text style={s.label} numberOfLines={1} adjustsFontSizeToFit>{amount(next, next.target, imperial)}  {targets(next, index + 1)}</Text>
        </View>}
      </View>
      {announced !== index && <Text style={s.phase} numberOfLines={1} adjustsFontSizeToFit>{phaseLabel(stage, index)}</Text>}
      <View style={[s.card, s.gauge]}>
        <WorkoutNumber adjustsFontSizeToFit numberOfLines={1} style={[s.value, { fontSize: size * .8 }]}>{live === undefined ? '—' : Number(courseValue(metric, live, imperial).toFixed(1))}</WorkoutNumber>
        <Text style={s.dim}>{courseUnit(metric, units[metric], imperial)}</Text>
        {!!scale && <View style={s.meter}>
          {live !== undefined && high !== undefined && <View style={{ height: `${Math.max(0, Math.min(100, live / scale * 100))}%`, backgroundColor: live > high ? '#ff9d48' : color }}/>}
          <View style={s.limit}/>
        </View>}
      </View>
    </View>
    <View style={s.timeline}>
      <Text style={s.label}>{metrics.distance == null ? '—' : (metrics.distance / (imperial ? 1609.344 : 1000)).toFixed(2)} {imperial ? 'mi' : 'km'}</Text>
      <View style={s.bars}>{bars.map((b, i) => {
        const v = b.intensity?.metric === metric ? b.intensity.max : undefined
        const h = v != null && Number.isFinite(v) ? Math.max(5, 32 * v / max) : b.phase === 'work' ? 26 : 13
        return <View key={start + i} style={{ flex: 1, height: h, borderTopWidth: 3, borderColor: colors[b.phase],
          backgroundColor: colors[b.phase] + '40', opacity: start + i < index ? .4 : 1 }}/>
      })}
        <View style={[s.cursor, { left: `${100 * (index - start + fraction) / bars.length}%` }]}/>
      </View>
    </View>
  </View>
}

const s = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: '3%', paddingVertical: 6, justifyContent: 'center' },
  row: { flex: 1, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  stack: { width: '33%', maxWidth: 230, minWidth: 148, gap: 5 },
  card: { backgroundColor: '#101629dc', paddingHorizontal: 13, paddingVertical: 7, borderRadius: 10, gap: 3 },
  line: { height: 4, backgroundColor: '#ffffff22', borderRadius: 2, overflow: 'hidden', marginVertical: 3 },
  value: { color: 'white', fontWeight: '700', includeFontPadding: false },
  label: { color: 'white', fontSize: 14, fontWeight: '600' },
  dim: { color: '#c4cbde', fontSize: 13 },
  gauge: { alignItems: 'center', maxHeight: '94%', width: 82 },
  meter: { flexShrink: 1, height: 112, width: 28, justifyContent: 'flex-end', backgroundColor: '#060811', borderRadius: 6, overflow: 'hidden' },
  limit: { position: 'absolute', top: '23%', width: '100%', height: 3, backgroundColor: 'white' },
  timeline: { height: 48, flexDirection: 'row', gap: 18, alignItems: 'center' },
  bars: { flex: 1, height: 34, flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
  cursor: { position: 'absolute', height: 38, width: 2, backgroundColor: 'white' },
  done: { color: '#52edc4', fontSize: 34, alignSelf: 'center', marginVertical: 'auto' },
  phase: { color: 'white', fontSize: 44, fontWeight: '900', flexShrink: 1, paddingHorizontal: 12 },
})
