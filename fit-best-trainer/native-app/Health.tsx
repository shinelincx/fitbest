import { themedStyles, usePalette } from './appTheme'
import { clockLabel, readDisplay } from './displayPrefs'
import { useState, type ReactNode } from 'react'
import { Modal, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import DateTimePicker from '@react-native-community/datetimepicker'
import Svg, { Circle, G } from 'react-native-svg'
import CalendarDays from 'lucide-react-native/icons/calendar-days'
import ChevronLeft from 'lucide-react-native/icons/chevron-left'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import ClipboardList from 'lucide-react-native/icons/clipboard-list'
import Flame from 'lucide-react-native/icons/flame'
import Footprints from 'lucide-react-native/icons/footprints'
import Settings from 'lucide-react-native/icons/settings'
import { useTranslation } from 'react-i18next'
import Apple from 'lucide-react-native/icons/apple'
import UtensilsCrossed from 'lucide-react-native/icons/utensils-crossed'
import { useSportOverview } from './useSportOverview'
import { sportName } from './showMachines'
import { useSportMachines } from './useSportMachines'
import { getSessionUser, isCloudAuthed } from '../src/utils/auth'
import { startOfWeek } from '../src/utils/stats'
import { activityValue, activityWeek, type ActivityField, type DailyGoalValues } from './dailyGoalPreview'
import { readDailyGoals } from './dailyGoalSettings'
import { recordDate, recordKey } from './recordDetails'
import { RecordDetail } from './Records'
import DailyGoals, { MetricIcon } from './DailyGoals'
import { ShowHeader } from './ShowHeader'
import { DetailHeader, detailStylesFor } from './DetailUI'
type Overview = ReturnType<typeof useSportOverview>

type Props = {
  navigate: (action: 'records' | 'profile') => void
}

const rings = [
  { radius: 71.5, track: '#fff0e8', color: '#ff6e1a' },
  { radius: 52, track: '#fffae9', color: '#ffcb26' },
  { radius: 32.5, track: '#ecf5ff', color: '#439cfe' },
]

function Rings({ size, values }: { size: number; values?: { progress: number }[] }) {
  const palette = usePalette()
  return <Svg width={size} height={size} viewBox="0 0 160 160" accessible={false}>
    {rings.map(({ radius, track, color }, index) => {
      const progress = values ? values[index].progress : (3 - index) / 4
      const length = 2 * Math.PI * radius
      return <G key={color} fill="none" strokeWidth={17}>
        <Circle cx={80} cy={80} r={radius} stroke={palette.dark ? color + '32' : track} />
        {progress > 0 && <Circle cx={80} cy={80} r={radius} stroke={color} strokeLinecap="round"
          transform="rotate(-90 80 80)" strokeDasharray={progress < 1 ? [length * progress, length] : undefined} />}
      </G>
    })}
  </Svg>
}

function Heading({ icon, label }: { icon: ReactNode; label: string }) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  return <View style={styles.heading}>
    {icon}<Text style={styles.title}>{label}</Text><ChevronRight size={18} strokeWidth={2} color={palette.muted} />
  </View>
}

const dailyLabels = {
  calories: { name: '热量', unit: '千卡' },
  steps: { name: '步数', unit: '步' },
  durationSec: { name: '时间', unit: '分钟' },
}

function dailyValue(key: ActivityField, value?: number) {
  if (value === undefined || !Number.isFinite(value) || value < 0) return '—'
  if (key === 'durationSec') return Number((value / 60).toFixed(2))
  return Number(value.toFixed(1))
}

function dayOffset(date: Date, days: number) {
  const target = new Date(date)
  target.setDate(target.getDate() + days)
  target.setHours(0, 0, 0, 0)
  return target
}

