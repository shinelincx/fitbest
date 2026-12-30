import { themedStyles, usePalette } from './appTheme'
import { metresPerMile } from './measurement'
import { readImperial } from './workoutPreferences'
import { useRef, useState, type ComponentRef } from 'react'
import { Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import Svg, { Circle, Line, Path, Polygon } from 'react-native-svg'
import { useTranslation } from 'react-i18next'
import Check from 'lucide-react-native/icons/check'
import { formatTime } from '../src/utils/format'
import { readDailyGoals } from './dailyGoalSettings'
import { authenticatedOwner } from './session'
import type { reportMetrics, ReportMetric, ReportPeriod } from './reportMetrics'

type Metrics = ReturnType<typeof reportMetrics>
type Props = { current: Metrics; previous: Metrics; color: string; loading: boolean }
const weekdays = ['一', '二', '三', '四', '五', '六', '日']
const metrics = [
  { key: 'distanceM', label: '距离', unit: '公里' },
  { key: 'durationSec', label: '时长', unit: '分钟' },
  { key: 'calories', label: '热量', unit: '千卡' },
] as const

const axes: { key: ReportMetric; label: string; left: number; top: number }[] = [
  { key: 'calories', label: '热量(kcal)', left: 50, top: 70 },
  { key: 'count', label: '运动次数', left: 83, top: 170 },
  { key: 'days', label: '运动天数', left: 72.5, top: 294 },
  { key: 'durationSec', label: '时长', left: 27.5, top: 294 },
  { key: 'distanceM', label: '距离(km)', left: 17, top: 170 },
]

function point(index: number, radius: number) {
  const angle = index * Math.PI * 2 / 5
  return [80 + radius * Math.sin(angle), 80 - radius * Math.cos(angle)]
}

export function Radar({ current, previous, color, loading }: Props) {
  const palette = usePalette()
  const s = stylesFor(palette)
  const { t } = useTranslation()
  const { width } = useWindowDimensions()
  const size = Math.min(160, (width - 30) * .45)
  const imperial = readImperial()
  const totals = current.totals
  // Scale each spoke against the same metric from the previous period.
  const points = axes.map(({ key }, i) => point(i, 72 * totals[key] / Math.max(totals[key], previous.totals[key], 1))).join(' ')
  function display(key: ReportMetric) {
    if (loading || (key === 'calories' && !current.hasCalories)) return '—'
    const value = totals[key]
    if (key === 'durationSec') return formatTime(value)
    if (key === 'distanceM') return value ? (value / (imperial ? metresPerMile : 1000)).toFixed(2) : '0'
    return String(Number(value.toFixed(1)))
  }
  return <View style={[s.card, s.radar]}>
    <View style={s.heading}>
      <View style={[s.icon, { backgroundColor: color }]}>
        <Svg width={16} height={16} viewBox="0 0 16 16">
          <Path d="M2 14V5h3v9h1V1.5h3.5V14H11V8h3v6h1v1H1v-1Z" fill="#fff"/>
        </Svg>
      </View>
      <Text style={s.title}>{t('运动详情')}</Text>
    </View>
    <View style={{ alignSelf: 'center', position: 'absolute', top: 229 - size / 2 }}>
      <Svg width={size} height={size} viewBox="0 0 160 160" accessible={false}>
        {[1, 2, 3, 4, 5].map(level => <Polygon key={level} points={axes.map((_, i) => point(i, level * 14.4)).join(' ')}
          fill="none" stroke={palette.dark ? palette.line : "#f3f6fb"} strokeWidth={level === 5 ? 2 : 1}/>)}
        {axes.map(({ key }, i) => {
          const [x, y] = point(i, 72)
          return <Line key={key} x1={80} y1={80} x2={x} y2={y} stroke={palette.dark ? palette.line : "#f3f6fb"}/>
        })}
        {!loading && <Polygon points={points} fill={color} fillOpacity={.16} stroke={color} strokeWidth={1.5}/>}
        <Circle cx={80} cy={80} r={1} fill={color}/>
      </Svg>
    </View>
    {axes.map(({ key, label, left, top }) => <View key={key} style={[s.stat, { left: `${left - 12.5}%`, top }]}>
      <Text numberOfLines={1} adjustsFontSizeToFit style={s.label}>{t(key === 'distanceM' && imperial ? '距离(mi)' : label)}</Text>
      <Text numberOfLines={1} adjustsFontSizeToFit style={s.reading}>{display(key)}</Text>
    </View>)}
  </View>
}

function dot(color: string) {
  return <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }}/>
}

