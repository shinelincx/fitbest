import { metresPerMile } from './measurement'
import { activityValue } from './dailyGoalPreview'
import { themedStyles, usePalette } from './appTheme'
import { readImperial } from './workoutPreferences'
import { useState, type ReactNode } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import Check from 'lucide-react-native/icons/check'
import ChevronDown from 'lucide-react-native/icons/chevron-down'
import { startOfWeek } from '../src/utils/stats'
import { recordDate, recordDuration, type RecordItem } from './recordDetails'
import { detailStylesFor } from './DetailUI'
import { BottomSheet } from './BottomSheet'

export function RecordSheet({ title, onClose, children }: {
  title: string; onClose: () => void; children: (close: (after?: () => void) => void) => ReactNode
}) {
  const palette = usePalette()
  const ui = detailStylesFor(palette)
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  return <BottomSheet onClose={onClose} style={{ backgroundColor: palette.card }}>{close => <View style={styles.sheet}>
    <Text accessibilityRole="header" style={[ui.section, styles.sheetTitle]}>{title}</Text>
    <ScrollView>{children(close)}</ScrollView>
    <Pressable accessibilityRole="button" style={ui.secondary} onPress={() => close()}>
      <Text style={ui.secondaryText}>{t('取消')}</Text>
    </Pressable>
  </View>}</BottomSheet>
}

export function SheetOption({ label, checked, icon, onPress }: {
  label: string; checked?: boolean; icon?: ReactNode; onPress?: () => void
}) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  return <Pressable accessibilityRole={checked === undefined ? 'button' : 'radio'}
    disabled={!onPress} accessibilityState={{ checked, disabled: !onPress }} style={styles.option} onPress={onPress}>
    {icon}<Text style={styles.optionText}>{label}</Text>
    {checked && <Check color={palette.accent} size={21} />}
  </Pressable>
}

const periods = [
  { key: 'week', label: '周', current: '本周' },
  { key: 'month', label: '月', current: '本月' },
  { key: 'year', label: '年', current: '今年' },
  { key: 'total', label: '总', current: '累计' },
] as const
type Period = typeof periods[number]['key']

function periodKey(date: Date, period: Period) {
  if (period === 'week') return startOfWeek(date).getTime()
  if (period === 'month') return new Date(date.getFullYear(), date.getMonth(), 1).getTime()
  return new Date(date.getFullYear(), 0, 1).getTime()
}

export function RecordStamp({ date }: { date: string }) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  return <Text style={styles.stamp}>{recordDate(new Date(date))}</Text>
}
function periodLabel(timestamp: number, period: Period) {
  const start = new Date(timestamp)
  if (period === 'year') return String(start.getFullYear())
  if (period === 'month') return recordDate(start).slice(0, 7)
  const end = new Date(timestamp)
  end.setDate(end.getDate() + 6)
  return recordDate(start) + ' – ' + recordDate(end)
}

