import { useState } from 'react'
import { ImageBackground, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import Watch from 'lucide-react-native/icons/watch'
import ScanLine from 'lucide-react-native/icons/scan-line'
import CalendarDays from 'lucide-react-native/icons/calendar-days'
import Bell from 'lucide-react-native/icons/bell'
import Dumbbell from 'lucide-react-native/icons/dumbbell'
import Search from 'lucide-react-native/icons/search'
import BookOpen from 'lucide-react-native/icons/book-open'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import History from 'lucide-react-native/icons/history'
import Bike from 'lucide-react-native/icons/bike'
import { useDevices } from '../src/context/DeviceContext'
import { getAccessUserId } from '../src/api/client'
import { useTrainingOverview } from '../src/hooks/useTrainingOverview'
import type { MachineType } from '../src/types'
import { currentUserId, isCloudAccount, isCloudAuthed } from '../src/utils/auth'
import { useSportMachines } from './useSportMachines'
import { getPrefs } from '../src/utils/prefs'
import { loadJSON, saveJSON } from '../src/utils/storage'
import { useCloudQuery } from './useCloudQuery'
import { useExploreCatalog, type ExploreKind } from './exploreCatalog'
import { ShowHeader } from './ShowHeader'
import { ModeIcon, type QuickMode } from './SportIcons'
import { SportDrawer } from './SportDrawer'

export type HomeAction = 'profile' | 'search' | 'equipment' | 'scan' | 'strength' | 'records' | 'reservations' | 'messages' | 'official'
type Props = {
  navigate: (action: HomeAction) => void
  onMode: (machine: MachineType, mode: QuickMode) => void
  onExplore: (machine: MachineType, kind: ExploreKind) => void
  onWatch: () => void
}

const modes = [['quick', '快速开始'], ['target', '设定目标'], ['custom', '自定义']] as const
const tiles = [
  { kind: 'VOD', title: '课程训练', unit: '课程', art: require('./art/course.jpg') },
  { kind: 'SCENIC', title: '风景视频', unit: '视频', art: require('./art/scenic.jpg') },
  { kind: 'PROGRAM', title: '训练程序', unit: '程序', art: require('./art/coach.jpg') },
] as const
const more = [
  ['search', '搜索设备', Search, '#03ccad'], ['equipment', '浏览器械', Bike, '#ffb600'],
  ['scan', '扫码', ScanLine, '#428cff'], ['official', '官方训练计划', BookOpen, '#28ce74'],
  ['strength', '力量训练', Dumbbell, '#7889ff'], ['records', '运动记录', History, '#f28f33'],
  ['reservations', '门店预约', CalendarDays, '#17bbbc'], ['messages', '消息中心', Bell, '#ff5969'],
] as const

export default function Home({ navigate, onMode, onExplore, onWatch }: Props) {
  const { t } = useTranslation()
  const { devices } = useDevices()
  const owner = currentUserId()
  const key = 'fitbest:sport-machine:' + owner
  const [choice, setChoice] = useState(() => loadJSON<MachineType>(key, 'spin'))
  const [open, setOpen] = useState(false)
  const catalog = useSportMachines()
  const selected = catalog.find(item => item.type === choice) ?? catalog[0]
  const catalogQuery = useExploreCatalog(selected?.type)
  const treadmill = catalog.find(item => item.type === 'treadmill')
  const alternate = useExploreCatalog(selected?.type !== 'treadmill' && catalogQuery.data &&
    tiles.some(({ kind }) => !catalogQuery.data?.some(item => item.kind === kind)) ? treadmill?.type : undefined)
  const overview = useTrainingOverview(owner, isCloudAccount() && !isCloudAuthed())
  const messages = useCloudQuery<{ unreadCount: number }>('/me/notifications?page=1', isCloudAuthed() ? getAccessUserId() : null)
  const prefs = getPrefs()
  const clock = [overview.time.getHours(), overview.time.getMinutes()].map(value => String(value).padStart(2, '0')).join(':')
  const remind = prefs.reminderEnabled && !overview.loading && !overview.trainedToday && clock >= prefs.reminderTime
  function refresh() {
    overview.retry()
    catalogQuery.refresh()
    messages.refresh()
  }

  return <>
    <ShowHeader title={t(selected?.name ?? '选择器械')} onTitle={() => setOpen(true)}
      onProfile={() => navigate('profile')} unread={!!messages.data?.unreadCount}
      accessory={<Pressable accessibilityRole="button" accessibilityLabel={t('心率设备')} hitSlop={4} onPress={onWatch}
        style={styles.watch}><Watch color={devices.heartRate.connected ? '#ff2436' : '#a2a2a2'} size={22} strokeWidth={1.4}/></Pressable>} />
    <ScrollView contentContainerStyle={styles.page} refreshControl={<RefreshControl refreshing={overview.loading} onRefresh={refresh} />}>
      <View style={styles.actions}>{modes.map(([mode, label]) =>
        <Pressable key={mode} accessibilityRole="button" style={styles.mode}
          onPress={() => selected ? onMode(selected.type, mode) : setOpen(true)}>
          <ModeIcon mode={mode}/><Text style={styles.actionLabel}>{t(label)}</Text>
        </Pressable>)}</View>
      {remind && <Pressable accessibilityRole="button" style={styles.reminder} onPress={() => navigate('search')}>
        <Bell size={16} color="#ff2436"/><Text style={styles.itemText}>{t('今天还没训练，开始一次训练吧')}</Text>
      </Pressable>}
      <Text accessibilityRole="header" style={styles.heading}>{t('运动探索')}</Text>
      <View style={styles.cards}>
        {tiles.map(({ kind, title, unit, art }) => {
          const count = catalogQuery.data?.filter(entry => entry.kind === kind).length
          const other = alternate.data?.filter(entry => entry.kind === kind).length
          const fallback = count === 0 && !!other && treadmill
          const target = fallback || selected
          const badge = fallback ? t(fallback.name) + ' · ' + other + ' ' + t(unit)
            : count ? count + ' ' + t(unit) : t(catalogQuery.error ? '重新加载' : '查看全部')
          return <Pressable key={kind} accessibilityRole="button" accessibilityLabel={t(title) + ' ' + badge}
            onPress={() => target ? onExplore(target.type, kind) : setOpen(true)} style={({ pressed }) => [styles.cover, pressed && styles.pressed]}>
            <ImageBackground style={styles.photo} source={art} resizeMode="cover">
              <View style={styles.shade}/>
              <Text style={styles.cardTitle}>{t(title)}</Text>
              <View style={styles.chip}><Text style={styles.chipText}>{badge}</Text></View>
            </ImageBackground>
          </Pressable>
        })}
      </View>
      <Text accessibilityRole="header" style={styles.more}>{t('更多服务')}</Text>
      <View style={styles.list}>{more.map(([action, label, Icon, color]) =>
        <Pressable key={action} accessibilityRole="button" onPress={() => navigate(action)} style={styles.item}>
          <View style={[styles.circle, { backgroundColor: color }]}><Icon size={17} color="#fff"/></View>
          <Text style={styles.itemText}>{t(label)}</Text>
          {action === 'messages' && !!messages.data?.unreadCount && <Text>{messages.data.unreadCount}</Text>}
          <ChevronRight size={17} color="#999"/>
        </Pressable>)}</View>
    </ScrollView>
    {open && <SportDrawer catalog={catalog} selected={selected?.type} onClose={() => setOpen(false)}
      choose={machine => { saveJSON(key, machine); setChoice(machine); setOpen(false) }}/>}
  </>
}

const styles = StyleSheet.create({
  watch: { width: 39, height: 39, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: '#f1f1f1' },
  page: { paddingBottom: 28 },
  actions: { marginTop: 69.5, marginBottom: 50, flexDirection: 'row' },
  mode: { flex: 1, alignItems: 'center', gap: 11 },
  actionLabel: { fontSize: 13, lineHeight: 19, textAlign: 'center', color: '#16191b', fontWeight: '500' },
  heading: { marginHorizontal: 15, fontSize: 16, color: '#121416', fontWeight: '500', lineHeight: 24, marginBottom: 14 },
  cards: { paddingHorizontal: 15, gap: 15 },
  cover: { borderRadius: 10, overflow: 'hidden', backgroundColor: '#131519', width: '100%', aspectRatio: 2.153, minHeight: 135, maxHeight: 330 },
  photo: { flex: 1, alignItems: 'flex-start', justifyContent: 'flex-end', paddingHorizontal: 20, paddingBottom: 15, gap: 10 },
  pressed: { opacity: .82 },
  shade: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,.26)' },
  cardTitle: { color: 'white', fontSize: 21, fontWeight: '900', letterSpacing: 1, lineHeight: 28 },
  chip: { paddingHorizontal: 12, minHeight: 31, borderRadius: 5, backgroundColor: 'rgba(255,255,255,.26)', justifyContent: 'center' },
  chipText: { color: 'white', fontSize: 12, fontWeight: '500' },
  reminder: { marginHorizontal: 15, marginBottom: 18, flexDirection: 'row', padding: 12, borderRadius: 10, gap: 9, alignItems: 'center', backgroundColor: 'white' },
  more: { marginHorizontal: 15, marginTop: 27, marginBottom: 12, fontSize: 16, color: '#121416', fontWeight: '600' },
  list: { marginHorizontal: 15, borderRadius: 14, backgroundColor: 'white', paddingHorizontal: 14, overflow: 'hidden' },
  item: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#eee' },
  circle: { width: 29, height: 29, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  itemText: { flex: 1, fontSize: 15, color: '#141414', fontWeight: '500' },
})