export function ReportChart({ current, previous, color, loading, period }: Props & { period: ReportPeriod }) {
  const palette = usePalette()
  const s = stylesFor(palette)
  const { t } = useTranslation()
  const { width, height } = useWindowDimensions()
  const [metric, setMetric] = useState<typeof metrics[number]>(metrics[0])
  const [anchor, setAnchor] = useState<{ top: number; right: number }>()
  const { key, label } = metric
  const imperial = readImperial()
  const unit = key === 'distanceM' && imperial ? '英里' : metric.unit
  const compare = period === 'week'
  const comparisonColor = palette.dark ? '#555f70' : '#edeaea'
  const values = current.bins.map(row => row[key])
  const previousValues = compare ? previous.bins.map(row => row[key]) : []
  const peak = Math.max(1, ...values, ...previousValues)
  const selector = useRef<ComponentRef<typeof Pressable>>(null)
  const total = current.totals[key]
  const amount = (n: number) => key === 'distanceM' ? (n / (imperial ? metresPerMile : 1000)).toFixed(n ? 2 : 1) :
    key === 'durationSec' ? formatTime(n) : Number(n.toFixed(1)).toString()
  const bar = (value: number, fill: string) => <View style={[s.bar, {
    height: loading ? 0 : Math.max(2.5, value / peak * (compare ? 100 : 126)), backgroundColor: fill,
  }]}/>
  function tick(i: number) {
    if (compare) return t(weekdays[i])
    if (period === 'month' && i !== 0 && (i + 1) % 5 !== 0) return ''
    return String(i + 1)
  }
  return <View style={[s.card, s.chart, { minHeight: compare ? 345 : 326 }]}>
    <View style={s.totalRow}>
      <Text numberOfLines={1} adjustsFontSizeToFit style={s.amount}>{loading || (key === 'calories' && !current.hasCalories) ? '—' : amount(total)}</Text>
      {key !== 'durationSec' && <Text style={s.title}>{t(unit)}</Text>}
      <Pressable ref={selector} accessibilityRole="button" style={s.select} hitSlop={8} onPress={() => {
        selector.current?.measureInWindow((x, y, w, h) => setAnchor({ top: y + h + 14, right: Math.max(12, width - x - w) }))
      }}>
        <Text numberOfLines={1} adjustsFontSizeToFit style={s.selectText}>{t(label)}</Text><View style={s.triangle}/>
      </Pressable>
    </View>
    <Text style={s.total}>{t('总共')}</Text>
    <Text style={[s.label, s.axis]}>{t(unit)}</Text>
    <View style={[s.plot, { height: compare ? 116 : 143 }]}>
      <View style={s.grid}/>{!compare && <View style={[s.grid, { top: '33%' }]}/>}
      {values.map((value, i) => <View key={i} style={s.slot} accessible
        accessibilityLabel={loading || (key === 'calories' && current.bins[i].count > 0 && !current.bins[i].hasCalories)
          ? '—' : (compare ? t(weekdays[i]) : String(i + 1)) + ' ' + amount(value) + (key === 'durationSec' ? '' : ' ' + t(unit))}>
        <View style={s.bars}>
          {bar(value, color)}
          {compare && bar(previousValues[i], comparisonColor)}
        </View>
        <View style={s.tick}><Text numberOfLines={1} adjustsFontSizeToFit style={s.tickText}>{tick(i)}</Text></View>
      </View>)}
    </View>
    {compare && <View style={s.legend}>
      {['本周', '上周'].map((name, index) => <View key={name} style={s.key}>{dot(index ? comparisonColor : color)}
        <Text style={s.label}>{t(name)}</Text>
      </View>)}
    </View>}
    {anchor && <Modal transparent statusBarTranslucent navigationBarTranslucent animationType="fade" onRequestClose={() => setAnchor(undefined)}>
      <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel={t('关闭')} onPress={() => setAnchor(undefined)}/>
      <View style={[s.popover, { top: Math.max(12, Math.min(anchor.top, height - 156)), right: anchor.right }]}>
        <View style={s.arrow}/>
        {metrics.map((item, i) => <Pressable key={item.key} accessibilityRole="radio" accessibilityState={{ checked: metric.key === item.key }}
          style={[s.option, i > 0 && s.line]} onPress={() => { setMetric(item); setAnchor(undefined) }}>
          {metric.key === item.key && <Check style={s.check} size={19} color={palette.text} strokeWidth={3}/>}
          <Text style={s.title}>{t(item.label)}</Text>
        </Pressable>)}
      </View>
    </Modal>}
  </View>
}