function HourBars({ hours, color, large = false }: { hours: number[]; color: string; large?: boolean }) {
  const palette = usePalette()
  const daily = dailyFor(palette)
  const peak = Math.max(...hours, 1)
  const hour12 = readDisplay().hour12
  const ticks = large ? [0, 6, 12, 18, 24] : [0, 24]
  return <View style={large ? undefined : daily.spark}>
    <View style={[daily.bars, large && daily.barsLarge]}>
      {hours.map((value, index) => <View key={index} style={[daily.bar, {
        height: value > 0 ? `${100 * value / peak}%` : 4, backgroundColor: value > 0 ? color : palette.line,
      }]} />)}
    </View>
    <View style={daily.axis}>
      {ticks.map(hour =>
        <Text key={hour} style={daily.caption}>{hour12
          ? (hour % 12 || 12) + (hour >= 12 && hour < 24 ? ' PM' : ' AM')
          : String(hour).padStart(2, '0') + ':00'}</Text>)}
    </View>
  </View>
}

type ActivityDay = ReturnType<typeof activityWeek>[number]

function MetricChart({ metric }: { metric: ActivityDay['metrics'][number] }) {
  const palette = usePalette()
  const daily = dailyFor(palette)
  const ui = detailStylesFor(palette)
  const { t } = useTranslation()
  const color = rings[metric.key === 'calories' ? 0 : metric.key === 'steps' ? 1 : 2].color
  if (metric.value === undefined && metric.key === 'steps') return <View style={daily.empty}>
    <Footprints size={42} color={color} />
    <Text style={ui.muted}>{t('当天没有记录到器械步数。')}</Text>
  </View>
  return <>
    <HourBars large hours={metric.hours} color={color} />
    <Text style={ui.muted}>{t('按训练开始时间统计')}</Text>
    {metric.missing && <Text style={ui.muted}>{t(metric.value === undefined
      ? '当天没有记录到热量数据。' : '部分训练缺少该项数据，仅统计已记录的数值。')}</Text>}
  </>
}

function DietDetail({ overview, today, onBack, onCalories }: {
  overview: Overview; today: ActivityDay; onBack: () => void; onCalories: () => void
}) {
  const palette = usePalette()
  const daily = dailyFor(palette)
  const ui = detailStylesFor(palette)
  const { t } = useTranslation()
  const energy = today.metrics[0]
  return <>
    <DetailHeader dark={palette.dark} surface="page" title={t('饮食')} onBack={onBack} />
    <ScrollView contentContainerStyle={daily.page}>
      <Text style={ui.muted}>{recordDate(today.date)}</Text>
      <View style={ui.card}>
        <View style={ui.row}>
          <Apple size={18} color="#20c749" />
          <Text style={ui.section}>{t('今日摄入')}</Text>
        </View>
        <Text style={daily.value}>— <Text style={daily.unit}>{t('千卡')}</Text></Text>
        <View style={ui.row}>
          <Text style={[ui.muted, daily.flex]}>{t('还可摄入')}</Text>
          <Text style={ui.muted}>— {t('千卡')}</Text>
        </View>
        <Text style={ui.muted}>{t('暂未记录饮食摄入，无法计算还可摄入的热量。')}</Text>
      </View>
      <Pressable accessibilityRole="button" onPress={onCalories} style={ui.card}>
        <View style={ui.row}>
          <Flame size={18} color="#ff6e1a" fill="#ff6e1a" />
          <Text style={[ui.section, daily.flex]}>{t('今日消耗')}</Text>
          <ChevronRight size={18} color={palette.muted} />
        </View>
        <Text style={daily.value}>{overview.loading ? '—' : dailyValue('calories', energy.value)} <Text style={daily.unit}>{t('千卡')}</Text></Text>
        <MetricChart metric={energy} />
      </Pressable>
      {overview.failed && <Pressable disabled={overview.refreshing} onPress={overview.retry} accessibilityRole="button">
        <Text style={ui.error}>{t('部分训练记录加载失败，已显示此设备可用的记录。')} {t('重试')}</Text>
      </Pressable>}
    </ScrollView>
  </>
}

type DailyPage = 'day' | 'calories' | 'diet'

