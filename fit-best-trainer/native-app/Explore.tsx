import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { ActivityIndicator, AppState, BackHandler, FlatList, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { VideoView, useVideoPlayer } from 'expo-video'
import { SafeAreaView } from 'react-native-safe-area-context'
import X from 'lucide-react-native/icons/x'
import ExploreDetail, { ExploreCover } from './ExploreDetail'
import ArrowLeft from 'lucide-react-native/icons/arrow-left'
import Heart from 'lucide-react-native/icons/heart'
import ListFilter from 'lucide-react-native/icons/list-filter'
import { MACHINE_MAP } from '../src/mock/data'
import type { MachineType } from '../src/types'
import { currentUserId } from '../src/utils/auth'
import { loadJSON, saveJSON } from '../src/utils/storage'
import { formatDuration } from '../src/utils/stats'
import {
  catalogDuration, durationGroup, fetchExploreCatalog, segmentAt, targetMetrics, useExploreCatalog,
  type CatalogEntry, type ExploreKind, type Segment,
} from './exploreCatalog'
import { useTrainingAwake } from './useTrainingAwake'

const titles = { VOD: '课程训练', SCENIC: '风景视频', PROGRAM: '训练程序' }
const durations = ['', '≤30', '30–45', '>45']

type Props = {
  machine: MachineType
  kind: ExploreKind
  onClose: () => void
  resume?: CatalogEntry
  onWatch: () => void
  onEquipment: (machine: MachineType, resume?: CatalogEntry) => void
}

function clock(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
}

export default function Explore(props: Props) {
  const owner = currentUserId() || 'guest'
  return <Directory key={JSON.stringify([owner, props.machine, props.kind])} {...props} owner={owner} />
}

function Directory({ machine: initial, kind, resume, onWatch, onClose, onEquipment, owner }: Props & { owner: string }) {
  const { t } = useTranslation()
  const [machine, setMachine] = useState(initial)
  const [selected, setSelected] = useState<CatalogEntry | undefined>(resume)
  const [playing, setPlaying] = useState(false)
  const [tag, setTag] = useState('')
  const [favoriteOnly, setFavoriteOnly] = useState(false)
  const [duration, setDuration] = useState(0)
  const [filter, setFilter] = useState(false)
  const favoriteKey = 'fitbest:explore:favorites:' + owner
  const [favorites, setFavorites] = useState(() => {
    const ids = loadJSON<string[]>(favoriteKey, [])
    return Array.isArray(ids) ? ids : []
  })
  const { data, loading, error, refresh } = useExploreCatalog(machine)
  const entries = data?.filter(item => item.kind === kind) ?? []
  const tags = [...new Set(entries.flatMap(item => item.tags).filter(Boolean))]
  const visible = entries.filter(item => (!tag || item.tags.includes(tag)) &&
    (!favoriteOnly || favorites.includes(item.id)) && (!duration || durationGroup(catalogDuration(item)) === duration))
  const activeHeart = selected ? favorites.includes(selected.id) : favoriteOnly
  const backToDirectory = selected !== undefined || machine !== initial

  function favorite() {
    if (!selected) { setFavoriteOnly(!favoriteOnly); return }
    const next = activeHeart ? favorites.filter(id => id !== selected.id) : [...favorites, selected.id]
    saveJSON(favoriteKey, next)
    setFavorites(next)
  }

  function resetFilters() {
    setTag('')
    setDuration(0)
    setFavoriteOnly(false)
  }

  function back() {
    if (playing) setPlaying(false)
    else if (selected) setSelected(undefined)
    else if (machine !== initial) { setMachine(initial); resetFilters() }
    else onClose()
  }

  const onHardwareBack = useEffectEvent(back)
  useEffect(() => {
    if (!backToDirectory) return
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { onHardwareBack(); return true })
    return () => subscription.remove()
  }, [backToDirectory])

  if (selected && !playing) return <ExploreDetail entry={selected} machine={machine} saved={activeHeart}
    favorite={favorite} onBack={back} onStart={() => setPlaying(true)}
    onEquipment={() => onEquipment(machine, selected)} onWatch={onWatch} />

  const equipment = <Pressable accessibilityRole="button" style={styles.action} onPress={() => onEquipment(machine, selected)}>
    <Text style={styles.actionText}>{t('连接器械')} · {t(MACHINE_MAP[machine].name)}</Text>
  </Pressable>

  return <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: '#fff' }}>
    <View style={styles.page}>
    <View style={styles.header}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('返回')} style={styles.icon} onPress={back}>
        <ArrowLeft size={26} color="#141719" strokeWidth={2.4} />
      </Pressable>
      <Text style={styles.title} numberOfLines={1} accessibilityRole="header">{selected?.title ?? t(titles[kind])}</Text>
      <Pressable accessibilityRole="button" accessibilityState={{ selected: activeHeart }} style={styles.icon}
        accessibilityLabel={t(selected ? activeHeart ? '取消收藏' : '收藏' : favoriteOnly ? '显示全部' : '我的收藏')} onPress={favorite}>
        <Heart size={selected ? 21 : 13} color={activeHeart ? '#f52939' : '#15172a'}
          fill={activeHeart ? '#f52939' : selected ? 'none' : '#15172a'} style={!selected ? styles.heart : undefined} />
        {!selected && <ListFilter color={activeHeart ? '#f52939' : '#15172a'} size={21} />}
      </Pressable>
    </View>
    {selected ? <ScrollView contentContainerStyle={styles.details}>
      {selected.kind === 'PROGRAM' ? <Program initial={selected} machine={machine} />
        : <Video entry={selected} machine={machine} />}
    </ScrollView> : <>
      {kind === 'SCENIC' && !!tags.length && <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipList}>
          {['', ...tags].map(label => <Pressable key={label} accessibilityRole="button"
            accessibilityState={{ selected: label === tag }} onPress={() => setTag(label)}
            style={[styles.chip, label === tag && styles.highlight]}>
            <Text style={[styles.actionText, label === tag && { color: 'white' }]}>{label || t('全部')}</Text>
          </Pressable>)}
        </ScrollView>
      </View>}
      <FlatList contentContainerStyle={styles.list} data={visible} keyExtractor={item => item.id}
        onRefresh={refresh} refreshing={loading} showsVerticalScrollIndicator={false}
        renderItem={({ item }) => <ContentCard entry={item} machine={machine} onPress={() => setSelected(item)} />}
        ListEmptyComponent={<View style={styles.empty}>
          {loading ? <ActivityIndicator size="large" /> : <>
            <Text style={styles.section}>{t(MACHINE_MAP[machine].name)}</Text>
            <Text style={styles.muted}>{t(error || (!entries.length ? '暂无已发布内容。' : favoriteOnly ? '暂无符合条件的收藏' : '暂无符合条件的内容'))}</Text>
            {entries.length ? <Pressable accessibilityRole="button" style={styles.primary} onPress={resetFilters}>
              <Text style={styles.white}>{t('显示全部')}</Text>
            </Pressable> : <>
              {!error && machine !== 'treadmill' && <Pressable accessibilityRole="button" style={styles.primary}
                onPress={() => { resetFilters(); setMachine('treadmill') }}>
                <Text style={styles.white}>{t('跑步机')} · {t(titles[kind])}</Text>
              </Pressable>}
              <Pressable accessibilityRole="button" style={styles.action} onPress={refresh}>
                <Text style={styles.actionText}>{t('重试')}</Text>
              </Pressable>
              {equipment}
            </>}
          </>}
        </View>} />
      {entries.length > 0 && <Pressable accessibilityRole="button" style={styles.filter} onPress={() => setFilter(true)}>
        <ListFilter size={17} strokeWidth={3} color={duration || tag ? '#f52939' : '#111'} />
        <Text style={styles.actionText}>{duration ? durations[duration] + ' ' + t('分钟').trim() : tag || t('筛选')}</Text>
      </Pressable>}
      {filter && <ExploreFilter tags={tags} initial={{ duration, tag }} onClose={() => setFilter(false)}
        onApply={next => { setTag(next.tag); setDuration(next.duration); setFilter(false) }} />}
    </>}
    </View>
  </SafeAreaView>
}

