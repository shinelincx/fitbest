import { useEffect, useRef, useState, type ComponentRef } from 'react'
import { BackHandler, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import ArrowLeft from 'lucide-react-native/icons/arrow-left'
import Watch from 'lucide-react-native/icons/watch'
import ProfileAwards from './ProfileAwards'
import Bell from 'lucide-react-native/icons/bell'
import CalendarDays from 'lucide-react-native/icons/calendar-days'
import ChartColumn from 'lucide-react-native/icons/chart-column'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import ClipboardList from 'lucide-react-native/icons/clipboard-list'
import CreditCard from 'lucide-react-native/icons/credit-card'
import Database from 'lucide-react-native/icons/database'
import Dumbbell from 'lucide-react-native/icons/dumbbell'
import Medal from 'lucide-react-native/icons/medal'
import Nfc from 'lucide-react-native/icons/nfc'
import NotebookText from 'lucide-react-native/icons/notebook-text'
import Package from 'lucide-react-native/icons/package'
import Pencil from 'lucide-react-native/icons/pencil'
import Svg, { Circle, Path } from 'react-native-svg'
import ScanLine from 'lucide-react-native/icons/scan-line'
import Settings from 'lucide-react-native/icons/settings'
import ShieldCheck from 'lucide-react-native/icons/shield-check'
import Target from 'lucide-react-native/icons/target'
import UserRound from 'lucide-react-native/icons/user-round'
import { useTranslation } from 'react-i18next'
import { getSessionUser, isCloudAccount, isCloudAuthed } from '../src/utils/auth'
import { formatDistance, formatDuration, personalBests, trainingStreak } from '../src/utils/stats'
import { useTrainingOverview } from '../src/hooks/useTrainingOverview'
import { LifetimeTotals } from '../src/components/TrainingOverviewCharts'
import { WeeklyShareButton } from './SharedWorkout'
import { PendingReportsLink } from './PendingReports'

export type ProfileSection = 'account' | 'edit-profile' | 'goals' | 'reports' | 'door' | 'membership' | 'records' | 'reservations'
  | 'lockers' | 'settings' | 'nfc' | 'messages' | 'library' | 'scan' | 'plan' | 'devices' | 'heart' | 'health' | 'data'

const groups = [
  [
    { id: 'records', label: '运动记录', Icon: Runner, color: '#ffb500' },
    { id: 'health', label: '健康', Icon: ChartColumn, color: '#00cdb3' },
    { id: 'goals', label: '本周目标', Icon: Target, color: '#29d56a' },
    { id: 'achievements', label: '我的成就', Icon: Medal, color: '#45a9ff' },
    { id: 'reports', label: '体测报告', Icon: ClipboardList, color: '#7c80ff' },
    { id: 'plan', label: '我的计划', Icon: NotebookText, color: '#29d56a' },
    { id: 'devices', label: '我的设备', Icon: ChartColumn, color: '#00cdb3' },
  ],
  [
    { id: 'heart', label: '心率设备', Icon: Watch, color: '#00cdb3' },
    { id: 'data', label: '数据管理', Icon: Database, color: '#29d56a' },
  ],
  [
    { id: 'membership', label: '我的会员卡', Icon: CreditCard, color: '#ffb500' },
    { id: 'door', label: '门禁信息', Icon: ShieldCheck, color: '#45a9ff' },
    { id: 'reservations', label: '门店预约', Icon: CalendarDays, color: '#7c80ff' },
    { id: 'lockers', label: '门店储物柜', Icon: Package, color: '#00cdb3' },
  ],
  [
    { id: 'nfc', label: 'NFC', Icon: Nfc, color: '#00cdb3' },
    { id: 'library', label: '动作库', Icon: Dumbbell, color: '#45a9ff' },
    { id: 'messages', label: '消息中心', Icon: Bell, color: '#ffb500' },
    { id: 'edit-profile', label: '编辑资料', Icon: Pencil, color: '#29d56a' },
  ],
] as const

function Runner({ size, color, strokeWidth }: { size: number; color: string; strokeWidth: number }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24">
    <Circle cx={14} cy={3} r={2.55} fill={color} />
    <Path d="M5 12l3-5 5 1 3 4 5-1 M13 8l-3 7 5 1 2 6 M9 13l-3 6-5-2"
      stroke={color} strokeWidth={strokeWidth} fill="none" strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
}

export default function Profile({ onClose, navigate, readScrollTop, onScrollTop, onReportDraft }: {
  onClose: () => void; navigate: (screen: ProfileSection) => void
  readScrollTop: () => number; onScrollTop: (offset: number) => void; onReportDraft: (draftId: string) => void
}) {
  const { t } = useTranslation()
  const user = getSessionUser()
  const signedIn = isCloudAuthed()
  const overview = useTrainingOverview(user?.id ?? null, isCloudAccount() && !signedIn)
  const summary = overview.lifetime
  const days = new Set(overview.counted.map(item => new Date(item.date).toDateString())).size
  const [achievements, setAchievements] = useState(false)
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null)
  const [scrollTop] = useState(readScrollTop)
  const restored = useRef(scrollTop === 0)

  useEffect(() => {
    if (!achievements) return
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { setAchievements(false); return true })
    return () => listener.remove()
  }, [achievements])

  const retry = overview.failed && <Pressable accessibilityRole="button" style={styles.note} onPress={overview.retry}>
    <Text style={styles.muted}>{t('部分训练记录加载失败，已显示此设备可用的记录。')} {t('重试')}</Text>
  </Pressable>

  return <View style={styles.page}>
    <View style={styles.header}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('返回')} style={styles.icon}
        onPress={achievements ? () => setAchievements(false) : onClose}>
        <ArrowLeft size={26} color="#141719" strokeWidth={2.4} />
      </Pressable>
      <Text numberOfLines={1} accessibilityRole="header" style={achievements ? styles.awardsTitle : [styles.title, styles.profileTitle]}>
        {t(achievements ? '勋章' : '我的')}
      </Text>
      {!achievements && <View style={styles.row}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('扫码')} style={styles.icon} onPress={() => navigate('scan')}>
          <ScanLine size={23} color="#111" strokeWidth={1.7} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={t('设置')} style={styles.icon} onPress={() => navigate('settings')}>
          <Settings size={23} color="#111" strokeWidth={1.7} />
        </Pressable>
      </View>}
    </View>
    <ScrollView ref={scroller} style={achievements && styles.hidden} contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false} scrollEventThrottle={32}
      onScroll={event => { if (restored.current) onScrollTop(event.nativeEvent.contentOffset.y) }}
      onContentSizeChange={() => {
        if (restored.current) return
        restored.current = true
        scroller.current?.scrollTo({ y: scrollTop, animated: false })
      }}>
      <View style={styles.identity}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('编辑资料')} onPress={() => navigate('edit-profile')}>
          {user?.avatar ? <Image source={{ uri: user.avatar }} style={styles.avatar} accessibilityLabel={t('头像')} />
            : <View style={styles.avatar}><UserRound size={28} color="#15b9b9" strokeWidth={1.8} /></View>}
          <View style={styles.edit}><Pencil size={10} color="#15171b" /></View>
        </Pressable>
        <Pressable accessibilityRole="button" style={styles.account} onPress={() => navigate(signedIn ? 'edit-profile' : 'account')}>
          <Text numberOfLines={1} style={styles.name}>{signedIn ? user?.nickname || t('编辑资料') : t('未登录 · 去登录')}</Text>
          <ChevronRight size={19} color="#111" />
        </Pressable>
      </View>
      <PendingReportsLink onOpen={onReportDraft} />
      <View style={styles.totals}>
        {[{ label: '运动天数', value: days }, { label: '运动次数', value: summary.count }].map(({ label, value }) =>
          <Pressable key={label} accessibilityRole="button" style={styles.metric} onPress={() => navigate('records')}>
            <Text style={styles.number} adjustsFontSizeToFit numberOfLines={1}>{overview.loading ? '—' : value}</Text>
            <Text style={styles.muted}>{t(label)}</Text>
          </Pressable>)}
      </View>
      {retry}
      {groups.map(group => <View key={group[0].id} style={styles.menu}>
        {group.map(({ id, label, Icon, color }, index) =>
          <Pressable key={id} accessibilityRole="button" style={[styles.menuRow, index > 0 && styles.border]}
            onPress={() => id === 'achievements' ? setAchievements(true) : navigate(id)}>
            <View style={[styles.badge, { backgroundColor: color }]}><Icon size={17} strokeWidth={2.6} color="#fff" /></View>
            <Text style={styles.menuLabel}>{t(label)}</Text>
            {id === 'goals' && !!(user?.goalSessions || user?.goalMinutes) && <Text style={styles.muted}>
              {user.goalSessions ?? 0} {t('次')} · {user.goalMinutes ?? 0} {t('分钟')}
            </Text>}
            <ChevronRight size={18} strokeWidth={1.9} color="#909193" />
          </Pressable>)}
      </View>)}
    </ScrollView>
    {achievements && <ScrollView contentContainerStyle={styles.details}>
      {retry}
      {overview.loading ? <Text style={styles.muted}>{t('正在加载…')}</Text> : <>
        <ProfileAwards days={days} count={summary.count} sessions={overview.counted.filter(item => item.app === 'cardio')} />
        <Text accessibilityRole="header" style={styles.heading}>{t('累计数据')}</Text>
        <LifetimeTotals metrics={[
          { label: t('总次数'), value: summary.count, unit: t('次') },
          { label: t('总时长'), value: formatDuration(summary.durationSec) },
          { label: t('总距离'), value: formatDistance(summary.distanceM) },
          { label: t('总消耗'), value: summary.calories, unit: 'kcal' },
        ]} />
        <View style={styles.streak}>
          <Text style={styles.heading}>{t('连续训练')}</Text>
          <Text style={styles.heading}>{trainingStreak(overview.counted, overview.time)} {t('天')}</Text>
        </View>
        <LifetimeTotals metrics={personalBests(overview.counted.filter(item => item.app === 'cardio'))} />
        <WeeklyShareButton sessions={overview.counted.filter(item => item.app === 'cardio')} />
      </>}
    </ScrollView>}
  </View>
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#f8f8f8' },
  hidden: { display: 'none' },
  header: { height: 56, paddingLeft: 6, paddingRight: 10, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  icon: { width: 42, height: 46, alignItems: 'center', justifyContent: 'center' },
  title: { position: 'absolute', left: 85, right: 85, textAlign: 'center', fontSize: 18, color: '#000', fontWeight: '500' },
  profileTitle: { left: 73, right: 97 },
  content: { paddingTop: 28, paddingHorizontal: 15, paddingBottom: 30 },
  identity: { flexDirection: 'row', alignItems: 'center', paddingLeft: 6, minHeight: 98, gap: 15 },
  avatar: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: '#cef6f7' },
  edit: { position: 'absolute', bottom: 0, right: 0, width: 19, height: 19, backgroundColor: '#fff', elevation: 2, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  account: { flex: 1, minHeight: 60, flexDirection: 'row', alignItems: 'center', marginRight: -3 },
  name: { flex: 1, fontSize: 20, color: '#101214', fontWeight: '500' },
  totals: { flexDirection: 'row', gap: 12, marginBottom: 15 },
  metric: { flex: 1, backgroundColor: '#fff', minHeight: 97, padding: 10, borderRadius: 11, gap: 11, alignItems: 'center', justifyContent: 'center' },
  number: { color: '#15181b', fontSize: 31, lineHeight: 39, fontWeight: '800', fontVariant: ['tabular-nums'] },
  muted: { color: '#909193', fontSize: 12 },
  note: { padding: 12, minHeight: 44 },
  menu: { backgroundColor: '#fff', borderRadius: 13, paddingHorizontal: 14, marginTop: 15 },
  menuRow: { flexDirection: 'row', alignItems: 'center', minHeight: 60, gap: 11 },
  border: { borderTopColor: '#ebedf0', borderTopWidth: 1 },
  badge: { width: 29, height: 29, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  menuLabel: { flex: 1, fontSize: 15, color: '#050607', fontWeight: '500' },
  awardsTitle: { color: '#111418', fontSize: 18, fontWeight: '500', marginRight: 5 },
  details: { paddingHorizontal: 15, paddingBottom: 32, gap: 12 },
  heading: { fontSize: 17, fontWeight: '600', color: '#15181b' },
  streak: { flexDirection: 'row', justifyContent: 'space-between', backgroundColor: '#fff', padding: 16, borderRadius: 13 },
})
