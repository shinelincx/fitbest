import type { ReactNode } from 'react'
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import ArrowLeft from 'lucide-react-native/icons/arrow-left'
import Ellipsis from 'lucide-react-native/icons/ellipsis'
import UserRound from 'lucide-react-native/icons/user-round'
import type { SessionMetric } from '../src/components/sessionMetric'
import type { MachineSession } from '../src/types'
import type { Account } from '../src/utils/auth'
import { cadenceDisplay } from '../src/utils/cadence'
import { machineSessionMetrics } from '../src/utils/machineSessionMetrics'
import { detailStyles as ui } from './DetailUI'
import { recordDateTime } from './recordDetails'
import { activityValue } from './dailyGoalPreview'

export function WorkoutDetail({ onBack, onMore, title, children }: {
  onBack: () => void; onMore: () => void; title?: string; children: ReactNode
}) {
  const { t } = useTranslation()
  return <View style={ui.screen}>
    <View style={styles.detailBar}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('返回')} style={styles.roundButton} onPress={onBack}>
        <ArrowLeft size={25} color="#141719" strokeWidth={2.3} />
      </Pressable>
      {title && <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit style={styles.title}>{title}</Text>}
      <Pressable accessibilityRole="button" accessibilityLabel={t('更多')}
        style={styles.roundButton} onPress={onMore}>
        <Ellipsis size={26} color="#151719" strokeWidth={3} />
      </Pressable>
    </View>
    <ScrollView contentContainerStyle={[ui.content, styles.details]}>{children}</ScrollView>
  </View>
}

export function WorkoutSummary({ session, user, showMissing = false }: {
  session: MachineSession; user: Pick<Account, 'avatar' | 'nickname'> | null; showMissing?: boolean
}) {
  const { t } = useTranslation()
  // 完成页与记录详情都将距离放在卡片顶部，其他指标始终包含用时。
  const stats = machineSessionMetrics(session, t)
    .filter(stat => stat.label !== t('距离') && (showMissing || stat.value !== '—'))
  const calories = activityValue(session, 'calories')
  const steps = activityValue(session, 'steps')
  if (steps !== undefined) stats.push({ label: t('步数'), value: `${steps} ${t('步')}` })
  const order = ['总用时', '消耗', '平均速度', '平均功率'].map(key => t(key))
  order.push(t('平均{{label}}', { label: t(cadenceDisplay(session.machine).label) }))
  const rank = (metric: SessionMetric) => order.indexOf(metric.label) < 0 ? order.length : order.indexOf(metric.label)
  const sorted = stats.sort((a, b) => rank(a) - rank(b)).map(stat => {
    if (stat.label === t('消耗')) return { label: t('热量'),
      value: calories === undefined ? '—' : `${Number(calories.toFixed(1))} ${t('千卡')}` }
    if (stat.label === t('平均速度') && Number.isFinite(session.avgSpeed) && session.avgSpeed > 0) {
      return { ...stat, value: `${Number(session.avgSpeed.toFixed(2))} km/h` }
    }
    if (stat.label === t('总用时')) return { ...stat, label: t('时间') }
    return stat
  })
  return <View style={[ui.card, styles.summary]}>
    <View style={styles.detailHead}>
      <View style={styles.grow}>
        <Text numberOfLines={1} adjustsFontSizeToFit style={styles.hero}>
          {Number.isFinite(session.distanceM) ? (session.distanceM / 1000).toFixed(2) : '—'}<Text style={styles.unit}> {t('公里')}</Text>
        </Text>
        <Text style={styles.secondary}>{recordDateTime(session.date)}</Text>
      </View>
      <View style={styles.owner}>
        {user?.avatar ? <Image source={{ uri: user.avatar }} style={styles.avatar} />
          : <View style={styles.avatar}><UserRound size={31} color="#18bfbd" /></View>}
        <Text style={styles.ownerName} numberOfLines={1}>{user?.nickname || '—'}</Text>
      </View>
    </View>
    <View style={styles.grid}>
      {sorted.map(({ label, value }) => {
        const [amount, ...units] = value.split(' ')
        return <View key={label} style={styles.metric}>
          <Text style={styles.metricValue} numberOfLines={2} adjustsFontSizeToFit>
            {amount}<Text style={styles.metricUnit}>{units.length ? ' ' + units.join(' ') : ''}</Text>
          </Text>
          <Text style={styles.label}>{label}</Text>
        </View>
      })}
    </View>
  </View>
}

const styles = StyleSheet.create({
  detailBar: { height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 15 },
  roundButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  title: { flex: 1, paddingHorizontal: 10, color: '#101113', fontSize: 18, fontWeight: '600', textAlign: 'center' },
  details: { paddingTop: 23, gap: 13 },
  summary: { paddingBottom: 18 },
  detailHead: { flexDirection: 'row', gap: 8, paddingHorizontal: 10, alignItems: 'center', paddingTop: 6, paddingBottom: 19 },
  grow: { flex: 1, gap: 3 },
  secondary: { color: '#858585', fontSize: 13 },
  owner: { alignItems: 'center', gap: 10, minWidth: 68, maxWidth: '34%' },
  ownerName: { fontSize: 21, color: '#111', fontWeight: '800' },
  avatar: { backgroundColor: '#cef6f6', borderRadius: 28, width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
  hero: { color: '#070707', fontSize: 43, fontWeight: '700' },
  unit: { color: '#141719', fontSize: 14, fontWeight: '500' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 40, paddingTop: 22, paddingBottom: 20,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#e7e7e7' },
  metric: { width: '33.333%', paddingRight: 5, gap: 6 },
  metricValue: { fontSize: 18, fontWeight: '700', color: '#101113', fontVariant: ['tabular-nums'] },
  metricUnit: { fontSize: 11, fontWeight: '500' },
  label: { fontSize: 12, color: '#929292' },
})
