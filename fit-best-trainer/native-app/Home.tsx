import ArrowRight from 'lucide-react-native/icons/arrow-right'
import ArrowUpRight from 'lucide-react-native/icons/arrow-up-right'
import Bell from 'lucide-react-native/icons/bell'
import CalendarDays from 'lucide-react-native/icons/calendar-days'
import Dumbbell from 'lucide-react-native/icons/dumbbell'
import ScanLine from 'lucide-react-native/icons/scan-line'
import { useTranslation } from 'react-i18next'
import { Image, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { getAccessUserId } from '../src/api/client'
import { useTrainingOverview } from '../src/hooks/useTrainingOverview'
import { EXTERNAL_APPS, MACHINE_MAP } from '../src/mock/data'
import { getSessionUser, isCloudAccount, isCloudAuthed } from '../src/utils/auth'
import { getPrefs } from '../src/utils/prefs'
import { formatDuration, startOfWeek } from '../src/utils/stats'
import { useCloudQuery } from './useCloudQuery'
import { WeekBars, WeeklyTotals } from '../src/components/TrainingOverviewCharts'
import StartTrainingCard from '../src/components/StartTrainingCard'

export type HomeAction = 'account' | 'profile' | 'search' | 'equipment' | 'scan' | 'nfc' | 'strength' | 'records' | 'reservations' | 'messages'

export default function Home({ navigate }: { navigate: (action: HomeAction) => void }) {
  const { t, i18n } = useTranslation()
  const user = getSessionUser()
  const active = isCloudAuthed()
  const userId = active ? getAccessUserId() : null
  const overview = useTrainingOverview(user?.id ?? null, isCloudAccount() && !active)
  const messages = useCloudQuery<{ unreadCount: number }>('/me/notifications?page=1', userId)
  const hour = overview.time.getHours()
  const weekStart = startOfWeek(overview.time)
  const weekEnd = new Date(weekStart)
  weekEnd.setDate(weekEnd.getDate() + 6)
  const date = (day: Date) => day.toLocaleDateString(i18n.language, { month: 'numeric', day: 'numeric' })
  const latest = overview.all.slice(0, 3)
  const prefs = getPrefs()
  const currentClock = String(hour).padStart(2, '0') + ':' + String(overview.time.getMinutes()).padStart(2, '0')
  const showReminder = prefs.reminderEnabled && !overview.loading && !overview.trainedToday && currentClock >= prefs.reminderTime

  function refresh() {
    overview.retry()
    messages.refresh()
  }

  return <ScrollView contentContainerStyle={styles.page} refreshControl={<RefreshControl refreshing={overview.loading} onRefresh={refresh} />}>
    <View style={styles.row}>
      <Pressable accessibilityRole="button" style={styles.greeting} onPress={() => navigate(active ? 'profile' : 'account')}>
        {user?.avatar ? <Image style={styles.avatar} source={{ uri: user.avatar }} accessibilityLabel={t('头像')} />
          : <View style={[styles.avatar, styles.center]}><Text style={styles.avatarText}>F</Text></View>}
        <View style={styles.grow}>
          <Text style={styles.muted}>{t(hour < 12 ? '早上好' : hour < 18 ? '下午好' : '晚上好')}</Text>
          <Text numberOfLines={1} style={styles.name}>{user?.id && user.id !== 'guest' ? `${user.nickname}，` : ''}{t('一起 FITBEST')}</Text>
        </View>
      </Pressable>
      {active && <Pressable accessibilityRole="button" accessibilityLabel={t('消息中心')} style={styles.round}
        onPress={() => navigate('messages')}>
        <Bell size={19} color="#0e0f11" />
        {!!messages.data?.unreadCount && <Text style={styles.badge}>{messages.data.unreadCount}</Text>}
      </Pressable>}
      <Pressable accessibilityRole="button" style={styles.pill} onPress={() => navigate('scan')}>
        <ScanLine size={17} color="#0e0f11" /><Text style={styles.name}>{t('扫码')}</Text>
      </Pressable>
    </View>
    {showReminder && <Pressable accessibilityRole="button" style={[styles.card, styles.row]} onPress={() => navigate('search')}>
      <Bell size={19} color="#b74122" /><Text style={[styles.name, styles.grow]}>{t('今天还没训练，开始一次训练吧')}</Text>
      <ArrowRight size={16} color="#6b7280" />
    </Pressable>}
    <StartTrainingCard guest={!user || user.id === 'guest'}>
        <Pressable accessibilityRole="button" style={[styles.primary, styles.grow]} onPress={() => navigate('search')}>
          <Text style={styles.white}>{t('搜索设备')}</Text><ArrowRight size={17} color="#fff" />
        </Pressable>
        <Pressable accessibilityRole="button" style={[styles.secondary, styles.grow]} onPress={() => navigate('equipment')}>
          <Text style={styles.name}>{t('浏览器械')}</Text>
        </Pressable>
    </StartTrainingCard>
    <View style={styles.row}>
      <Text accessibilityRole="header" style={styles.title}>{t('训练概览')}</Text>
      <Text style={styles.muted}>{date(weekStart)}–{date(weekEnd)}</Text>
    </View>
    {overview.failed && <Text style={styles.muted}>{t('部分训练记录加载失败，已显示此设备可用的记录。')}</Text>}
    <View style={styles.card}>
      <View style={styles.row}><Text style={styles.muted}>{t('本周训练')}</Text>
        <Text style={styles.muted}>{overview.loading ? t('正在加载…') : t('已训练 {{count}} 次', { count: overview.weekly.count })}</Text></View>
      <WeekBars values={overview.dayCounts} labels={['一','二','三','四','五','六','日'].map(day => t(day))} todayIndex={overview.todayIndex} />
      <WeeklyTotals metrics={[
        { label: t('次数'), value: overview.weekly.count, unit: t('次') },
        { label: t('时长'), value: formatDuration(overview.weekly.durationSec) },
        { label: t('距离'), value: (overview.weekly.distanceM / 1000).toFixed(1), unit: 'km' },
      ]} />
    </View>
    <Text accessibilityRole="header" style={styles.title}>{t('赛事训练')}</Text>
    <View style={styles.row}>{EXTERNAL_APPS.map(app => <Pressable accessibilityRole="link" key={app.id}
      style={[styles.card, styles.grow]} onPress={() => void Linking.openURL('https://cloud.thinkfiter.com' + app.href)}>
      <ArrowUpRight size={18} color="#b74122" style={styles.external} />
      <Text style={styles.name}>{app.name}</Text><Text style={styles.muted}>{t(app.subtitle)}</Text>
    </Pressable>)}</View>
    <Pressable accessibilityRole="button" style={[styles.card, styles.row]} onPress={() => navigate('reservations')}>
      <CalendarDays size={23} color="#b74122" /><View style={styles.grow}>
        <Text style={styles.name}>{t('门店预约')}</Text><Text style={styles.muted}>{t('查看可预约时段')}</Text>
      </View><ArrowRight size={16} color="#6b7280" />
    </Pressable>
    <Pressable accessibilityRole="button" style={[styles.card, styles.row]} onPress={() => navigate('strength')}>
      <Dumbbell size={23} color="#b74122" /><View style={styles.grow}>
        <Text style={styles.name}>{t('力量训练')}</Text><Text style={styles.muted}>{t('智能插销自动记录')}</Text>
      </View><ArrowRight size={16} color="#6b7280" />
    </Pressable>
    <View style={styles.row}>
      <Text accessibilityRole="header" style={styles.title}>{t('最近训练')}</Text>
      <Pressable accessibilityRole="button" style={styles.pill} onPress={() => navigate('records')}><Text>{t('全部记录')}</Text></Pressable>
    </View>
    {latest.map(item => <Pressable key={`${item.app}:${item.id}`} accessibilityRole="button" style={styles.card}
      onPress={() => navigate('records')}>
      <Text style={styles.name}>{item.app === 'cardio' ? t(MACHINE_MAP[item.machine]?.name ?? item.machine)
        : item.app === 'strength' ? item.exerciseName : item.app.toUpperCase()}</Text>
      <Text style={styles.muted}>{formatDuration(item.durationSec)} · {(item.distanceM / 1000).toFixed(2)} km</Text>
    </Pressable>)}
    {!latest.length && !overview.loading && <Text style={styles.muted}>{t('暂无记录')}</Text>}
  </ScrollView>
}

const styles = StyleSheet.create({
  page: { padding: 20, paddingBottom: 24, gap: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, justifyContent: 'space-between' },
  greeting: { flex: 1, minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10 },
  grow: { flex: 1 },
  avatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#0e0f11' },
  center: { justifyContent: 'center', alignItems: 'center' },
  avatarText: { color: '#fff', fontSize: 23, fontWeight: '700' },
  title: { color: '#0e0f11', fontWeight: '700', fontSize: 22 },
  name: { color: '#0e0f11', fontWeight: '600', fontSize: 15 },
  muted: { color: '#6b7280', fontSize: 13 },
  card: { backgroundColor: '#fff', padding: 13, borderRadius: 12, gap: 10, borderWidth: 1, borderColor: '#e1e4e9' },
  primary: { minHeight: 44, flexDirection: 'row', gap: 8, justifyContent: 'center', alignItems: 'center', backgroundColor: '#0e0f11', borderRadius: 10 },
  secondary: { minHeight: 44, justifyContent: 'center', alignItems: 'center', borderRadius: 10, borderWidth: 1, borderColor: '#e1e4e9' },
  white: { color: '#fff', fontWeight: '700' },
  round: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#fff', justifyContent: 'center', alignItems: 'center' },
  pill: { minHeight: 44, paddingHorizontal: 10, borderRadius: 22, backgroundColor: '#fff', flexDirection: 'row', alignItems: 'center', gap: 4 },
  badge: { position: 'absolute', top: -2, right: 0, minWidth: 16, paddingHorizontal: 4, textAlign: 'center', borderRadius: 9, backgroundColor: '#b74122', color: '#fff', fontSize: 11 },
  external: { alignSelf: 'flex-end' },
})