function HalfRings({ rates, size }: { rates: number[]; size: number }) {
  const palette = usePalette()
  return <Svg width={size} height={size / 2} viewBox="0 0 36 18">
    {[16, 11, 6].map(r => <Circle key={r} cx={18} cy={18} r={r} strokeWidth={4} fill="none" stroke={palette.line}/>)}
    {rates.map((value, i) => {
      const r = 16 - i * 5
      return value > 0 && <Circle key={r} cx={18} cy={18} r={r} strokeWidth={4} fill="none"
        stroke={['#ff6e1a', '#ffcb26', '#439cfe'][i]} transform="rotate(180 18 18)"
        strokeDasharray={[Math.min(value, 1) * Math.PI * r, 2 * Math.PI * r]}/>
    })}
  </Svg>
}

export function DailyTargets({ current, period, loading }: Pick<Props, 'current' | 'loading'> & { period: 'week' | 'month' }) {
  const palette = usePalette()
  const s = stylesFor(palette)
  const { t } = useTranslation()
  const month = period === 'month'
  const lead = month ? (current.start.getDay() + 6) % 7 : 0
  const [goals] = useState(() => readDailyGoals(authenticatedOwner()))
  const rates = current.bins.map(day => [
    day.calories / goals.calories, (day.steps ?? 0) / goals.steps, day.durationSec / 60 / goals.minutes,
  ])
  const unknown = current.bins.some(day => day.count && (day.steps === undefined || !day.hasCalories))
  const achieved = loading || unknown ? '—' : rates.filter(day => day.every(rate => rate >= 1)).length
  return <View style={[s.card, s.calendar]}>
    <Text style={s.title}>{t('每日目标')}</Text>
    <View style={s.weekdays}>{weekdays.map(v => <Text numberOfLines={1} adjustsFontSizeToFit key={v} style={s.weekday}>{t(v)}</Text>)}</View>
    <View style={s.dates}>
      {Array.from({ length: lead }, (_, i) => <View key={'pad' + i} style={s.day}/>)}
      {rates.map((day, i) => <View key={i} style={s.day}>
        <HalfRings rates={loading ? [] : day} size={month ? 35 : 30}/>
        {month && <Text style={s.dayNumber}>{i + 1}</Text>}
      </View>)}
    </View>
    <Text style={[s.note, !month && { marginHorizontal: 8 }]}>{t(month ? '本月您达成了 {{value}} 天的每日目标' :
      '本周您达成了 {{value}} 天的每日目标', { value: achieved })}</Text>
  </View>
}

export function Preferences({ current, color, loading }: Pick<Props, 'current' | 'color' | 'loading'>) {
  const palette = usePalette()
  const s = stylesFor(palette)
  const { t } = useTranslation()
  const { width } = useWindowDimensions()
  const size = Math.min(140, width * .35)
  const { free, goal, interval } = current.modes
  const total = free + goal + interval
  const modes = [
    { title: '快速开始', paint: '#416fff', value: free },
    { title: '风景视频', paint: '#28bcaa' },
    { title: '课程训练', paint: '#ffc029' },
    { title: '程序模式', paint: '#ff7185', value: interval },
    { title: '教练指导', paint: '#1fc5e5' },
    { title: '地图路线', paint: '#0097ff' },
    { title: '设定目标', paint: '#16c811', value: goal },
    { title: '虚拟跑步', paint: '#96b9a8' },
    { title: '健身音乐', paint: '#8381ff' },
  ].filter(mode => !total || !!mode.value)
  const best = modes.filter(mode => mode.value === Math.max(free, goal, interval))
  const favorite = total && best.length === 1 ? best[0].title : undefined
  return <View style={[s.card, s.prefs]}>
    <Text style={s.title}>{t('运动偏好')}</Text>
    <View style={s.donut}>
      <Svg width={size} height={size} viewBox="0 0 140 140">
        <Circle cx={70} cy={70} r={52.5} strokeWidth={35} stroke={palette.subtle} fill="none"/>
        {!loading && total > 0 && modes.map(({ title, value, paint }, i) => {
          const start = modes.slice(0, i).reduce((sum, mode) => sum + (mode.value ?? 0), 0)
          const length = 105 * Math.PI
          return <Circle key={title} cx={70} cy={70} r={52.5} strokeWidth={35} stroke={paint} fill="none"
            transform={'rotate(' + (-90 + 360 * start / total) + ' 70 70)'}
            strokeDasharray={value === total ? undefined : [length * (value ?? 0) / total, length]}/>
        })}
      </Svg>
      <View style={s.modeList}>
        {modes.map(({ title, paint, value }) => <View key={title} style={s.mode}>
          {dot(paint)}<Text style={s.modeName} numberOfLines={1} adjustsFontSizeToFit>{t(title)}</Text>
          <Text style={s.modeText}>{loading ? '—' : value ?? '—'}</Text>
        </View>)}
      </View>
    </View>
    {!!favorite && !loading && <Text style={s.note}>
      {t('{{mode}} 是您最喜欢的运动模式', { mode: '“' + t(favorite) + '”' }).split(t(favorite)).map((part, index) =>
        <Text key={index}>{index > 0 && <Text style={{ color }}>{t(favorite)}</Text>}{part}</Text>)}
    </Text>}
  </View>
}