type Filters = { duration: number; tag: string }
function ExploreFilter({ initial, tags, onApply, onClose }: {
  initial: Filters; tags: string[]; onApply: (value: Filters) => void; onClose: () => void
}) {
  const { t } = useTranslation()
  const [duration, setDuration] = useState(initial.duration)
  const [tag, setTag] = useState(initial.tag)
  const choice = (label: string, active: boolean, select: () => void) =>
    <Pressable key={label} accessibilityRole="checkbox" accessibilityState={{ checked: active }}
      style={[styles.choice, active && styles.selected]} onPress={select}>
      <Text numberOfLines={2} style={[styles.choiceLabel, active && styles.red]}>{label}</Text>
    </Pressable>
  return <Modal transparent visible animationType="fade" onRequestClose={onClose} statusBarTranslucent>
    <View style={styles.overlay}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('关闭')} style={StyleSheet.absoluteFill} onPress={onClose}/>
      <SafeAreaView edges={['bottom']} style={styles.sheet}>
        <View style={styles.sheetTitle}>
          <Text style={styles.title} accessibilityRole="header">{t('筛选')}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={t('关闭')} onPress={onClose} style={styles.close} hitSlop={9}>
            <X size={15} color="#141518" />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.options}>
          {tags.length > 0 && <View style={styles.group}>
            <Text style={styles.section}>{t('标签')}</Text>
            <View style={styles.grid}>{tags.map(item => choice(item, tag === item, () => setTag(tag === item ? '' : item)))}</View>
          </View>}
          <View style={styles.group}>
            <Text style={styles.section}>{t('时长')}</Text>
            <View style={styles.grid}>{durations.slice(1).map((label, index) =>
              choice(label + ' ' + t('分钟').trim(), duration === index + 1, () => setDuration(duration === index + 1 ? 0 : index + 1)))}</View>
          </View>
        </ScrollView>
        <Pressable accessibilityRole="button" style={[styles.primary, styles.apply]} onPress={() => onApply({ tag, duration })}>
          <Text style={styles.white}>{t('筛选')}</Text>
        </Pressable>
      </SafeAreaView>
    </View>
  </Modal>
}

