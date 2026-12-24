import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import type { MachineSession, MachineType } from '../src/types'
import { cadenceDisplay } from '../src/utils/cadence'
import { formatTime } from '../src/utils/format'
import { Medal } from './ProfileAwards'
import { distanceGoals } from './reportMilestones'
import { RecordDetail } from './Records'
import type { reportMetrics } from './reportMetrics'
import type { useSportOverview } from './useSportOverview'

export function YearRecords({ current, overview, loading, machine }: {
  current: ReturnType<typeof reportMetrics>
  overview: ReturnType<typeof useSportOverview>
  loading: boolean
  machine?: MachineType
}) {
  const { t } = useTranslation()
  const [record, setRecord] = useState<string>()
  const { start, totals, sessions } = current
  const year = start.getFullYear()
  const last = year === overview.time.getFullYear() ? overview.time : new Date(year, 11, 31)
  const elapsedDays = Math.round((Date.UTC(year, last.getMonth(), last.getDate()) - Date.UTC(year, 0, 1)) / 86400000) + 1
  const cadence = cadenceDisplay(machine ?? 'spin')
  let duration = 0, weighted = 0
  let longest: MachineSession | undefined
  let farthest: MachineSession | undefined
  for (const row of sessions) {
    if (row.durationSec > (longest?.durationSec ?? 0)) longest = row
    if (Number.isFinite(row.distanceM) && row.distanceM > (farthest?.distanceM ?? 0)) farthest = row
    if (row.cadence > 0 && Number.isFinite(row.cadence)) {
      weighted += row.cadence * row.durationSec
      duration += row.durationSec
    }
  }
  const stats = [
    { label: t('运动频率'), value: (totals.count / Math.max(1, elapsedDays / 7)).toFixed(1), unit: t('次/周') },
    { label: t('公里'), value: totals.count ? (totals.distanceM / 1000 / totals.count).toFixed(1) : '—', unit: t('公里/次') },
    { label: t('平均时间'), value: totals.count ? formatTime(totals.durationSec / totals.count) : '—', unit: '' },
    { label: t('平均{{label}}', { label: t(cadence.label) }), value: duration ? Math.round(weighted / duration) : '—', unit: cadence.unit },
    { label: t('最长运动距离'), value: farthest ? (farthest.distanceM / 1000).toFixed(2) : '—', unit: t('公里'), id: farthest?.id },
    { label: t('最长时间'), value: longest ? formatTime(longest.durationSec) : '—', unit: '', id: longest?.id },
  ]
  const milestones = loading ? [] : distanceGoals.filter(goal => totals.distanceM >= goal * 1000)
  return <>
    <View style={[styles.card, { minHeight: 352 }]}>
      <Text style={styles.title}>{t('我的记录')}</Text>
      <View style={styles.grid}>
        {stats.map(({ label, value, unit, id }) => <Pressable key={label} style={styles.item} disabled={!id || loading}
          accessibilityRole={id ? 'button' : undefined} onPress={() => id && setRecord('cardio:' + id)}>
          <View style={styles.row}>
            <Text style={styles.label} numberOfLines={1} adjustsFontSizeToFit>{label}</Text>
            {id && <ChevronRight size={15} color="#959595"/>}
          </View>
          <Text numberOfLines={1} adjustsFontSizeToFit style={styles.value}>
            {loading ? '—' : value}<Text style={styles.unit}>{unit && ' ' + unit}</Text>
          </Text>
        </Pressable>)}
      </View>
    </View>
    <View style={[styles.card, { minHeight: 228 }]}>
      <Text style={styles.title}>{t('我的成就')}</Text>
      <View style={styles.grid}>
        {(milestones.length ? milestones : distanceGoals.slice(0, 1)).map(goal =>
          <View key={goal} style={styles.badge}>
            <View style={styles.medal}><Medal kind="distance" goal={goal} achieved={milestones.includes(goal)}/></View>
            <Text style={styles.caption}>{t('{{distance}} 公里', { distance: goal })}</Text>
          </View>)}
      </View>
    </View>
    {record && <RecordDetail overview={overview} selected={record} onClose={() => setRecord(undefined)}/>}
  </>
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#fff', borderRadius: 18, paddingHorizontal: 21, paddingTop: 26, paddingBottom: 22, gap: 22 },
  title: { color: '#16191a', fontSize: 16, fontWeight: '500' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 20 },
  item: { width: '50%', gap: 6, paddingRight: 8, minHeight: 59 },
  row: { flexDirection: 'row', alignItems: 'center' },
  label: { color: '#959595', fontSize: 12.5, flexShrink: 1 },
  value: { color: '#16191a', fontSize: 22, fontWeight: '800', includeFontPadding: false },
  unit: { fontSize: 15, fontWeight: '500' },
  badge: { width: '33.333%', alignItems: 'center', gap: 7 },
  medal: { width: 82, height: 82 },
  caption: { color: '#16191a', fontSize: 12 },
})