const stylesFor = themedStyles(palette => StyleSheet.create({
  card: { borderRadius: 18, backgroundColor: palette.card, paddingHorizontal: 20 },
  radar: { height: 390, paddingTop: 20 },
  heading: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  title: { color: palette.text, fontSize: 16, fontWeight: '500', includeFontPadding: false },
  icon: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  stat: { position: 'absolute', alignItems: 'center', width: '25%', gap: 5 },
  label: { fontSize: 12.5, color: palette.muted, includeFontPadding: false },
  reading: { fontSize: 22, fontWeight: '800', color: palette.text, includeFontPadding: false, fontVariant: ['tabular-nums'] },
  chart: { paddingLeft: 17, paddingRight: 19, paddingTop: 19, paddingBottom: 28 },
  totalRow: { flexDirection: 'row', alignItems: 'center', minHeight: 43, gap: 9 },
  amount: { fontSize: 30, color: palette.text, fontWeight: '700', flexShrink: 1, includeFontPadding: false },
  total: { fontSize: 14, color: palette.muted, includeFontPadding: false },
  axis: { marginTop: 12 },
  select: { flexDirection: 'row', gap: 3, alignItems: 'center', marginLeft: 'auto', height: 28,
    minWidth: 84, paddingHorizontal: 10, alignSelf: 'flex-start', borderWidth: .7, borderColor: palette.muted,
    borderRadius: 15, justifyContent: 'center', maxWidth: '47%' },
  selectText: { color: palette.text, fontWeight: '500', fontSize: 12, flexShrink: 1 },
  triangle: { borderLeftWidth: 3.5, borderRightWidth: 3.5, borderTopWidth: 4,
    borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: palette.text },
  plot: { marginTop: 9, marginLeft: 20, paddingHorizontal: 12, borderColor: palette.line,
    borderBottomWidth: 1, flexDirection: 'row' },
  grid: { position: 'absolute', left: 0, right: 0, top: '63%', height: 1, backgroundColor: palette.line },
  slot: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  bars: { alignItems: 'flex-end', justifyContent: 'center', width: '100%', flexDirection: 'row' },
  bar: { width: '46%', maxWidth: 10, borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  tick: { position: 'absolute', bottom: -22, width: 28 },
  tickText: { color: palette.muted, fontSize: 11, textAlign: 'center' },
  legend: { marginTop: 41, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 20 },
  key: { flexDirection: 'row', gap: 4, alignItems: 'center' },
  popover: { position: 'absolute', backgroundColor: palette.card, elevation: 18, shadowColor: '#000',
    shadowRadius: 15, shadowOpacity: .28, shadowOffset: { width: 0, height: 1 }, width: 160, borderRadius: 10 },
  arrow: { position: 'absolute', width: 16, height: 16, backgroundColor: palette.card, top: -6, right: 16,
    transform: [{ rotate: '45deg' }] },
  option: { minHeight: 43, paddingLeft: 48, paddingRight: 12, paddingVertical: 8, justifyContent: 'center' },
  check: { left: 14, position: 'absolute' },
  line: { borderTopColor: palette.line, borderTopWidth: 1 },
  calendar: { paddingHorizontal: 17, paddingTop: 22, paddingBottom: 20 },
  weekdays: { borderBottomWidth: 1, borderColor: palette.line, flexDirection: 'row', paddingVertical: 7, marginTop: 30 },
  weekday: { flex: 1, fontSize: 12, textAlign: 'center', color: palette.text, fontWeight: '500' },
  dates: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 18, rowGap: 10, marginBottom: 29 },
  day: { width: '14.28%', alignItems: 'center' },
  dayNumber: { fontSize: 11, lineHeight: 17, color: palette.text, fontWeight: '600' },
  note: { fontSize: 14, color: palette.text, textAlign: 'center', borderRadius: 6, overflow: 'hidden',
    backgroundColor: palette.page, paddingVertical: 16, paddingHorizontal: 8, fontWeight: '500' },
  prefs: { paddingTop: 26, paddingBottom: 35, gap: 21 },
  donut: { flexDirection: 'row', gap: 20, alignItems: 'center' },
  modeList: { flex: 1, paddingRight: 10 },
  mode: { minHeight: 20, flexDirection: 'row', alignItems: 'center', gap: 8 },
  modeName: { color: palette.text, fontSize: 12, fontWeight: '500', flex: 1 },
  modeText: { color: palette.text, fontSize: 13, fontWeight: '500' },
}))