function ContentCard({ entry, machine, onPress }: { entry: CatalogEntry; machine: MachineType; onPress: () => void }) {
  const { t } = useTranslation()
  const scenic = entry.kind === 'SCENIC'
  const values = entry.segments.map(segment => targetMetrics(machine, segment)[0]?.value ?? 0)
  const peak = Math.max(...values, 1)
  const duration = catalogDuration(entry)
  const meta = [duration && formatDuration(duration), entry.tags[0], entry.coach, t(MACHINE_MAP[machine].name)]
  return <Pressable accessibilityRole="button" style={styles.card} onPress={onPress}>
    <ExploreCover key={entry.imageUrl} entry={entry} />
    <View style={[styles.shade, scenic && { backgroundColor: '#0004' }]} />
    <View style={[styles.caption, (scenic || !values.length) && { paddingBottom: 20 }]}>
      <Text style={styles.cardTitle} numberOfLines={2}>{entry.title}</Text>
      <Text style={styles.meta} numberOfLines={1}>{meta.filter(Boolean).join(' · ')}</Text>
    </View>
    {!scenic && !!values.length && <View style={styles.chart}>
      {entry.segments.map((segment, index) => {
        const ratio = values[index] / peak
        const color = ratio > 0.85 ? '#ff9c25' : ratio > 0.45 ? '#55d6bb' : '#3acfff'
        return <View key={index} style={{ flex: segment.seconds, height: 4 + ratio * 18, borderTopWidth: 3,
          borderTopColor: color, backgroundColor: color + '33' }} />
      })}
    </View>}
  </Pressable>
}

function Overview({ entry, machine }: { entry: CatalogEntry; machine: MachineType }) {
  const { t } = useTranslation()
  const duration = catalogDuration(entry)
  const info = [t(MACHINE_MAP[machine].name), duration && formatDuration(duration), entry.coach, ...entry.tags]
  return <View style={styles.panel}>
    <Text style={styles.section}>{entry.title}</Text>
    <Text style={styles.muted}>{info.filter(Boolean).join(' · ')}</Text>
    {!!entry.description && <Text style={styles.description}>{entry.description}</Text>}
  </View>
}

function SegmentList({ machine, segments, position }: { machine: MachineType; segments: Segment[]; position: number }) {
  const { t } = useTranslation()
  if (!segments.length) return null
  const active = segmentAt(segments, position)
  return <View style={styles.panel}>
    <Text style={styles.section}>{t('训练分段')}</Text>
    {segments.map((segment, index) => {
      const metrics = targetMetrics(machine, segment).map(item => t(item.label) + ' ' + item.value + ' ' + item.unit)
      return <View key={index} style={styles.segment}>
        <View style={[styles.dot, active === index && styles.highlight]} />
        <View style={styles.part}>
          <Text style={[styles.actionText, active === index && styles.red]}>{segment.title}</Text>
          {!!metrics.length && <Text style={styles.muted}>{metrics.join(' · ')}</Text>}
        </View>
        <Text style={styles.actionText}>{clock(segment.seconds)}</Text>
      </View>
    })}
  </View>
}

