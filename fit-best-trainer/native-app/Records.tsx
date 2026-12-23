import { useRef, useState, type ReactNode } from 'react'
import { Alert, FlatList, Image, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import CirclePlus from 'lucide-react-native/icons/circle-plus'
import Ellipsis from 'lucide-react-native/icons/ellipsis'
import Dumbbell from 'lucide-react-native/icons/dumbbell'
import Trophy from 'lucide-react-native/icons/trophy'
import Medal from 'lucide-react-native/icons/medal'
import UserRound from 'lucide-react-native/icons/user-round'
import Link2 from 'lucide-react-native/icons/link-2'
import CalendarDays from 'lucide-react-native/icons/calendar-days'
import ClipboardList from 'lucide-react-native/icons/clipboard-list'
import { MachineIcon } from './SportIcons'
import { DetailHeader, detailStyles as ui } from './DetailUI'
import RecordChart, { RecordSheet, RecordStamp, SheetOption } from './RecordChart'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import { deleteSession, deleteStrengthSession, flushMachineSessions } from '../src/api'
import { EXTERNAL_APPS, MACHINES, MACHINE_MAP, MODE_LABELS } from '../src/mock/data'
import { EQUIPMENT_LABELS } from '../src/mock/strength'
import { PIN_MACHINE_MAP } from '../src/mock/pinMachines'
import type { MachineSession, StrengthSession } from '../src/types'
import { formatVolume, setVolume } from '../src/utils/strength'
import { formatTime } from '../src/utils/format'
import { loadJSON } from '../src/utils/storage'
import { MachineSessionMetrics, WorkoutMetrics } from './MachineResult'
import { useTrainingOverview } from '../src/hooks/useTrainingOverview'
import { currentUserId, getSessionUser, isCloudAccount, isCloudAuthed } from '../src/utils/auth'
import { WorkoutShareButton } from './SharedWorkout'
import { initialRecordKey, isRaceRecord, matchesFilter, recordKey, workoutTarget, type RaceRecord, type RecordFilter, type RecordItem } from './recordDetails'

const filters: RecordFilter[] = ['all', 'strength', 'race', ...MACHINES.map(machine => machine.type)]
type Props = { onClose: () => void; initialId?: string; onPlanHistory: () => void; onOpenShare: () => void }

function CardioInfo({ session }: { session: MachineSession }) {
  const { t } = useTranslation()
  const goal = workoutTarget(session, t)
  return <>
    <Text style={styles.secondary}>
      {goal || t(MODE_LABELS[session.mode])}
      {session.mode === 'free' ? '' : session.completed ? t(' · 目标达成') : t(' · 提前结束')}
    </Text>
    {session.a1Acceptance && <Text style={styles.warning}>{t('A1 模拟验收')}</Text>}
    {session.syncState && <Text style={styles.warning}>{t(session.syncState === 'failed' ? '同步失败' : '待同步')}</Text>}
  </>
}

function StrengthDetails({ session }: { session: StrengthSession }) {
  const { t } = useTranslation()
  const pin = session.source === 'pin'
  const machine = session.machineId && PIN_MACHINE_MAP[session.machineId]
  const best = session.bestSet
  return <>
    <Text style={styles.secondary}>{t(machine ? machine.name : EQUIPMENT_LABELS[session.equipment])}
      {pin ? ` · ${t('智能插销')}` : ''}</Text>
    <WorkoutMetrics metrics={[
      { label: t('总用时'), value: formatTime(session.durationSec) },
      { label: t('总训练量'), value: formatVolume(session.volumeKg) },
      { label: t('组数'), value: String(session.sets.length) },
      { label: t('总次数'), value: String(session.totalReps) },
      ...(session.e1rm > 0 ? [{ label: t('预估 1RM'), value: `${session.e1rm} kg` }] : []),
      ...(best ? [{ label: t('最佳组'), value: `${best.weight ? best.weight + ' kg' : t('自重')} × ${best.reps}` }] : []),
    ]} />
    <View style={styles.tableRow}>
      <Text style={[styles.secondary, styles.number]}>{t('组')}</Text>
      {[t('重量'), t('次数'), pin ? t('幅度') : 'RPE', t('容量')].map(label =>
        <Text key={label} style={[styles.secondary, styles.cell]}>{label}</Text>)}
    </View>
    {session.sets.map((set, i) => <View style={styles.tableRow} key={i}>
      <Text style={styles.number}>{i + 1}</Text>
      <Text style={styles.cell}>{set.weight ? `${set.weight} kg` : t('自重')}</Text>
      <Text style={styles.cell}>{set.reps}</Text>
      <Text style={styles.cell}>{pin ? (set.romCm ? `${set.romCm} cm` : '—') : set.rpe ?? '—'}</Text>
      <Text style={styles.cell}>{set.weight ? `${setVolume(set)} kg` : '—'}</Text>
    </View>)}
  </>
}

function FilterIcon({ filter, color }: { filter: RecordFilter; color: string }) {
  if (filter === 'all') return <ClipboardList size={20} color={color} />
  if (filter === 'strength') return <Dumbbell size={20} color={color} />
  if (filter === 'race') return <Trophy size={20} color={color} />
  return <MachineIcon machine={filter} color={color} />
}

function RaceSplits({ title, times, color }: { title: string; times: number[]; color: string }) {
  const peak = Math.max(1, ...times)
  return <View style={ui.card}>
    <Text style={ui.section}>{title}</Text>
    {times.map((seconds, index) => <View key={index} style={styles.split}>
      <Text style={styles.number}>{index + 1}</Text>
      <View style={styles.track}>
        <View style={[styles.fill, { backgroundColor: color, width: `${100 * seconds / peak}%` }]} />
      </View>
      <Text style={styles.duration}>{formatTime(seconds)}</Text>
    </View>)}
  </View>
}

// 直接从健康页打开时保留原有日期、指标及滚动位置。管理操作仍由各自的赛事应用提供。
export function RaceRecordModal({ session, onClose, notice }: { session: RaceRecord; onClose: () => void; notice?: ReactNode }) {
  const { t, i18n } = useTranslation()
  const app = EXTERNAL_APPS.find(item => item.id === session.app)
  const color = session.app === 'hyrox' ? '#e03e34' : '#60a92c'
  return <Modal animationType="slide" onRequestClose={onClose}>
    <SafeAreaView style={ui.screen}>
      <DetailHeader title={t('训练详情')} onBack={onClose} />
      <ScrollView contentContainerStyle={ui.content}>
        {notice}
        <View style={ui.card}>
          <View style={ui.row}>
            <View style={[styles.glyph, { backgroundColor: color }]}><Trophy size={18} color="#fff" /></View>
            <Text style={[ui.section, styles.grow]}>{session.app.toUpperCase()}</Text>
            {session.completed !== undefined && <Text style={session.completed ? styles.finished : styles.secondary}>
              {t(session.completed ? '已完成' : '未完成')}
            </Text>}
          </View>
          <View style={styles.detailHead}>
            <View style={styles.grow}>
              <Text style={styles.hero} numberOfLines={1} adjustsFontSizeToFit>
                {(session.distanceM / 1000).toFixed(2)}<Text style={styles.unit}> {t('公里')}</Text>
              </Text>
              <Text style={styles.secondary}>{new Date(session.date).toLocaleString(i18n.language)}</Text>
            </View>
          </View>
          <WorkoutMetrics metrics={[
            { label: t('总用时'), value: formatTime(session.durationSec) },
            ...(session.avgHr != null ? [{ label: t('平均心率'), value: session.avgHr + ' bpm' }] : []),
            ...(session.maxHr != null ? [{ label: t('最高心率'), value: session.maxHr + ' bpm' }] : []),
          ]} />
        </View>
        {!!session.moduleTimes?.length && <RaceSplits title={t('每组用时')} times={session.moduleTimes} color={color} />}
        {!!session.runSplits?.length && <RaceSplits title={t('跑步分段')} times={session.runSplits} color="#00bea6" />}
        {app && <Pressable accessibilityRole="link" style={ui.secondary} onPress={() => {
          void Linking.openURL('https://cloud.thinkfiter.com' + app.href + '#/records')
            .catch(() => Alert.alert(t('打开失败，请重试')))
        }}>
          <Text style={ui.secondaryText}>{t('在 {{app}} 中管理记录', { app: app.name })} ↗</Text>
        </Pressable>}
      </ScrollView>
    </SafeAreaView>
  </Modal>
}

function Entry({ record, onSelect, showMachine }: { record: RecordItem; onSelect: () => void; showMachine: boolean }) {
  const { t } = useTranslation()
  const cardio = record.app === 'cardio' ? record : undefined
  const strength = record.app === 'strength' ? record : undefined
  const metrics = [
    strength ? [formatVolume(strength.volumeKg), t('总训练量')] : [(record.distanceM / 1000).toFixed(2), t('公里')],
    [formatTime(record.durationSec), t('时间')],
    strength ? [String(strength.totalReps), t('总次数')] : cardio ? [String(cardio.calories), t('热量')]
      : [record.completed === undefined ? '—' : t(record.completed ? '已完成' : '未完成'), t('完成状态')],
  ]
  const heading = cardio ? t(cardio.mode === 'free' ? '快速开始' : MODE_LABELS[cardio.mode])
    : strength?.exerciseName ?? record.app.toUpperCase()
  return <Pressable accessibilityRole="button" style={styles.entry} onPress={onSelect}>
    <View style={styles.entryHead}>
      <View style={styles.glyph}><FilterIcon filter={cardio?.machine ?? (strength ? 'strength' : 'race')} color="#fff" /></View>
      <View style={styles.grow}>
        <Text style={styles.entryName}>{heading}</Text>
        {cardio && showMachine && <Text style={ui.muted}>{t(MACHINE_MAP[cardio.machine]?.name ?? cardio.machine)}</Text>}
        {strength && <Text style={styles.secondary}>{t(EQUIPMENT_LABELS[strength.equipment])}
          {strength.source === 'pin' ? ` · ${t('智能插销')}` : ''} · {t('{{count}} 组 · {{reps}} 次', { count: strength.sets.length, reps: strength.totalReps })}</Text>}
        {cardio && (cardio.mode !== 'free' || cardio.a1Acceptance || cardio.syncState) && <CardioInfo session={cardio} />}
      </View>
      <RecordStamp date={record.date} />
    </View>
    <View style={styles.entryStats}>
      {metrics.map(([value, label], index) => <View key={label} style={[styles.stat, index === 1 && styles.middle]}>
        <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
        <Text style={styles.date}>{label}</Text>
      </View>)}
    </View>
  </Pressable>
}

function PersonalBests({ session, sessions }: { session: MachineSession; sessions: MachineSession[] }) {
  const { t } = useTranslation()
  if (session.a1Acceptance) return null
  const peers = sessions.filter(item => !item.a1Acceptance && item.machine === session.machine)
  const awards = ([
    ['distanceM', '最长距离'], ['durationSec', '最长时长'], ['avgSpeed', '最快均速'], ['power', '最大功率'],
  ] as const).filter(([key]) => session[key] > 0 && peers.every(item => !(item[key] > session[key])))
  if (!awards.length) return null
  return <View style={ui.card}>
    <View style={ui.row}>
      <View style={[styles.glyph, styles.award]}><Medal size={19} color="#fff" /></View>
      <Text style={styles.entryName}>{t('我的成就')}</Text>
    </View>
    <View style={styles.badges}>
      {awards.map(([key, label]) => <View key={key} style={styles.badge}>
        <View style={styles.medal}><Trophy size={28} strokeWidth={2.2} color="#ffda6a" /></View>
        <Text style={styles.badgeName}>{t(label)}</Text>
      </View>)}
    </View>
  </View>
}

export default function Records(props: Props) {
  const owner = currentUserId()
  return <RecordList key={owner ?? 'guest'} {...props} owner={owner} />
}

function RecordList({ onClose, initialId, onPlanHistory, onOpenShare, owner }: Props & { owner: string | null }) {
  const { t } = useTranslation()
  const overview = useTrainingOverview(owner, isCloudAccount() && !isCloudAuthed())
  const [selected, setSelected] = useState(() => initialRecordKey(initialId))
  const [filterChoice, setFilter] = useState<RecordFilter>()
  const [sheet, setSheet] = useState<'filter' | 'actions'>()
  const [preferred] = useState(() => loadJSON<RecordFilter>('fitbest:sport-machine:' + owner, 'spin'))
  const user = getSessionUser()
  const filter = filterChoice ?? (filters.includes(preferred) && overview.all.every(item => matchesFilter(item, preferred)) ? preferred : 'all')
  const filterLabel = (value: RecordFilter) => t(value === 'all' ? '全部' : value === 'strength' ? '力量' : value === 'race'
    ? '赛事' : value === 'spin' ? '室内单车' : MACHINE_MAP[value].name)
  const [syncing, setSyncing] = useState(false)
  const refreshing = syncing || overview.refreshing
  const [deleting, setDeleting] = useState(false)
  const deletingRef = useRef(false)
  const [error, setError] = useState('')

  async function refresh() {
    if (refreshing || deletingRef.current) return
    setSyncing(true)
    setError('')
    try {
      if (currentUserId() !== owner) throw new Error(t('登录账号已切换'))
      await flushMachineSessions(true)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('记录加载失败，请重试。'))
    } finally {
      overview.retry()
      setSyncing(false)
    }
  }

  const records = overview.all.filter(item => matchesFilter(item, filter))
  const session = overview.all.find(item => recordKey(item) === selected)
  const editable = session?.app === 'cardio' || session?.app === 'strength' ? session : undefined

  async function remove(record: MachineSession | StrengthSession) {
    if (deletingRef.current) return
    deletingRef.current = true
    setDeleting(true)
    setError('')
    try {
      if (currentUserId() !== owner) throw new Error(t('登录账号已切换'))
      if (record.kind === 'strength') await deleteStrengthSession(record.id, owner)
      else await deleteSession(record.id)
      setSelected(undefined)
      overview.retry()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('删除记录失败，请重试。'))
    } finally {
      deletingRef.current = false
      setDeleting(false)
    }
  }

  function closeDetail() {
    if (deletingRef.current) return
    setError('')
    setSelected(undefined)
  }

  const notice = <>
    {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
    {(!overview.online || overview.failed) && <Text style={styles.secondary}>{t(!overview.online
      ? '当前离线，显示此设备可用的训练记录。' : '部分训练记录加载失败，已显示此设备可用的记录。')}</Text>}
    {(overview.failed || overview.sessions.some(item => item.syncState)) && <Pressable accessibilityRole="button"
      disabled={refreshing || deleting} style={styles.button} onPress={() => void refresh()}>
      <Text>{t(refreshing ? '正在同步…' : overview.failed ? '重试' : '重试同步')}</Text>
    </Pressable>}
  </>

  function confirmDelete() {
    if (!editable || deletingRef.current) return
    Alert.alert(t('删除这条记录'), t('删除后无法恢复，训练统计也会重新计算。'), [
      { text: t('取消'), style: 'cancel' },
      { text: t('确认删除'), style: 'destructive', onPress: () => void remove(editable) },
    ])
  }

  return <View style={ui.screen}>
    <DetailHeader title={filterLabel(filter)} onTitle={() => setSheet('filter')} onBack={onClose}
      right={<Pressable accessibilityRole="button" accessibilityLabel={t('更多服务')} style={styles.headerButton}
        onPress={() => setSheet('actions')}><CirclePlus size={24} color="#111" strokeWidth={2.1} /></Pressable>} />
    <FlatList contentContainerStyle={styles.page} refreshing={refreshing} onRefresh={() => void refresh()}
      data={records} keyExtractor={recordKey} showsVerticalScrollIndicator={false}
      ListHeaderComponent={<View>
        {notice}
        <RecordChart key={filter} now={overview.time} records={overview.counted.filter(item => matchesFilter(item, filter))}
          strength={filter === 'strength'} loading={overview.loading} />
        <View style={styles.listHeading}>
          <Text accessibilityRole="header" style={styles.title}>{t('运动记录')}</Text>
          {!overview.loading && records.length > 0 && <Text style={ui.muted}>{t('共 {{count}} 次训练', { count: records.length })}</Text>}
        </View>
      </View>}
      renderItem={({ item }) => <Entry record={item} showMachine={filter === 'all'}
        onSelect={() => { setError(''); setSelected(recordKey(item)) }} />}
      ListEmptyComponent={<View style={styles.empty}>
        <ClipboardList size={45} strokeWidth={1.5} color="#cecece" />
        <Text style={ui.muted}>{t(refreshing || overview.loading ? '正在加载…' : '还没有这类训练记录')}</Text>
      </View>} />
    {sheet && <RecordSheet title={t(sheet === 'filter' ? '设备类型' : '运动记录')} close={() => setSheet(undefined)}>
      {sheet === 'filter' ? filters.map(value => <SheetOption key={value} label={filterLabel(value)}
        checked={value === filter} icon={<FilterIcon filter={value} color={value === filter ? '#fb2637' : '#919191'} />}
        onPress={() => { setFilter(value); setSheet(undefined) }} />) : <>
        <SheetOption label={t('计划训练记录')} icon={<CalendarDays size={20} color="#428cff" />}
          onPress={() => { setSheet(undefined); onPlanHistory() }} />
        <SheetOption label={t('打开分享链接')} icon={<Link2 size={20} color="#00bbaa" />}
          onPress={() => { setSheet(undefined); onOpenShare() }} />
      </>}
    </RecordSheet>}
    {isRaceRecord(session) ? <RaceRecordModal session={session} onClose={closeDetail} notice={notice} />
      : !!selected && <Modal animationType="slide" onRequestClose={closeDetail}>
      <SafeAreaView style={ui.screen}>
        <DetailHeader title={t('训练详情')} onBack={closeDetail} disabled={deleting}
          right={editable && <Pressable accessibilityRole="button" accessibilityLabel={t('删除记录')}
            style={styles.headerButton} disabled={deleting} onPress={confirmDelete}>
            <Ellipsis size={25} color="#151719" />
          </Pressable>} />
        <ScrollView contentContainerStyle={ui.content}>
          {notice}
          {editable ? <>
            <View style={ui.card}>
              <View style={styles.detailHead}>
                <View style={styles.grow}>
                  <Text numberOfLines={1} adjustsFontSizeToFit style={styles.hero}>
                    {editable.app === 'strength' ? formatVolume(editable.volumeKg)
                      : <>{(editable.distanceM / 1000).toFixed(2)}<Text style={styles.unit}> {t('公里')}</Text></>}
                  </Text>
                  <Text style={styles.secondary}>{new Date(editable.date).toLocaleString()}</Text>
                </View>
                <View style={styles.owner}>
                  {user?.avatar ? <Image source={{ uri: user.avatar }} style={styles.avatar} />
                    : <View style={styles.avatar}><UserRound size={31} color="#18bfbd" /></View>}
                  <Text style={styles.ownerName} numberOfLines={1}>{user?.nickname}</Text>
                </View>
              </View>
              {editable.app === 'strength' ? <>
                <Text style={ui.section}>{editable.exerciseName}</Text>
                <StrengthDetails session={editable} />
              </> : <MachineSessionMetrics session={editable} />}
            </View>
            {editable.app === 'cardio' && <>
              <PersonalBests session={editable} sessions={overview.counted.filter(item => item.app === 'cardio')} />
              <View style={ui.card}>
                <View style={ui.row}>
                  <View style={[styles.glyph, styles.sport]}><MachineIcon machine={editable.machine} color="#fff" /></View>
                  <Text style={ui.section}>{filterLabel(editable.machine)}</Text>
                </View>
                <CardioInfo session={editable} />
                {editable.a1Acceptance && <Text style={ui.muted}>{editable.machineSerialNo}
                  {editable.endedAt ? ` · ${t('结束时间')} ${new Date(editable.endedAt).toLocaleString()}` : ''}</Text>}
              </View>
            </>}
            {!deleting && <WorkoutShareButton session={editable} />}
            <Pressable accessibilityRole="button" style={ui.secondary} disabled={deleting} onPress={confirmDelete}>
              <Text style={ui.error}>{t(deleting ? '删除中…' : '删除记录')}</Text>
            </Pressable>
          </> : <Text style={ui.muted}>{t(overview.loading ? '正在加载…' : '未找到这条训练记录')}</Text>}
        </ScrollView>
      </SafeAreaView>
    </Modal>}
  </View>
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 15, gap: 12, paddingBottom: 32 },
  listHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  headerButton: { width: 38, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, fontWeight: '700', color: '#141719' },
  grow: { flex: 1, gap: 3 },
  secondary: { color: '#858585', fontSize: 13 },
  finished: { fontSize: 13, fontWeight: '600', color: '#008e75', backgroundColor: '#e9faf5', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12 },
  split: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 24 },
  track: { flex: 1, height: 9, backgroundColor: '#f1f2f3', borderRadius: 5, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 5 },
  duration: { minWidth: 64, textAlign: 'right', fontVariant: ['tabular-nums'], color: '#1a1a1a', fontWeight: '600' },
  warning: { color: '#bf5221', fontSize: 13 },
  error: { color: '#cf2135' },
  button: { minHeight: 44, justifyContent: 'center', alignItems: 'center', backgroundColor: '#fff', borderRadius: 10 },
  empty: { alignItems: 'center', paddingTop: 21, gap: 18 },
  entry: { backgroundColor: '#fff', borderRadius: 11, paddingHorizontal: 15 },
  entryHead: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 63, paddingVertical: 13,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#eaeaea' },
  entryName: { color: '#151719', fontWeight: '500', fontSize: 14 },
  glyph: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fb2637', borderRadius: 15 },
  date: { color: '#919191', fontSize: 11 },
  entryStats: { flexDirection: 'row', paddingTop: 30, paddingBottom: 23, alignItems: 'center' },
  stat: { flex: 1, alignItems: 'center', gap: 10, paddingHorizontal: 4 },
  middle: { flex: 1.3, borderLeftWidth: StyleSheet.hairlineWidth, borderRightWidth: StyleSheet.hairlineWidth, borderColor: '#eee' },
  statValue: { fontSize: 20, fontWeight: '800', color: '#17191b', fontVariant: ['tabular-nums'] },
  detailHead: { flexDirection: 'row', gap: 8, paddingHorizontal: 10, alignItems: 'center', paddingTop: 6, paddingBottom: 14 },
  owner: { alignItems: 'center', gap: 7, minWidth: 68, maxWidth: '34%' },
  ownerName: { fontSize: 19, color: '#111', fontWeight: '800' },
  avatar: { backgroundColor: '#cef6f6', borderRadius: 28, width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
  hero: { color: '#070707', fontSize: 43, fontWeight: '700' },
  unit: { color: '#141719', fontSize: 14, fontWeight: '500' },
  award: { backgroundColor: '#46a6ff' },
  sport: { backgroundColor: '#00cdac' },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingVertical: 7 },
  badge: { alignItems: 'center', gap: 8, width: '28%' },
  badgeName: { color: '#151719', fontSize: 12, fontWeight: '600', textAlign: 'center' },
  medal: { width: 67, height: 67, borderRadius: 34, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#383fc7', borderWidth: 2, borderColor: '#facb61' },
  tableRow: { flexDirection: 'row', gap: 4, alignItems: 'center', paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#eee' },
  number: { width: 23, color: '#777' },
  cell: { flex: 1, fontSize: 13, fontVariant: ['tabular-nums'] },
})
