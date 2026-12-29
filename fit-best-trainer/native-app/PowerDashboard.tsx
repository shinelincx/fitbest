import { memo, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import Svg, { Circle, Defs, Path, RadialGradient, Stop } from 'react-native-svg'
import { useTranslation } from 'react-i18next'
import { cadenceDisplay } from '../src/utils/cadence'
import { formatTime } from '../src/utils/format'
import type { MachineType } from '../src/types'
import type { useMachineWorkout } from './useMachineWorkout'
import { powerReading } from './powerTarget'
import WorkoutNumber from './WorkoutNumber'

const mint = '#60e2af'
const ticks = Array.from({ length: 120 }, (_, i) => {
  const a = i * Math.PI / 60
  const point = (r: number) => (100 + r * Math.sin(a)) + ' ' + (100 - r * Math.cos(a))
  return 'M' + point(i % 5 ? 96 : 94) + 'L' + point(99)
}).join('')

const Ring = memo(function Ring({ color }: { color: string }) {
  return <Svg width="100%" height="100%" viewBox="0 0 200 200" style={StyleSheet.absoluteFill}>
    <Defs>
      <RadialGradient id="dialLight" cx="50%" cy="50%" r="50%">
        <Stop offset="0" stopColor={color} stopOpacity=".08"/>
        <Stop offset=".78" stopColor={color} stopOpacity="0"/>
        <Stop offset=".91" stopColor={color} stopOpacity=".2"/>
        <Stop offset="1" stopColor={color} stopOpacity="0"/>
      </RadialGradient>
    </Defs>
    <Circle cx={100} cy={100} r={99} fill="url(#dialLight)"/>
    <Path d={ticks} stroke="#ffffff40" strokeWidth={.45}/>
    <Circle cx={100} cy={100} r={90} stroke={color} strokeWidth={4} fill="none"/>
    <Circle cx={100} cy={100} r={81} stroke="#ffffff26" strokeDasharray="1 2" strokeWidth={.5} fill="none"/>
  </Svg>
})

type Props = {
  machine: MachineType
  workout: ReturnType<typeof useMachineWorkout>
  watts: number
  seconds: number
  width: number
  height: number
}

function Cadence({ machine, workout }: Pick<Props, 'machine' | 'workout'>) {
  const { t } = useTranslation()
  const { label, unit } = cadenceDisplay(machine)
  const { elapsed, state, metrics, preparing } = workout
  const time = Math.floor(elapsed)
  const value = metrics.cadence
  const [samples, setSamples] = useState<{ time: number; value: number }[]>([])
  const latest = samples.at(-1)
  if (!preparing && state === 'running' && value != null && Number.isFinite(value) && value >= 0
    && (latest?.time !== time || latest.value !== value)) {
    setSamples([...samples.filter(p => p.time > time - 60 && p.time < time), { time, value }])
  }
  const visible = samples.filter(p => p.time > time - 60 && p.time <= time)
  const peak = Math.max(140, ...visible.map(p => p.value))
  const points = visible.map(p => ({ x: 596 - (time - p.time) * 10, y: 26 - p.value / peak * 23 }))
  const line = points.map(({ x, y }, i) =>
    (i && visible[i].time === visible[i - 1].time + 1 ? 'L' : 'M') + x + ' ' + y).join('')
  const last = points.at(-1)
  return <View style={s.chart}>
    <View style={s.row}>
      <Text style={s.small}>{t(label)}</Text>
      <Text style={s.small}>{last && last.x === 596 && value != null && Number.isFinite(value) && value >= 0 ? Math.round(value) : '—'} {unit}</Text>
    </View>
    <View style={{ flex: 1 }}>
      <Svg width="100%" height="100%" viewBox="0 0 600 30" preserveAspectRatio="none">
        <Path d="M0 6H600M0 17H600M0 28H600" stroke="#ffffff20" strokeDasharray="2 5" strokeWidth={.7}/>
        {!!line && <Path d={line} stroke={mint} strokeWidth={1.7} fill="none" strokeLinejoin="round"/>}
        {last && <Circle cx={last.x} cy={last.y} r={2.8} fill={mint}/>}
      </Svg>
    </View>
  </View>
}

export default function PowerDashboard({ machine, workout, watts, seconds, width, height }: Props) {
  const { t } = useTranslation()
  const { elapsed, metrics, goal } = workout
  const { amount, label, color, clock } = powerReading(watts, metrics.power, seconds, elapsed)
  const difference = amount === '—' ? undefined : Number(amount) - watts
  const scale = Math.min(width / 620, height / 245, 1.6)
  const chart = height >= 210 && width >= 520
  const diameter = Math.min(width * .54, height * (chart ? .72 : .94))
  const detail = (name: string, value: string) => <View style={[s.row, s.detail]}>
    <Text adjustsFontSizeToFit numberOfLines={1} style={[s.muted, { fontSize: 12 * scale, flex: 1 }]}>{t(name)}</Text>
    <Text numberOfLines={1} adjustsFontSizeToFit style={[s.strong, { fontSize: 15 * scale, maxWidth: '60%' }]}>{value}</Text>
  </View>
  return <View style={[s.body, { paddingHorizontal: width * .035, paddingBottom: height * .045 }]}>
    <View style={[s.time, { width: width * .30, padding: 15 * scale }]}>
      <Text numberOfLines={1} adjustsFontSizeToFit style={[s.strong, { color: mint, fontSize: 14 * scale }]}>
        {t('目标功率')}　{watts} W
      </Text>
      <View style={{ flex: 2.8, justifyContent: 'center' }}>
        <Text style={[s.muted, { fontSize: 12 * scale }]}>{t(elapsed > seconds ? '超出时间' : '剩余时间')}</Text>
        <WorkoutNumber numberOfLines={1} adjustsFontSizeToFit style={[s.strong, { fontSize: 41 * scale, lineHeight: 50 * scale }]}>
          {clock}
        </WorkoutNumber>
        <View style={[s.rail, { marginVertical: 7 * scale }]}>
          <View style={{ backgroundColor: mint, height: '100%', width: `${goal.progress}%` }}/>
        </View>
        <Text style={[s.muted, { fontSize: 12 * scale }]}>{formatTime(elapsed)} / {formatTime(seconds)}</Text>
      </View>
      {detail('功率偏差', difference === undefined ? '—' : (difference > 0 ? '+' : '') + difference + ' W')}
      {detail('目标区间', Math.max(0, watts - 10) + '–' + (watts + 10) + ' W')}
    </View>
    <View style={s.main}>
      <View style={s.center}>
        <View style={[s.dial, { width: diameter, height: diameter }]}>
          <Ring color={color}/>
          <Text style={[s.muted, { fontSize: diameter * .064 }]}>{t('实时功率')}</Text>
          <WorkoutNumber adjustsFontSizeToFit numberOfLines={1} style={[s.strong, s.digits,
            { fontSize: diameter * .31, lineHeight: diameter * .345 }]}>{amount}</WorkoutNumber>
          <Text style={[s.strong, { color, fontSize: diameter * .06 }]}>W</Text>
          <Text numberOfLines={1} adjustsFontSizeToFit style={[s.strong,
            { color, marginTop: diameter * .038, maxWidth: '64%', fontSize: diameter * .062 }]}>● {t(label)}</Text>
        </View>
      </View>
      {chart && <Cadence machine={machine} workout={workout}/>}
    </View>
  </View>
}

const s = StyleSheet.create({
  body: { ...StyleSheet.absoluteFill, flexDirection: 'row', gap: '3%' },
  time: { borderRadius: 15, backgroundColor: '#1d2029', borderColor: '#30343f', borderWidth: 1 },
  strong: { fontWeight: '700', color: '#fafbfd', fontVariant: ['tabular-nums'], includeFontPadding: false },
  muted: { color: '#b6bfcb', fontVariant: ['tabular-nums'] },
  rail: { height: 5, backgroundColor: '#373c48', borderRadius: 4, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 5 },
  detail: { flex: 1, borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#3b3f4b' },
  main: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  dial: { alignItems: 'center', justifyContent: 'center' },
  digits: { width: '74%', textAlign: 'center' },
  chart: { height: '22%', borderWidth: 1, borderColor: '#30343f', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 4 },
  small: { color: '#b6bfcb', fontSize: 11, fontVariant: ['tabular-nums'] },
})