function DailyTraining({ overview, today, targets, onTargetsChange, onClose, initial }: {
  overview: Overview; onClose: () => void; initial: DailyPage
  today: ActivityDay; targets: DailyGoalValues; onTargetsChange: (values: DailyGoalValues) => void
}) {
  const palette = usePalette()
  const daily = dailyFor(palette)
  const ui = detailStylesFor(palette)
  const { t } = useTranslation()
  const [selected, setSelected] = useState(overview.time)
  const catalog = useSportMachines()
  const [picking, setPicking] = useState(false)
  const [detail, setDetail] = useState<ActivityField | undefined>(initial === 'calories' ? 'calories' : undefined)
  const [goals, setGoals] = useState(false)
  const [record, setRecord] = useState<string>()
  const week = activityWeek(overview.counted, startOfWeek(selected), targets)
  const current = week[(selected.getDay() + 6) % 7]
  const previous = dayOffset(selected, -1)
  const next = dayOffset(selected, 1)
  const metric = current.metrics.find(item => item.key === detail)
  const records = metric?.key === 'steps'
    ? current.items.filter(item => activityValue(item, 'steps') !== undefined) : current.items

  function back() {
    if (record) setRecord(undefined)
    else if (goals) setGoals(false)
    else if (picking) setPicking(false)
    else if (detail !== undefined && initial !== 'calories') setDetail(undefined)
    else onClose()
  }

  return <Modal animationType="slide" onRequestClose={back}>
    <SafeAreaView style={ui.screen}>
      {record ? <RecordDetail inline key={record} selected={record} overview={overview} onClose={back} />
        : goals ? <DailyGoals onClose={back} onChange={onTargetsChange} />
        : initial === 'diet' && !detail ? <DietDetail overview={overview} today={today} onBack={back}
          onCalories={() => { setSelected(overview.time); setDetail('calories') }} />
        : <>
        <DetailHeader dark={palette.dark} surface="page" title={metric ? t(dailyLabels[metric.key].name) : recordDate(selected)} onBack={back}
          right={!metric ? <>
            <Pressable style={daily.button} accessibilityRole="button" accessibilityLabel={t('选择日期')}
              onPress={() => setPicking(value => !value)}><ClipboardList size={23} color={palette.text} strokeWidth={1.7} /></Pressable>
            <Pressable style={daily.button} accessibilityRole="button" accessibilityLabel={t('每日目标')}
              onPress={() => { setPicking(false); setGoals(true) }}><Settings size={23} color={palette.text} strokeWidth={1.7} /></Pressable>
          </> : undefined} />
        {picking && <>
          <DateTimePicker themeVariant={palette.dark ? 'dark' : 'light'} value={selected} maximumDate={overview.time} mode="date"
            display={Platform.OS === 'ios' ? 'spinner' : 'default'}
            onChange={(event, date) => {
              if (Platform.OS !== 'ios') setPicking(false)
              if (date && event.type === 'set') setSelected(date)
            }} />
          {Platform.OS === 'ios' && <Pressable accessibilityRole="button" style={ui.secondary} onPress={() => setPicking(false)}>
            <Text style={ui.secondaryText}>{t('确定')}</Text>
          </Pressable>}
        </>}
        <ScrollView key={metric?.key ?? 'day'} contentContainerStyle={daily.page} showsVerticalScrollIndicator={false}>
          {overview.failed && <Pressable disabled={overview.refreshing} onPress={overview.retry} accessibilityRole="button">
            <Text style={ui.error}>{t('部分训练记录加载失败，已显示此设备可用的记录。')} {t(overview.refreshing ? '正在加载…' : '重试')}</Text>
          </Pressable>}
          {metric ? <>
            <View style={ui.card}>
              <View style={daily.dateControls}>
                <Pressable accessibilityRole="button" accessibilityLabel={recordDate(previous)} style={daily.button} onPress={() => setSelected(previous)}>
                  <ChevronLeft size={20} color={palette.text} />
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={t('选择日期')} style={daily.datePicker} onPress={() => setPicking(value => !value)}>
                  <Text style={ui.section}>{recordDate(selected)}</Text>
                  <CalendarDays size={17} color={palette.muted} />
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={recordDate(next)} style={daily.button} disabled={next > overview.time}
                  onPress={() => setSelected(next)}>
                  <ChevronRight size={20} color={next > overview.time ? palette.line : palette.text} />
                </Pressable>
              </View>
              <Text style={daily.value}>{overview.loading ? '—' : dailyValue(metric.key, metric.value)} <Text style={daily.unit}>{t(dailyLabels[metric.key].unit)}</Text></Text>
              {!overview.loading && <MetricChart metric={metric} />}
            </View>
            {(metric.key !== 'steps' || records.length > 0) && <>
              <Text style={ui.section}>{t('运动记录')}</Text>
              {!records.length && <Text style={ui.muted}>{t(overview.loading ? '正在加载…' : '还没有这类训练记录')}</Text>}
              {records.map(item => {
                const date = new Date(item.date)
                const name = t(sportName(catalog, item.machine))
                return <Pressable accessibilityRole="button" key={recordKey(item)} style={[ui.card, ui.row]}
                  onPress={() => { setPicking(false); setRecord(recordKey(item)) }}>
                  <View style={daily.flex}>
                    <Text style={ui.section}>{name}</Text>
                    {!!item.bluetoothName && <Text style={ui.muted} numberOfLines={1} ellipsizeMode="middle">
                      {t('蓝牙名称')}  {item.bluetoothName}
                    </Text>}
                    <Text style={ui.muted}>{clockLabel(date)}</Text>
                  </View>
                  <Text style={daily.unit}>{dailyValue(metric.key, activityValue(item, metric.key))} {t(dailyLabels[metric.key].unit)}</Text>
                  <ChevronRight size={16} color={palette.muted} />
                </Pressable>
              })}
            </>}
          </> : <>
            <View style={daily.week}>
              {week.map(({ date, metrics }, i) => <Pressable key={i} style={daily.day} accessibilityRole="button"
                accessibilityLabel={recordDate(date)} accessibilityState={{ selected: current.date === date }}
                disabled={date > overview.time} onPress={() => setSelected(date)}>
                <Text style={[daily.weekday, current.date === date && daily.selected]}>{t(['一', '二', '三', '四', '五', '六', '日'][i])}</Text>
                <Rings size={35} values={metrics} />
              </Pressable>)}
            </View>
            <View style={daily.center}><Rings size={200} values={current.metrics} /></View>
            {current.metrics.map(({ key, value, hours }, index) => {
              const { name, unit } = dailyLabels[key]
              const color = rings[index].color
              return <Pressable key={key} accessibilityRole="button" style={[ui.card, daily.card]}
                onPress={() => setDetail(key)}>
                <View style={daily.top}>
                  <MetricIcon kind={key === 'durationSec' ? 'minutes' : key} />
                  <ChevronRight size={17} color={palette.muted} />
                </View>
                <View style={daily.bottom}>
                  <View style={daily.flex}>
                    <Text style={daily.label}>{t(name)}</Text>
                    <Text style={daily.value} numberOfLines={1} adjustsFontSizeToFit>
                      {overview.loading ? '—' : dailyValue(key, value)} <Text style={daily.unit}>{t(unit)}</Text>
                    </Text>
                  </View>
                  <HourBars hours={hours} color={color} />
                </View>
              </Pressable>
            })}
          </>}
        </ScrollView>
      </>}
    </SafeAreaView>
  </Modal>
}

