import { useRef, type ComponentRef } from 'react'
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import CalendarDays from 'lucide-react-native/icons/calendar-days'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import ClipboardList from 'lucide-react-native/icons/clipboard-list'
import CreditCard from 'lucide-react-native/icons/credit-card'
import Settings from 'lucide-react-native/icons/settings'
import ShieldCheck from 'lucide-react-native/icons/shield-check'
import Package from 'lucide-react-native/icons/package'
import Target from 'lucide-react-native/icons/target'
import UserRound from 'lucide-react-native/icons/user-round'
import { useTranslation } from 'react-i18next'
import { getSessionUser, isCloudAccount, isCloudAuthed } from '../src/utils/auth'
import { formatDistance, formatDuration, personalBests, trainingStreak } from '../src/utils/stats'
import { useTrainingOverview } from '../src/hooks/useTrainingOverview'
import { LifetimeTotals } from '../src/components/TrainingOverviewCharts'

export type ProfileSection = 'account' | 'edit-profile' | 'goals' | 'reports' | 'door' | 'membership' | 'records' | 'reservations' | 'lockers' | 'settings' | 'nfc' | 'messages' | 'library'

export default function Profile({ navigate, scrollTop, onScrollTop }: {
  navigate: (screen: ProfileSection) => void; scrollTop: number; onScrollTop: (offset: number) => void
}) {
  const { t } = useTranslation()
  const user = getSessionUser()
  const signedIn = isCloudAuthed()

  const overview = useTrainingOverview(user?.id ?? null, isCloudAccount() && !signedIn)
  const summary = overview.lifetime
  const bests = personalBests(overview.counted.filter(item => item.app === 'cardio'))
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null)
  const restored = useRef(scrollTop === 0)
  const rows = [
    [{ id: 'membership', label: '我的会员卡', Icon: CreditCard }, { id: 'reports', label: '体测记录', Icon: ClipboardList }, { id: 'door', label: '门禁信息', Icon: ShieldCheck }],
    [{ id: 'goals', label: '本周目标', Icon: Target }, { id: 'records', label: '训练记录', Icon: ClipboardList }],
    [{ id: 'reservations', label: '门店预约', Icon: CalendarDays }, { id: 'lockers', label: '门店储物柜', Icon: Package }],
    [{ id: 'library', label: '动作库', Icon: ClipboardList }, { id: 'messages', label: '消息中心', Icon: ClipboardList }, { id: 'nfc', label: 'NFC', Icon: ShieldCheck }, { id: 'settings', label: '设置', Icon: Settings }],
  ] as const

  return <ScrollView ref={scroller} contentContainerStyle={styles.page} scrollEventThrottle={32}
    onScroll={event => { if (restored.current) onScrollTop(event.nativeEvent.contentOffset.y) }}
    onContentSizeChange={() => {
      if (restored.current || overview.loading) return
      restored.current = true
      scroller.current?.scrollTo({ y: scrollTop, animated: false })
    }}>
    <Text accessibilityRole="header" style={styles.title}>{t('我的')}</Text>
    <Text style={styles.muted}>{t('资料 · 目标 · 训练数据')}</Text>
    <View style={styles.card}>
      <View style={styles.row}>
        {user?.avatar ? <Image source={{ uri: user.avatar }} style={styles.avatar} accessibilityLabel={t('头像')} />
          : <View style={[styles.avatar, styles.placeholder]}><UserRound size={28} color="#fff" /></View>}
        <View style={styles.grow}>
          <Text style={styles.name} numberOfLines={1}>{t(user?.nickname && user.id !== 'guest' ? user.nickname : '游客')}</Text>
          {!signedIn && <Pressable accessibilityRole="button" onPress={() => navigate('account')}>
            <Text style={styles.accent}>{t('未登录 · 去登录')}</Text>
          </Pressable>}
        </View>
        <Pressable accessibilityRole="button" style={styles.edit} onPress={() => navigate('edit-profile')}><Text>{t('编辑')}</Text></Pressable>
      </View>
    </View>
    <Pressable accessibilityRole="button" style={[styles.card, styles.row]} onPress={() => navigate('goals')}>
      <Target size={20} color="#b74122" /><View style={styles.grow}>
        <Text style={styles.name}>{t('本周目标')}</Text>
        <Text style={styles.muted}>{user?.goalSessions || user?.goalMinutes
          ? `${user.goalSessions ?? 0} ${t('次')} · ${user.goalMinutes ?? 0} ${t('分钟')}` : t('尚未设置训练目标')}</Text>
      </View>
      <ChevronRight size={17} color="#6b7280" />
    </Pressable>
    <Text style={styles.title}>{t('累计数据')}</Text>
    {overview.loading && <Text style={styles.muted}>{t('正在加载…')}</Text>}
    {overview.failed && <Pressable accessibilityRole="button" onPress={overview.retry}>
      <Text style={styles.muted}>{t('部分训练记录加载失败，已显示此设备可用的记录。')} {t('重试')}</Text>
    </Pressable>}
    <LifetimeTotals metrics={[
      { label: t('总次数'), value: summary.count, unit: t('次') },
      { label: t('总时长'), value: formatDuration(summary.durationSec) },
      { label: t('总距离'), value: formatDistance(summary.distanceM) },
      { label: t('总消耗'), value: summary.calories, unit: 'kcal' },
    ]} />
    <View style={styles.card}>
      <Text style={styles.muted}>{t('连续训练')}</Text>
      <Text style={styles.value}>{trainingStreak(overview.counted, overview.time)} {t('天')}</Text>
      {bests.length > 0 && <LifetimeTotals metrics={bests} />}
    </View>
    {rows.map((group, index) => <View style={styles.menu} key={index}>
      {group.map(({ id, label, Icon }) => <Pressable key={id} accessibilityRole="button" style={styles.menuRow} onPress={() => navigate(id)}>
        <Icon size={18} color="#b74122" /><Text style={[styles.name, styles.grow]}>{t(label)}</Text>
        <ChevronRight size={17} color="#6b7280" />
      </Pressable>)}
    </View>)}
  </ScrollView>
}

const styles = StyleSheet.create({
  page: { padding: 20, paddingBottom: 24, gap: 12 },
  title: { fontSize: 23, fontWeight: '700', color: '#0e0f11' },
  muted: { color: '#6b7280', fontSize: 14 },
  card: { padding: 14, borderWidth: 1, borderColor: '#e1e4e9', borderRadius: 12, backgroundColor: '#fff', gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 58, height: 58, borderRadius: 29, backgroundColor: '#0e0f11' },
  placeholder: { alignItems: 'center', justifyContent: 'center' },
  grow: { flex: 1, gap: 3 },
  name: { fontSize: 16, fontWeight: '600', color: '#0e0f11' },
  accent: { color: '#b74122', fontSize: 14, fontWeight: '600' },
  edit: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center' },
  value: { fontSize: 22, fontWeight: '700', color: '#0e0f11' },
  menu: { borderWidth: 1, borderColor: '#e1e4e9', borderRadius: 12, backgroundColor: '#fff', overflow: 'hidden' },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, minHeight: 48, borderBottomColor: '#e1e4e9', borderBottomWidth: StyleSheet.hairlineWidth },
})
