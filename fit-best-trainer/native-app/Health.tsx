import { useState, type ReactNode } from 'react'
import { Modal, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import DateTimePicker from '@react-native-community/datetimepicker'
import Svg, { Circle, G } from 'react-native-svg'
import CalendarDays from 'lucide-react-native/icons/calendar-days'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import ClipboardList from 'lucide-react-native/icons/clipboard-list'
import Flame from 'lucide-react-native/icons/flame'
import Footprints from 'lucide-react-native/icons/footprints'
import Timer from 'lucide-react-native/icons/timer'
import Settings from 'lucide-react-native/icons/settings'
import { useTranslation } from 'react-i18next'
import { WeekBars } from '../src/components/TrainingOverviewCharts'
import { useTrainingOverview } from '../src/hooks/useTrainingOverview'
import { MACHINE_MAP } from '../src/mock/data'
import { getSessionUser, isCloudAccount, isCloudAuthed } from '../src/utils/auth'
import { formatDate, formatDistance, formatDuration, startOfWeek } from '../src/utils/stats'
import { trainingWeekDetails, weeklyRings, type DailyField } from './healthMetrics'
import { isRaceRecord, recordKey, type RecordItem } from './recordDetails'
import { RaceRecordModal } from './Records'
import { ShowHeader } from './ShowHeader'
import { DetailHeader, detailStyles as ui } from './DetailUI'
import EditProfile from './EditProfile'

type Props = {
  navigate: (action: 'records' | 'goals' | 'reports' | 'profile' | 'account' | 'plan-history', record?: string) => void
}

const rings = [
  { radius: 71.5, track: '#fff0e8', color: '#ff6e1a' },
  { radius: 52, track: '#fffae9', color: '#ffcb26' },
  { radius: 32.5, track: '#ecf5ff', color: '#439cfe' },
]

function Rings({ size, values }: { size: number; values?: { progress: number }[] }) {
  return <Svg width={size} height={size} viewBox="0 0 160 160" accessible={false}>
    {rings.map(({ radius, track, color }, index) => {
      const progress = values ? values[index].progress : (3 - index) / 4
      const length = 2 * Math.PI * radius
      return <G key={color} fill="none" strokeWidth={17}>
        <Circle cx={80} cy={80} r={radius} stroke={track} />
        {progress > 0 && <Circle cx={80} cy={80} r={radius} stroke={color} strokeLinecap="round"
          transform="rotate(-90 80 80)" strokeDasharray={progress < 1 ? [length * progress, length] : undefined} />}
      </G>
    })}
  </Svg>
}

function Heading({ icon, label }: { icon: ReactNode; label: string }) {
  return <View style={styles.heading}>
    {icon}<Text style={styles.title}>{label}</Text><ChevronRight size={18} strokeWidth={2} color="#949494" />
  </View>
}

const dailyLabels = {
  calories: { name: '热量', unit: '千卡', Icon: Flame },
  distanceM: { name: '距离', unit: '公里', Icon: Footprints },
  durationSec: { name: '时间', unit: '分钟', Icon: Timer },
}

function dailyValue(key: DailyField, value: number) {
  if (key === 'distanceM') return Number((value / 1000).toFixed(3))
  if (key === 'durationSec') return Number((value / 60).toFixed(2))
  return Number(value.toFixed(1))
}

const pad = (value: number) => String(value).padStart(2, '0')
const dayTitle = (date: Date) => [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('.')

function HourBars({ hours, color, large = false }: { hours: number[]; color: string; large?: boolean }) {
  const peak = Math.max(...hours, 1)
  return <View style={large ? undefined : daily.spark}>
    <View style={[daily.bars, large && daily.barsLarge]}>
      {hours.map((value, index) => <View key={index} style={[daily.bar, {
        height: value > 0 ? `${100 * value / peak}%` : 4, backgroundColor: value > 0 ? color : '#eee',
      }]} />)}
    </View>
    <View style={daily.axis}>
      {(large ? ['00:00', '06:00', '12:00', '18:00', '24:00'] : ['00:00', '24:00']).map(time =>
        <Text key={time} style={daily.caption}>{time}</Text>)}
    </View>
  </View>
}

function useHealthRecord(records: RecordItem[], navigate: Props['navigate']) {
  const [key, setKey] = useState<string>()
  const selected = key ? records.find(item => recordKey(item) === key) : undefined
  function open(item: RecordItem) {
    if (isRaceRecord(item)) setKey(recordKey(item))
    else navigate('records', recordKey(item))
  }
  return { open, modal: isRaceRecord(selected) && <RaceRecordModal session={selected} onClose={() => setKey(undefined)} /> }
}

// 赛事摘要和力量记录没有消耗读数，汇总时补的 0 不代表实际测量值。
const missingEnergy = (items: RecordItem[]) => items.length > 0 && items.every(item => item.app !== 'cardio' && !item.calories)

function DailyTraining({ overview, navigate, onClose }: Props & { overview: ReturnType<typeof useTrainingOverview>; onClose: () => void }) {
  const { t } = useTranslation()
  const [selected, setSelected] = useState(overview.time)
  const [picking, setPicking] = useState(false)
  const [editing, setEditing] = useState(false)
  const [detail, setDetail] = useState<number>()
  const week = trainingWeekDetails(overview.counted, startOfWeek(selected))
  const current = week[(selected.getDay() + 6) % 7]
  const record = useHealthRecord(current.items, navigate)
  const noEnergy = missingEnergy(current.items)
  const metric = detail === undefined ? undefined : current.metrics[detail]

  function back() {
    if (picking) setPicking(false)
    else if (editing) setEditing(false)
    else if (detail !== undefined) setDetail(undefined)
    else onClose()
  }

  return <Modal animationType="slide" onRequestClose={back}>
    <SafeAreaView style={ui.screen}>
      {editing ? <EditProfile goals onClose={back} /> : <>
        <DetailHeader title={metric ? t(dailyLabels[metric.key].name) : dayTitle(selected)} onBack={back}
          right={!metric ? <>
            <Pressable style={daily.button} accessibilityRole="button" accessibilityLabel={t('选择日期')}
              onPress={() => setPicking(value => !value)}><CalendarDays size={23} color="#111" strokeWidth={1.7} /></Pressable>
            <Pressable style={daily.button} accessibilityRole="button" accessibilityLabel={t('本周目标')}
              onPress={() => {
                setPicking(false)
                if (isCloudAccount() && !isCloudAuthed()) navigate('account')
                else setEditing(true)
              }}><Settings size={23} color="#111" strokeWidth={1.7} /></Pressable>
          </> : undefined} />
        {picking && <>
          <DateTimePicker value={selected} maximumDate={overview.time} mode="date"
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
              <Text style={ui.muted}>{dayTitle(selected)}</Text>
              <Text style={daily.value}>{metric.key === 'calories' && noEnergy ? '—' : dailyValue(metric.key, metric.value)} <Text style={daily.unit}>{t(dailyLabels[metric.key].unit)}</Text></Text>
              <HourBars large hours={metric.hours} color={rings[detail!].color} />
              <Text style={ui.muted}>{t('按训练开始时间统计')}</Text>
            </View>
            <Text style={ui.section}>{t('训练记录')}</Text>
            {!current.items.length && <Text style={ui.muted}>{t('还没有这类训练记录')}</Text>}
            {current.items.map(item => {
              const date = new Date(item.date)
              const name = item.app === 'cardio' ? t(MACHINE_MAP[item.machine]?.name ?? item.machine)
                : item.app === 'strength' ? item.exerciseName : item.app.toUpperCase()
              return <Pressable accessibilityRole="button" key={recordKey(item)} style={[ui.card, ui.row]}
                onPress={() => record.open(item)}>
                <View style={daily.flex}>
                  <Text style={ui.section}>{name}</Text>
                  <Text style={ui.muted}>{pad(date.getHours())}:{pad(date.getMinutes())}</Text>
                </View>
                <Text style={daily.unit}>{(item.app === 'strength' && metric.key !== 'durationSec') || (metric.key === 'calories' && missingEnergy([item]))
                  ? '—' : dailyValue(metric.key, item[metric.key]) + ' ' + t(dailyLabels[metric.key].unit)}</Text>
                <ChevronRight size={16} color="#999" />
              </Pressable>
            })}
          </> : <>
            <View style={daily.week}>
              {week.map(({ date, metrics }, i) => <Pressable key={i} style={daily.day} accessibilityRole="button"
                accessibilityLabel={dayTitle(date)} accessibilityState={{ selected: current.date === date }}
                disabled={date > overview.time} onPress={() => setSelected(date)}>
                <Text style={[daily.weekday, current.date === date && daily.selected]}>{t(['一', '二', '三', '四', '五', '六', '日'][i])}</Text>
                <Rings size={35} values={metrics} />
              </Pressable>)}
            </View>
            <View style={daily.center}><Rings size={200} values={current.metrics} /></View>
            <Text style={[daily.caption, daily.explainer]}>{t('圆环表示当天占该周总量的比例')}</Text>
            {current.metrics.map(({ key, value, hours }, index) => {
              const { name, unit, Icon } = dailyLabels[key]
              const color = rings[index].color
              return <Pressable key={key} accessibilityRole="button" style={[ui.card, daily.card]} onPress={() => setDetail(index)}>
                <View style={daily.top}>
                  <Icon size={16} color={color} fill={key === 'calories' ? color : 'none'} />
                  <ChevronRight size={17} color="#929292" />
                </View>
                <View style={daily.bottom}>
                  <View style={daily.flex}>
                    <Text style={daily.label}>{t(name)}</Text>
                    <Text style={daily.value} numberOfLines={1} adjustsFontSizeToFit>
                      {overview.loading || (key === 'calories' && noEnergy) ? '—' : dailyValue(key, value)} <Text style={daily.unit}>{t(unit)}</Text>
                    </Text>
                  </View>
                  <HourBars hours={hours} color={color} />
                </View>
              </Pressable>
            })}
          </>}
        </ScrollView>
        {record.modal}
      </>}
    </SafeAreaView>
  </Modal>
}

export default function Health({ navigate }: Props) {
  const { t, i18n } = useTranslation()
  const user = getSessionUser()
  const expired = isCloudAccount() && !isCloudAuthed()
  const overview = useTrainingOverview(user?.id ?? null, expired)
  const metrics = weeklyRings(overview, user)
  const { weekly, loading } = overview
  const recent = overview.all.slice(0, 3)
  const record = useHealthRecord(overview.all, navigate)
  const [dailyOpen, setDailyOpen] = useState(false)

  return <View style={styles.page}>
    <ShowHeader title={t('健康')} onProfile={() => navigate('profile')} />
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={loading || overview.refreshing} onRefresh={overview.retry} />}>
      {expired && <Pressable onPress={() => navigate('account')} accessibilityRole="button">
        <Text style={styles.notice}>{t('登录已过期，重新登录后继续同步训练记录')}</Text>
      </Pressable>}
      {overview.failed && <Pressable disabled={overview.refreshing} onPress={overview.retry} accessibilityRole="button">
        <Text style={styles.notice}>{t('部分训练记录加载失败，已显示此设备可用的记录。')} {t('重试')}</Text>
      </Pressable>}
      <Pressable accessibilityRole="button" onPress={() => setDailyOpen(true)} style={styles.card}>
        <Heading icon={<Rings size={16} />} label={t('本周目标')} />
        <View style={styles.rings}><Rings size={160} values={metrics} /></View>
        <View style={styles.metrics}>
          {metrics.map(({ label, value, target, unit }, i) => <View style={styles.metric} key={label}>
            <Text style={styles.label}>{t(label)}</Text>
            <Text style={[styles.number, { color: rings[i].color }]}>{loading ? '—' : value}</Text>
            <Text style={styles.target}>{target ? `/${target} ${t(unit)}` : t('设置目标')}</Text>
          </View>)}
        </View>
      </Pressable>

      <Pressable accessibilityRole="button" style={styles.card} onPress={() => navigate('records')}>
        <Heading icon={<Footprints size={16} color="#11c640" />} label={t('本周训练')} />
        <View style={styles.totals}>
          <View style={styles.stats}>
            <View style={styles.stat}>
              <Text style={styles.muted}>{t('总距离')}</Text>
              <View style={styles.statRow}>
                <Footprints size={16} color="#20c749" />
                <Text style={styles.statValue}>{loading ? '—' : formatDistance(weekly.distanceM)}</Text>
              </View>
            </View>
            <View style={styles.stat}>
              <Text style={styles.muted}>{t('总时长')}</Text>
              <View style={styles.statRow}>
                <Timer size={16} color="#ff6e1a" />
                <Text style={styles.statValue}>{loading ? '—' : formatDuration(weekly.durationSec)}</Text>
              </View>
            </View>
          </View>
          <View style={styles.energy}>
            <Text numberOfLines={1} adjustsFontSizeToFit style={styles.energyValue}>
              {loading || missingEnergy(overview.week) ? '—' : Math.round(weekly.calories).toLocaleString(i18n.language)}
            </Text>
            <Text style={styles.muted}>{t('总消耗')} (kcal)</Text>
          </View>
        </View>
      </Pressable>

      <View style={styles.card}>
        <Pressable accessibilityRole="button" onPress={() => navigate('records')}>
          <Heading icon={<Flame color="#ff6e1a" fill="#ff6e1a" size={16} />} label={t('训练记录')} />
          <View style={styles.chart}>
            <WeekBars values={overview.dayCounts} labels={['一', '二', '三', '四', '五', '六', '日'].map(day => t(day))}
              todayIndex={overview.todayIndex} />
          </View>
        </Pressable>
        {recent.map(item => <Pressable accessibilityRole="button" key={recordKey(item)} style={styles.workout}
          onPress={() => record.open(item)}>
          <View style={styles.workoutName}>
            <Text style={styles.label}>{item.app === 'cardio' ? t(MACHINE_MAP[item.machine]?.name ?? item.machine)
              : item.app === 'strength' ? item.exerciseName : item.app.toUpperCase()}</Text>
            <Text style={styles.muted}>{formatDate(item.date)} · {formatDuration(item.durationSec)} · {formatDistance(item.distanceM)}</Text>
          </View>
          <ChevronRight size={16} color="#949494" />
        </Pressable>)}
      </View>
      <Pressable accessibilityRole="button" style={styles.card} onPress={() => navigate('reports')}>
        <Heading icon={<ClipboardList size={16} color="#439cfe" />} label={t('体测记录')} />
      </Pressable>
      <Pressable accessibilityRole="button" style={styles.card} onPress={() => navigate('plan-history')}>
        <Heading icon={<CalendarDays size={16} color="#706df5" />} label={t('计划训练记录')} />
      </Pressable>
    </ScrollView>
    {record.modal}
    {dailyOpen && <DailyTraining overview={overview} navigate={navigate} onClose={() => setDailyOpen(false)} />}
  </View>
}

const daily = StyleSheet.create({
  page: { paddingHorizontal: 15, paddingTop: 13, paddingBottom: 24, gap: 10 },
  button: { width: 36, height: 44, justifyContent: 'center', alignItems: 'center' },
  week: { flexDirection: 'row', marginHorizontal: -6, justifyContent: 'space-around' },
  day: { flex: 1, alignItems: 'center', gap: 7 },
  weekday: { fontSize: 11, lineHeight: 20, color: '#989898', minWidth: 20, borderRadius: 10, textAlign: 'center' },
  selected: { backgroundColor: '#efefef' },
  center: { alignItems: 'center', paddingTop: 37 },
  caption: { color: '#979797', fontSize: 10, lineHeight: 14 },
  explainer: { textAlign: 'center', marginVertical: 3 },
  card: { minHeight: 136, padding: 17, justifyContent: 'space-between' },
  top: { flexDirection: 'row', justifyContent: 'space-between' },
  bottom: { flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  label: { fontSize: 14, fontWeight: '700', color: '#151719' },
  flex: { flex: 1, gap: 9 },
  value: { fontSize: 24, fontWeight: '800', color: '#151719' },
  unit: { fontSize: 12, fontWeight: '500', color: '#151719' },
  spark: { flex: 1 },
  bars: { height: 44, flexDirection: 'row', paddingHorizontal: '6%', alignItems: 'flex-end', gap: 1,
    borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#ddd' },
  barsLarge: { height: 195, gap: 3, paddingHorizontal: 4 },
  bar: { flex: 1, borderTopLeftRadius: 4, borderTopRightRadius: 4, minHeight: 4 },
  axis: { flexDirection: 'row', justifyContent: 'space-between' },
})

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#f8f8f8' },
  content: { paddingHorizontal: 15, paddingTop: 23, paddingBottom: 24, gap: 12 },
  card: { backgroundColor: '#fff', borderRadius: 17 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 65, paddingHorizontal: 17 },
  title: { color: '#191b1d', fontSize: 15, fontWeight: '900', flex: 1 },
  rings: { marginTop: 19, alignSelf: 'center' },
  metrics: { flexDirection: 'row', paddingHorizontal: 5, paddingTop: 31, paddingBottom: 37 },
  metric: { flex: 1, alignItems: 'center', gap: 6 },
  label: { color: '#191b1d', fontSize: 12, lineHeight: 18, fontWeight: '500' },
  number: { fontSize: 20, lineHeight: 25, fontWeight: '800', fontVariant: ['tabular-nums'] },
  target: { color: '#949494', fontSize: 13, lineHeight: 19, textAlign: 'center' },
  totals: { flexDirection: 'row', alignItems: 'center', paddingTop: 10, paddingBottom: 30, paddingHorizontal: '9%', gap: 8 },
  stats: { gap: 36, flex: 1, paddingLeft: 4 },
  stat: { gap: 7, alignItems: 'flex-start' },
  muted: { color: '#949494', fontSize: 10, lineHeight: 15, textAlign: 'center' },
  statRow: { flexDirection: 'row', gap: 7, alignItems: 'center' },
  statValue: { flexShrink: 1, fontSize: 18, fontWeight: '700', color: '#191b1d' },
  energy: { width: 142, maxWidth: '50%', aspectRatio: 1, borderRadius: 72, borderWidth: 5, borderColor: '#f8f8f8',
    alignItems: 'center', justifyContent: 'center', gap: 4, padding: 6 },
  energyValue: { color: '#191b1d', fontSize: 30, lineHeight: 36, fontWeight: '700' },
  chart: { paddingHorizontal: 18, paddingBottom: 20 },
  workout: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, marginHorizontal: 17,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#e9e9e9' },
  workoutName: { flex: 1, alignItems: 'flex-start', gap: 4 },
  notice: { fontSize: 13, color: '#b74122', padding: 8 },
})