export default function Health(props: Props) {
  const owner = isCloudAuthed() ? getSessionUser()?.id ?? null : null
  return <HealthPage key={owner} {...props} owner={owner} />
}

function HealthPage({ navigate, owner }: Props & { owner: string | null }) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const daily = dailyFor(palette)
  const { t, i18n } = useTranslation()
  const overview = useSportOverview(owner, false, !!owner)
  const { loading, time } = overview
  const [targets, setTargets] = useState(() => readDailyGoals(owner))
  const today = activityWeek(overview.counted, startOfWeek(time), targets)[overview.todayIndex]
  const { metrics } = today
  const [dailyOpen, setDailyOpen] = useState<DailyPage>()
  const calories = loading ? '—' : dailyValue('calories', metrics[0].value)

  return <View style={styles.page}>
    <ShowHeader title={t('健康')} onProfile={() => navigate('profile')} />
    {loading ? <View style={styles.loading} accessible accessibilityLabel={t('正在加载…')} accessibilityState={{ busy: true }}>
      {[0, 1, 2].map(i => <View key={i} style={styles.placeholder} />)}
    </View> : <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl tintColor={palette.muted} refreshing={overview.refreshing} onRefresh={overview.retry} />}>
      {overview.failed && <Pressable disabled={overview.refreshing} onPress={overview.retry} accessibilityRole="button">
        <Text style={styles.notice}>{t('部分训练记录加载失败，已显示此设备可用的记录。')} {t('重试')}</Text>
      </Pressable>}
      <Pressable accessibilityRole="button" onPress={() => setDailyOpen('day')} style={styles.card}>
        <Heading icon={<Rings size={16} />} label={t('每日目标')} />
        <View style={styles.rings}><Rings size={160} values={metrics} /></View>
        <View style={styles.metrics}>
          {metrics.map(({ key, value, target }, i) => <View style={styles.metric} key={key}>
            <Text style={styles.label}>{t(dailyLabels[key].name)}</Text>
            <Text style={[styles.number, { color: rings[i].color }]} numberOfLines={1} adjustsFontSizeToFit>{dailyValue(key, value)}</Text>
            <Text style={styles.target} numberOfLines={1} adjustsFontSizeToFit>/{(key === 'durationSec' ? target / 60 : target).toLocaleString(i18n.language)} {t(dailyLabels[key].unit)}</Text>
          </View>)}
        </View>
      </Pressable>

      <Pressable style={styles.card} accessibilityRole="button" onPress={() => setDailyOpen('diet')}>
        <Heading icon={<UtensilsCrossed size={16} color="#11c640" />} label={t('饮食')} />
        <View style={styles.totals}>
          <View style={styles.stats}>
            <View style={styles.stat}>
              <Text style={styles.muted}>{t('今日摄入')}</Text>
              <View style={styles.statRow}>
                <Apple size={14} color="#20c749" fill="#20c749" />
                <Text style={styles.statValue}>— <Text style={daily.unit}>{t('千卡')}</Text></Text>
              </View>
            </View>
            <View style={styles.stat}>
              <Text style={styles.muted}>{t('今日消耗')}</Text>
              <View style={styles.statRow}>
                <Flame size={16} color="#ff6e1a" fill="#ff6e1a" />
                <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit>{calories} <Text style={daily.unit}>{t('千卡')}</Text></Text>
              </View>
            </View>
          </View>
          <View style={styles.energy}>
            <Text style={styles.energyValue}>—</Text>
            <Text style={styles.muted}>{t('还可摄入')}</Text>
          </View>
        </View>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={() => setDailyOpen('calories')} style={styles.card}>
        <Heading icon={<Flame color="#ff6e1a" fill="#ff6e1a" size={16} />} label={t('热量')} />
        <View style={styles.chart}>
          <Text style={daily.value}>{calories} <Text style={daily.unit}>{t('千卡')}</Text></Text>
          <HourBars hours={metrics[0].hours} color={rings[0].color} />
        </View>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={() => navigate('records')} style={styles.card}>
        <Heading icon={<ClipboardList size={16} color="#fb2637" />} label={t('运动记录')} />
      </Pressable>
    </ScrollView>}
    {dailyOpen && <DailyTraining overview={overview} today={today} targets={targets} onTargetsChange={setTargets}
      onClose={() => setDailyOpen(undefined)} initial={dailyOpen} />}
  </View>
}