function Video({ entry, machine }: { entry: CatalogEntry; machine: MachineType }) {
  const [attempt, setAttempt] = useState(0)
  const [time, setTime] = useState(0)
  return <>
    <Player key={attempt} uri={entry.videoUrl} onTime={setTime} onRetry={() => { setAttempt(n => n + 1); setTime(0) }} />
    <Overview entry={entry} machine={machine} />
    <SegmentList machine={machine} segments={entry.segments} position={time} />
  </>
}

function Player({ uri, onTime, onRetry }: { uri?: string; onTime: (seconds: number) => void; onRetry: () => void }) {
  const { t } = useTranslation()
  const player = useVideoPlayer(uri ? { uri, contentType: 'progressive' } : null, video => {
    video.timeUpdateEventInterval = 0.5
    if (uri) video.play()
  })
  const [status, setStatus] = useState(player.status)
  useEffect(() => {
    const progress = player.addListener('timeUpdate', event => onTime(Math.floor(event.currentTime)))
    const listener = player.addListener('statusChange', event => setStatus(event.status))
    const app = AppState.addEventListener('change', state => { if (state !== 'active') player.pause() })
    return () => { progress.remove(); listener.remove(); app.remove() }
  }, [player, onTime])
  if (!uri || status === 'error' || player.status === 'error') return <View style={styles.panel}>
    <Text style={styles.muted}>{t('暂时无法播放视频。')}</Text>
    <Pressable accessibilityRole="button" style={styles.action} onPress={onRetry}>
      <Text style={styles.actionText}>{t('重试播放')}</Text>
    </Pressable>
  </View>
  return <VideoView player={player} nativeControls contentFit="contain" style={styles.video} />
}

