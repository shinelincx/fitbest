import { themedStyles, usePalette } from './appTheme'
import { useState } from 'react'
import { Modal, Pressable, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import ArrowLeft from 'lucide-react-native/icons/arrow-left'
import Ellipsis from 'lucide-react-native/icons/ellipsis'
import type { MachineType } from '../src/types'
import { getSessionUser } from '../src/utils/auth'
import { loadJSON } from '../src/utils/storage'
import { DetailHeader, detailStylesFor } from './DetailUI'
import { Avatar, MachinePicker } from './ProfileRanking'
import { YearRecords } from './ReportYear'
import { ReportArt } from './ReportArt'
import { DailyTargets, Preferences, Radar, ReportChart } from './ReportCharts'
import { reportMetrics, reportStart, type ReportPeriod } from './reportMetrics'
import { recordMachines, selectedSport } from './showMachines'
import type { useSportOverview } from './useSportOverview'
import { useSportMachines } from './useSportMachines'

type Overview = ReturnType<typeof useSportOverview>
const reports = [
  { period: 'week', title: '每周总结', color: '#34cbb8', dark: '#126e65' },
  { period: 'month', title: '月度总结', color: '#54a6ee', dark: '#235e95' },
  { period: 'year', title: '年度总结', color: '#907efb', dark: '#5642a6' },
] as const
type Report = typeof reports[number]

function useReportLabel() {
  const { t } = useTranslation()
  return (period: ReportPeriod, date: Date, compact = false) => {
    const year = date.getFullYear()
    if (period === 'year') return String(year)
    if (period === 'month') return t('{{month}}月 {{year}}', { month: date.getMonth() + 1, year })
    const last = new Date(date)
    last.setDate(last.getDate() + 6)
    const stamp = (day: Date) => [day.getMonth() + 1, day.getDate()].map(n => String(n).padStart(2, '0')).join(compact ? '.' : '-')
    return stamp(date) + (!compact && year !== last.getFullYear() ? ' ' + year : '') + ' - ' + stamp(last)
      + (compact ? '' : ' ' + last.getFullYear())
  }
}

export default function ProfileReport({ onClose, overview }: { onClose: () => void; overview: Overview }) {
  const palette = usePalette()
  const ui = detailStylesFor(palette)
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  const label = useReportLabel()
  const [report, setReport] = useState<Report>()
  const back = () => report ? setReport(undefined) : onClose()
  return <Modal visible animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={back}>
    {report ? <ReportDetail report={report} overview={overview} onBack={back}/> :
      <SafeAreaView style={styles.list}>
        <DetailHeader dark={palette.dark} title={t('运动报告')} onBack={back}/>
        <ScrollView style={ui.screen} contentContainerStyle={styles.cards} showsVerticalScrollIndicator={false}>
          {reports.map(item => <Pressable key={item.period} accessibilityRole="button" onPress={() => setReport(item)}
            style={({ pressed }) => [styles.cover, { backgroundColor: palette.dark ? item.dark : item.color, opacity: pressed ? 0.82 : 1 }]}>
            <View style={styles.copy}>
              <Text numberOfLines={2} adjustsFontSizeToFit style={styles.coverTitle}>{t(item.title)}</Text>
              <Text numberOfLines={1} adjustsFontSizeToFit style={styles.coverDate}>
                {label(item.period, reportStart(item.period, overview.time), true)}
              </Text>
            </View>
            <ReportArt period={item.period}/>
          </Pressable>)}
        </ScrollView>
      </SafeAreaView>}
  </Modal>
}

function ReportDetail({ report, overview, onBack }: { report: Report; overview: Overview; onBack: () => void }) {
  const palette = usePalette()
  const ui = detailStylesFor(palette)
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  const label = useReportLabel()
  const user = getSessionUser()
  const { period, color } = report
  const [choice, setChoice] = useState<MachineType>(() => user ? loadJSON('fitbest:sport-machine:' + user.id, 'spin') : 'spin')
  const [date, setDate] = useState<string>()
  const [picker, setPicker] = useState<'machine' | 'date'>()
  const [scrolled, setScrolled] = useState(false)
  const machines = recordMachines(useSportMachines(), overview.counted)
  const machine = selectedSport(machines, choice)
  const start = reportStart(period, overview.time)
  const stamp = date ?? String(start.getTime())
  const current = reportMetrics(overview.counted, machine?.type, period, new Date(Number(stamp)))
  const previous = reportMetrics(overview.counted, machine?.type, period, reportStart(period, current.start, -1))
  const loading = overview.loading || !machine || (overview.failed && !current.totals.count)
  const ink = scrolled ? palette.text : '#fff'
  const band = palette.dark ? report.dark : color
  const backgroundColor = scrolled ? palette.card : band
  function dateOptions() {
    // Keep the previous year browsable and include older periods with actual records.
    const recent = period === 'week' ? 52 : period === 'month' ? 12 : 1
    const times = new Set(Array.from({ length: recent + 1 }, (_, i) => reportStart(period, start, -i).getTime()))
    for (const item of overview.counted) times.add(reportStart(period, new Date(item.date)).getTime())
    return [...times].sort((a, b) => a - b).map(time => ({
      type: String(time), name: label(period, new Date(time)),
    }))
  }
  return <SafeAreaView edges={['left', 'right', 'bottom']} style={ui.screen}>
    <StatusBar barStyle={palette.dark || !scrolled ? 'light-content' : 'dark-content'}/>
    <SafeAreaView edges={['top']} style={{ backgroundColor }}>
      <View style={styles.top}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('返回')} style={styles.icon} onPress={onBack}>
          <ArrowLeft color={ink} size={26} strokeWidth={2.4}/>
        </Pressable>
        <Pressable accessibilityRole="button" style={styles.headerTitle} disabled={!machine} onPress={() => setPicker('machine')}>
          <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.headerText, { color: ink }]}>{t(machine?.name ?? '运动报告')}</Text>
          {machine && <View style={[styles.triangle, { borderTopColor: ink }]}/>}
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={t('更多')} style={styles.icon} disabled>
          <Ellipsis size={27} color={ink} strokeWidth={4}/>
        </Pressable>
      </View>
    </SafeAreaView>
    <ScrollView scrollEventThrottle={32} onScroll={e => setScrolled(e.nativeEvent.contentOffset.y >= 155)}
      showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
      <View style={[styles.band, { backgroundColor: band }]}/>
      <View style={styles.hero}>
        <View style={styles.period}>
          <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit style={styles.title}>{t(report.title)}</Text>
          <Pressable accessibilityRole="button" hitSlop={8} style={styles.pill} onPress={() => setPicker('date')}>
            <Text numberOfLines={1} adjustsFontSizeToFit style={styles.coverDate}>{label(period, current.start)}</Text>
            <View style={styles.triangle}/>
          </Pressable>
        </View>
        <View style={styles.user}>
          <Avatar size={68} background={palette.dark ? palette.subtle : "#cef6f6"} color="#20b6ba" uri={user?.avatar}/>
          <Text numberOfLines={1} adjustsFontSizeToFit style={styles.name}>{user?.nickname || '—'}</Text>
        </View>
      </View>
      <View style={styles.body}>
        <Radar {...{ current, previous, color, loading }}/>
        {(!overview.online || overview.failed) && <Pressable accessibilityRole="button" onPress={overview.retry} disabled={overview.refreshing}>
          <Text style={ui.muted}>{t(!overview.online ? '当前离线，显示此设备可用的训练记录。' :
            '部分训练记录加载失败，已显示此设备可用的记录。')} {t('重试')}</Text>
        </Pressable>}
        <ReportChart {...{ period, current, previous, color, loading }}/>
        {period === 'year' ? <YearRecords {...{ current, overview, loading }} machine={machine?.type}/> :
          <DailyTargets {...{ current, period, loading }}/>}
        <Preferences {...{ current, color, loading }}/>
      </View>
    </ScrollView>
    {picker === 'machine' && machine && <MachinePicker catalog={machines} value={machine.type}
      onSelect={setChoice} onClose={() => setPicker(undefined)}/>}
    {picker === 'date' && <MachinePicker catalog={dateOptions()} value={stamp} onSelect={setDate} onClose={() => setPicker(undefined)}/>}
  </SafeAreaView>
}