const dailyFor = themedStyles(palette => StyleSheet.create({
  empty: { alignItems: 'center', justifyContent: 'center', gap: 16, paddingVertical: 48 },
  page: { paddingHorizontal: 15, paddingTop: 7, paddingBottom: 24, gap: 10 },
  dateControls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  datePicker: { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 8 },
  button: { width: 36, height: 44, justifyContent: 'center', alignItems: 'center' },
  week: { flexDirection: 'row', marginHorizontal: -6, justifyContent: 'space-around' },
  day: { flex: 1, alignItems: 'center', gap: 7 },
  weekday: { fontSize: 11, lineHeight: 20, color: palette.muted, minWidth: 20, borderRadius: 10, textAlign: 'center' },
  selected: { backgroundColor: palette.subtle },
  center: { alignItems: 'center', paddingTop: 37, paddingBottom: 30 },
  caption: { color: palette.muted, fontSize: 10, lineHeight: 14 },
  card: { minHeight: 136, padding: 17, borderRadius: 17, justifyContent: 'space-between' },
  top: { flexDirection: 'row', justifyContent: 'space-between' },
  bottom: { flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  label: { fontSize: 14, fontWeight: '700', color: palette.text },
  flex: { flex: 1, gap: 9 },
  value: { fontSize: 24, fontWeight: '800', color: palette.text },
  unit: { fontSize: 12, fontWeight: '500', color: palette.text },
  spark: { flex: 1 },
  bars: { height: 44, flexDirection: 'row', paddingHorizontal: '8%', alignItems: 'flex-end', gap: 1,
    borderBottomWidth: StyleSheet.hairlineWidth, borderColor: palette.line },
  barsLarge: { height: 195, gap: 3, paddingHorizontal: 4 },
  bar: { flex: 1, borderTopLeftRadius: 4, borderTopRightRadius: 4, minHeight: 4 },
  axis: { flexDirection: 'row', justifyContent: 'space-between' },
}))

const stylesFor = themedStyles(palette => StyleSheet.create({
  page: { flex: 1, backgroundColor: palette.page },
  loading: { paddingHorizontal: 15, paddingTop: 18, gap: 15, overflow: 'hidden' },
  placeholder: { height: 220, backgroundColor: palette.subtle, borderRadius: 10 },
  content: { paddingHorizontal: 15, paddingTop: 23, paddingBottom: 24, gap: 12 },
  card: { backgroundColor: palette.card, borderRadius: 17 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 65, paddingHorizontal: 17 },
  title: { color: palette.text, fontSize: 15, fontWeight: '900', flex: 1 },
  rings: { marginTop: 19, alignSelf: 'center' },
  metrics: { flexDirection: 'row', paddingHorizontal: 5, paddingTop: 31, paddingBottom: 37 },
  metric: { flex: 1, alignItems: 'center', gap: 6 },
  label: { color: palette.text, fontSize: 12, lineHeight: 18, fontWeight: '500' },
  number: { fontSize: 20, lineHeight: 25, fontWeight: '800', fontVariant: ['tabular-nums'] },
  target: { color: palette.muted, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  totals: { flexDirection: 'row', alignItems: 'center', paddingTop: 10, paddingBottom: 30, paddingHorizontal: '9%', gap: 8 },
  stats: { gap: 36, flex: 1, paddingLeft: 4 },
  stat: { gap: 7, alignItems: 'flex-start' },
  muted: { color: palette.muted, fontSize: 10, lineHeight: 15, textAlign: 'center' },
  statRow: { flexDirection: 'row', gap: 7, alignItems: 'center' },
  statValue: { flexShrink: 1, fontSize: 18, fontWeight: '700', color: palette.text },
  energy: { width: 142, maxWidth: '50%', aspectRatio: 1, borderRadius: 72, borderWidth: 5, borderColor: palette.line,
    alignItems: 'center', justifyContent: 'center', gap: 4, padding: 6 },
  energyValue: { color: palette.text, fontSize: 30, lineHeight: 36, fontWeight: '700' },
  chart: { flexDirection: 'row', alignItems: 'flex-end', gap: 18, paddingHorizontal: 18, paddingBottom: 20 },
  notice: { fontSize: 13, color: palette.accent, padding: 8 },
}))