// 统计只纳入有效训练。列表单独展示历史记录，便于从本周概览回看往期详情。
export default function RecordChart({ records, now, loading, report = false }: {
  records: Extract<RecordItem, { app: 'cardio' }>[]; now: Date; loading: boolean; report?: boolean
}) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  const [tab, setTab] = useState<typeof periods[number]>(periods[0])
  const [choice, setChoice] = useState<number>()
  const [open, setOpen] = useState(false)
  const period = tab.key
  const current = periodKey(now, period)
  const dates = new Set([current])
  const imperial = readImperial()
  const entries = records.map(item => {
    const date = new Date(item.date)
    const key = periodKey(date, period)
    dates.add(key)
    return { date, key, value: item.distanceM / (imperial ? metresPerMile : 1000), item }
  })
  const sorted = [...dates].sort((a, b) => b - a)
  const selected = choice !== undefined && dates.has(choice) ? choice : current
  const length = period === 'week' ? 7 : period === 'year' ? 12 : period === 'total' ? sorted.length
    : new Date(new Date(selected).getFullYear(), new Date(selected).getMonth() + 1, 0).getDate()
  const buckets = Array<number>(length).fill(0)
  let workouts = 0, duration = 0, calories = 0, hasCalories = false
  for (const { date, key, value, item } of entries) {
    if (period !== 'total' && key !== selected) continue
    workouts++
    duration += item.durationSec
    const energy = activityValue(item, 'calories')
    if (energy !== undefined) {
      calories += energy
      hasCalories = true
    }
    const index = period === 'week' ? (date.getDay() + 6) % 7 : period === 'month' ? date.getDate() - 1
      : period === 'year' ? date.getMonth() : length - 1 - sorted.indexOf(key)
    if (Number.isFinite(value) && value > 0) buckets[index] += value
  }
  const total = buckets.reduce((a, b) => a + b, 0)
  const peak = Math.max(...buckets)
  const unit = t(imperial ? '英里' : '公里')
  function tick(i: number) {
    if (period === 'week') return t(['一', '二', '三', '四', '五', '六', '日'][i])
    if (period === 'total') return new Date(sorted[length - i - 1]).getFullYear()
    return i + 1
  }
  return <View>
    <View style={styles.tabs} accessibilityRole="tablist">
      {periods.map(value => <Pressable key={value.key} accessibilityRole="tab" accessibilityState={{ selected: value === tab }}
        style={[styles.tab, value === tab && styles.active]} onPress={() => { setTab(value); setChoice(undefined) }}>
        <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.tabLabel, value === tab && styles.activeLabel]}>{t(value.label)}</Text>
      </Pressable>)}
    </View>
    <View style={styles.total}>
      <Text style={styles.figure} numberOfLines={1} adjustsFontSizeToFit>{loading ? '—' : total.toFixed(total > 0 ? 2 : 1)}</Text>
      <Text style={styles.unit}>{unit}</Text>
    </View>
    <Pressable accessibilityRole="button" disabled={period === 'total'} style={styles.period} onPress={() => setOpen(true)}>
      <Text style={styles.tabLabel}>{selected === current ? t(tab.current) : periodLabel(selected, period)}</Text>
      {period !== 'total' && <ChevronDown size={16} color={palette.muted} />}
    </Pressable>
    {report && <View style={styles.summary}>
      {[
        ['运动次数', String(workouts)],
        ['时间', Number.isFinite(duration) ? recordDuration(duration) : '—'],
        ['热量', hasCalories || workouts === 0 ? Math.round(calories) + ' ' + t('千卡') : '—'],
      ].map(([label, value]) => <View style={styles.metric} key={label}>
        <Text style={styles.reading} numberOfLines={1} adjustsFontSizeToFit>{loading ? '—' : value}</Text>
        <Text style={styles.tabLabel}>{t(label)}</Text>
      </View>)}
    </View>}
    <View style={styles.chart}>
      {peak > 0 && <>
        {[1, 0.5].map(scale => <View style={[styles.grid, { bottom: `${scale * 92}%` }]} key={scale}>
          <Text style={styles.axisValue} numberOfLines={1} adjustsFontSizeToFit>{Number((peak * scale).toFixed(2))}</Text>
        </View>)}
        {buckets.map((value, i) => <View key={i} style={styles.bucket}
          accessibilityLabel={`${tick(i)} · ${Number(value.toFixed(2))} ${unit}`}>
          {value > 0 && <View style={[styles.bar, { height: `${value / peak * 92}%` }]} />}
          {i % Math.ceil(length / 12) === 0 && <Text numberOfLines={1} adjustsFontSizeToFit style={styles.tick}>{tick(i)}</Text>}
        </View>)}
      </>}
    </View>
    {open && <RecordSheet title={t(tab.label)} onClose={() => setOpen(false)}>
      {close => sorted.map(key => <SheetOption key={key} label={key === current ? t(tab.current) : periodLabel(key, period)}
        checked={key === selected} onPress={() => close(() => setChoice(key === current ? undefined : key))} />)}
    </RecordSheet>}
  </View>
}

const stylesFor = themedStyles(palette => StyleSheet.create({
  summary: { flexDirection: 'row', backgroundColor: palette.card, borderRadius: 12, paddingVertical: 22, marginBottom: 22 },
  metric: { alignItems: 'center', flex: 1, gap: 8, paddingHorizontal: 4 },
  reading: { fontVariant: ['tabular-nums'], fontWeight: '700', fontSize: 19, color: palette.text },
  stamp: { color: palette.muted, fontSize: 11 },
  tabs: { flexDirection: 'row', backgroundColor: palette.dark ? palette.subtle : '#ebebeb', borderRadius: 11, padding: 3, marginHorizontal: 8, marginTop: 25 },
  tab: { flex: 1, alignItems: 'center', minHeight: 29, justifyContent: 'center' },
  active: { backgroundColor: palette.card, borderRadius: 9 },
  tabLabel: { fontSize: 14, color: palette.muted },
  activeLabel: { color: palette.text, fontWeight: '500' },
  total: { flexDirection: 'row', marginHorizontal: 6, alignItems: 'baseline', marginTop: 33, gap: 8 },
  figure: { fontSize: 38, lineHeight: 51, flexShrink: 1, color: palette.text, fontWeight: '900' },
  unit: { fontSize: 15, color: palette.text },
  period: { flexDirection: 'row', alignSelf: 'flex-start', alignItems: 'center', gap: 8, minHeight: 44, marginLeft: 6, marginVertical: 6 },
  chart: { flexDirection: 'row', marginLeft: 35, height: 282, borderColor: palette.line, borderLeftWidth: 1, borderBottomWidth: 1, marginBottom: 39 },
  grid: { position: 'absolute', width: '100%', height: 1, backgroundColor: palette.line },
  axisValue: { position: 'absolute', textAlign: 'right', width: 42, left: -46, top: -8, fontSize: 10, color: palette.muted },
  bucket: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  bar: { backgroundColor: '#00ccae', width: '61%', maxWidth: 28, minHeight: 3, borderTopLeftRadius: 5, borderTopRightRadius: 5 },
  tick: { position: 'absolute', width: 40, textAlign: 'center', fontSize: 10, color: palette.muted, bottom: -22 },
  sheet: { flexShrink: 1, paddingHorizontal: 18, paddingBottom: 8 },
  sheetTitle: { textAlign: 'center', paddingVertical: 20 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 55, borderTopWidth: StyleSheet.hairlineWidth, borderColor: palette.line },
  optionText: { flex: 1, fontSize: 16, color: palette.text },
}))