const stylesFor = themedStyles(palette => StyleSheet.create({
  list: { flex: 1, backgroundColor: palette.card },
  cards: { padding: 15, gap: 15 },
  cover: { minHeight: 120, paddingVertical: 12, paddingHorizontal: 20, borderRadius: 10,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  copy: { flex: 1, gap: 5 },
  coverTitle: { fontSize: 18, fontWeight: '700', color: 'white' },
  coverDate: { flexShrink: 1, fontSize: 13, color: 'white', fontWeight: '500', includeFontPadding: false },
  top: { height: 56, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  icon: { width: 45, height: 48, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 6 },
  headerText: { fontSize: 18, fontWeight: '500', flexShrink: 1 },
  triangle: { borderTopWidth: 4, borderLeftWidth: 3.5, borderRightWidth: 3.5, borderColor: 'transparent', borderTopColor: '#fff' },
  scroll: { paddingBottom: 50 },
  band: { position: 'absolute', top: 0, left: 0, right: 0, height: 256 },
  hero: { height: 162, paddingLeft: 16, paddingRight: 37, flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  period: { flex: 1, alignItems: 'flex-start', paddingTop: 30, gap: 12 },
  title: { fontSize: 24, fontWeight: '700', color: '#fff' },
  pill: { paddingHorizontal: 9, minHeight: 27, gap: 6, flexDirection: 'row', alignItems: 'center', borderRadius: 18, backgroundColor: '#ffffff42' },
  user: { alignItems: 'flex-end', maxWidth: '32%', paddingTop: 9, gap: 12 },
  name: { fontSize: 23, fontWeight: '800', color: '#fff' },
  body: { paddingHorizontal: 15, gap: 20 },
}))