function Program({ initial, machine }: { initial: CatalogEntry; machine: MachineType }) {
  const { t } = useTranslation()
  const [entry, setEntry] = useState(initial)
  const [elapsed, setElapsed] = useState(0)
  const [start, setStart] = useState<number>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef<AbortController | null>(null)
  const duration = entry.segments.reduce((sum, segment) => sum + segment.seconds, 0)
  const completed = elapsed >= duration
  const running = start !== undefined && !completed
  const active = entry.segments[segmentAt(entry.segments, elapsed)]
  useTrainingAwake(running)

  useEffect(() => () => {
    pending.current?.abort()
    pending.current = null
  }, [])

  useEffect(() => {
    if (start === undefined || !running) return
    const timer = setInterval(() => setElapsed(Math.min(duration, (performance.now() - start) / 1000)), 250)
    const listener = AppState.addEventListener('change', state => { if (state !== 'active') setStart(undefined) })
    return () => { clearInterval(timer); listener.remove() }
  }, [start, running, duration])

  // A new session must use the latest published segments. Resume keeps its original snapshot.
  async function begin() {
    if (pending.current) return
    const request = new AbortController()
    pending.current = request
    setBusy(true)
    setError('')
    try {
      const items = await fetchExploreCatalog(machine, request)
      if (pending.current !== request) return
      const current = items.find(item => item.kind === 'PROGRAM' && item.id === initial.id)
      if (!current) { setError('该训练程序已下架。'); return }
      setEntry(current)
      setElapsed(0)
      if (AppState.currentState === 'active') setStart(performance.now())
    } catch {
      if (pending.current === request) setError('内容加载失败，请重试。')
    } finally {
      if (pending.current === request) { pending.current = null; setBusy(false) }
    }
  }

  return <>
    <Overview entry={entry} machine={machine} />
    <View style={styles.panel}>
      <Text style={styles.counter}>{clock(Math.floor(elapsed))} / {clock(duration)}</Text>
      <Text accessibilityLiveRegion="polite" style={styles.section}>{completed ? t('跟练计时结束') : active?.title}</Text>
      {active && <Text style={styles.muted}>{targetMetrics(machine, active)
        .map(item => t(item.label) + ' ' + item.value + ' ' + item.unit).join(' · ')}</Text>}
      {!!error && <Text style={styles.red}>{t(error)}</Text>}
      <Pressable accessibilityRole="button" style={styles.primary} disabled={busy} onPress={() => {
        if (running) setStart(undefined)
        else if (elapsed > 0 && !completed) setStart(performance.now() - elapsed * 1000)
        else void begin()
      }}>
        <Text style={styles.white}>{t(busy ? '正在加载…' : running ? '暂停' : completed ? '重新开始' : elapsed ? '继续' : '开始跟练')}</Text>
      </Pressable>
      {!completed && (running || elapsed > 0) && <Pressable accessibilityRole="button" style={styles.action}
        onPress={() => { setStart(undefined); setElapsed(0) }}><Text style={styles.actionText}>{t('结束计时')}</Text></Pressable>}
      <Text style={styles.muted}>{t('跟练仅提示分段目标，不控制器械或保存训练记录。')}</Text>
    </View>
    <SegmentList machine={machine} segments={entry.segments} position={elapsed} />
  </>
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#f8f8f8' },
  header: { height: 56, paddingHorizontal: 5, flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff' },
  icon: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  heart: { position: 'absolute', top: 19, right: 10, zIndex: 1, backgroundColor: '#fff' },
  title: { flex: 1, textAlign: 'center', color: '#050607', fontSize: 18, fontWeight: '500' },
  list: { paddingTop: 10, paddingBottom: 90, paddingHorizontal: 15, gap: 10 },
  card: { minHeight: 180, justifyContent: 'flex-end', borderRadius: 10, overflow: 'hidden', backgroundColor: '#383d54' },
  shade: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(11,14,51,0.52)' },
  caption: { gap: 4, paddingHorizontal: 20, paddingTop: 24, paddingBottom: 49 },
  cardTitle: { color: '#fff', fontSize: 21, fontWeight: '800' },
  meta: { color: '#fff', fontSize: 13 },
  chart: { position: 'absolute', left: 14, right: 14, bottom: 8, flexDirection: 'row', alignItems: 'flex-end' },
  filter: { position: 'absolute', bottom: 32, alignSelf: 'center', flexDirection: 'row', gap: 4, paddingHorizontal: 26,
    minWidth: 116, minHeight: 50, justifyContent: 'center', alignItems: 'center', borderRadius: 25, backgroundColor: '#fff', elevation: 4 },
  overlay: { flex: 1, backgroundColor: '#0008', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#fff', maxHeight: '85%', paddingHorizontal: 15, borderTopLeftRadius: 14, borderTopRightRadius: 14 },
  sheetTitle: { flexDirection: 'row', alignItems: 'center', height: 66, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#ebebee' },
  close: { position: 'absolute', right: 5, borderRadius: 15, width: 30, height: 30, alignItems: 'center', justifyContent: 'center', backgroundColor: '#eee' },
  group: { gap: 21 }, options: { paddingTop: 34, paddingBottom: 60, gap: 50 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  choice: { flexGrow: 1, width: '30%', maxWidth: '32%', borderRadius: 6, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, minHeight: 48, backgroundColor: '#f3f3f3' },
  choiceLabel: { textAlign: 'center', color: '#151719', fontSize: 14 },
  selected: { backgroundColor: '#ffedf0' },
  apply: { minHeight: 59, marginBottom: 32 },
  chipList: { paddingHorizontal: 15, paddingVertical: 10, gap: 8 },
  chip: { paddingHorizontal: 16, minHeight: 36, justifyContent: 'center', borderRadius: 18, backgroundColor: '#eeeef0' },
  empty: { paddingTop: 110, gap: 15, alignItems: 'center' },
  muted: { fontSize: 13, lineHeight: 20, color: '#73767e' },
  details: { padding: 15, paddingBottom: 32, gap: 15 },
  panel: { padding: 16, backgroundColor: '#fff', borderRadius: 13, gap: 10 },
  section: { color: '#151719', fontSize: 18, fontWeight: '700' },
  description: { fontSize: 14, color: '#25272d', lineHeight: 22 },
  video: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#111' },
  segment: { minHeight: 52, paddingVertical: 6, flexDirection: 'row', gap: 12, alignItems: 'center' },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#d5d7db' },
  highlight: { backgroundColor: '#f52939' },
  part: { flex: 1, gap: 3 },
  counter: { fontSize: 28, fontWeight: '700', color: '#151719', fontVariant: ['tabular-nums'] },
  primary: { minHeight: 52, paddingHorizontal: 24, justifyContent: 'center', alignItems: 'center', borderRadius: 11, backgroundColor: '#f52939' },
  white: { color: '#fff', fontWeight: '700', fontSize: 16 },
  action: { paddingHorizontal: 18, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: '#fff' },
  actionText: { color: '#111', fontSize: 15, fontWeight: '500' },
  red: { color: '#f52939' },
})
