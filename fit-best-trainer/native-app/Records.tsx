import { useState } from 'react'
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { deleteSession, deleteStrengthSession, flushMachineSessions } from '../src/api'
import { MACHINES, MACHINE_MAP, MODE_LABELS } from '../src/mock/data'
import type { MachineSession, MachineType, StrengthSession } from '../src/types'
import { formatVolume } from '../src/utils/strength'
import { formatTime } from '../src/utils/format'
import { MachineSessionMetrics } from './MachineResult'
import { useTrainingOverview } from '../src/hooks/useTrainingOverview'
import { currentUserId, isCloudAccount, isCloudAuthed } from '../src/utils/auth'

type Filter = 'all' | 'strength' | 'race' | MachineType
const filters: Filter[] = ['all', 'strength', 'race', ...MACHINES.map(machine => machine.type)]

function duration(seconds: number) {
  if (seconds < 60) return `${seconds}s`
  return formatTime(seconds)
}

export default function Records({ onClose, initialId }: { onClose: () => void; initialId?: string }) {
  const { t } = useTranslation()
  const overview = useTrainingOverview(currentUserId(), isCloudAccount() && !isCloudAuthed())
  const [selected, setSelected] = useState(initialId ? `cardio:${initialId}` : undefined)
  const [filter, setFilter] = useState<Filter>('all')
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  async function refresh() {
    setRefreshing(true)
    setError('')
    try {
      await flushMachineSessions(true)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('记录加载失败，请重试。'))
    } finally {
      overview.retry()
      setRefreshing(false)
    }
  }

  const records = overview.all.filter(item => filter === 'all' || (filter === 'strength' && item.app === 'strength') ||
    (filter === 'race' && (item.app === 'hyrox' || item.app === 'btwe')) ||
    (item.app === 'cardio' && item.machine === filter))
  const session = overview.all.find((item): item is Extract<typeof item, { app: 'cardio' | 'strength' }> =>
    (item.app === 'cardio' || item.app === 'strength') && `${item.app}:${item.id}` === selected)
  async function remove(record: MachineSession | StrengthSession) {
    try {
      if (record.kind === 'strength') await deleteStrengthSession(record.id)
      else await deleteSession(record.id)
      setSelected(undefined)
      overview.retry()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('删除记录失败，请重试。'))
    }
  }

  return <ScrollView contentContainerStyle={styles.page}
    refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
    <View style={styles.heading}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('返回')} style={styles.back}
        onPress={session ? () => setSelected(undefined) : onClose}><Text style={styles.backText}>‹</Text></Pressable>
      <Text accessibilityRole="header" style={styles.title}>{t(session ? '训练详情' : '训练记录')}</Text>
    </View>
    {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
    {overview.failed && !error && <Text style={styles.secondary}>{t('云端记录暂时无法加载，已显示本机记录。')}</Text>}
    {!session && <View style={styles.filters}>
      {filters.map(value => <Pressable key={value} accessibilityRole="tab" accessibilityState={{ selected: filter === value }}
        style={[styles.filter, filter === value && styles.filterActive]} onPress={() => { setSelected(undefined); setFilter(value) }}>
        <Text style={filter === value ? styles.filterActiveText : styles.secondary}>
          {t(value === 'all' ? '全部' : value === 'strength' ? '力量' : value === 'race' ? '赛事' : MACHINE_MAP[value].name)}
        </Text>
      </Pressable>)}
    </View>}
    {session ? <View style={styles.card}>
      <Text style={styles.name}>{session.kind === 'strength' ? session.exerciseName
        : `${t(MACHINE_MAP[session.machine]?.name ?? session.machine)} · ${t(MODE_LABELS[session.mode])}`}</Text>
      <Text style={styles.secondary}>{new Date(session.date).toLocaleString()}</Text>
      {session.kind === 'strength' ? <View style={styles.metrics}>
        {[
          ['总用时', duration(session.durationSec)], ['总训练量', formatVolume(session.volumeKg)],
          ['组数', String(session.sets.length)], ['总次数', String(session.totalReps)],
        ].map(([label, value]) => <View style={styles.metric} key={label}>
          <Text style={styles.secondary}>{t(label)}</Text>
          <Text style={styles.name}>{value}</Text>
        </View>)}
      </View> : <MachineSessionMetrics session={session} />}
      {session.kind === 'strength' && session.sets.map((set, index) => <Text key={index} style={styles.secondary}>
        第 {index + 1} 组 · {set.weight} kg × {set.reps}
      </Text>)}
      <Pressable accessibilityRole="button" style={styles.delete} onPress={() => Alert.alert(
        t('确认删除训练记录？'), t('删除后这次训练将不再计入统计。'), [
          { text: t('取消'), style: 'cancel' },
          { text: t('确认删除'), style: 'destructive', onPress: () => void remove(session) },
        ],
      )}><Text style={styles.error}>{t('删除记录')}</Text></Pressable>
    </View> : records.length ? records.map(record => record.app !== 'cardio' && record.app !== 'strength' ? <View
      key={`${record.app}:${record.id}`} style={styles.card}>
      <Text style={styles.name}>{record.app.toUpperCase()}</Text>
      <Text style={styles.secondary}>{new Date(record.date).toLocaleString()} · {duration(record.durationSec)}</Text>
      {record.distanceM > 0 && <Text>{(record.distanceM / 1000).toFixed(2)} km</Text>}
    </View> : <Pressable accessibilityRole="button" key={`${record.app}:${record.id}`}
      style={styles.card} onPress={() => setSelected(`${record.app}:${record.id}`)}>
      <View style={styles.heading}>
        <Text style={[styles.name, styles.grow]}>{record.app === 'strength' ? record.exerciseName : t(MACHINE_MAP[record.machine]?.name ?? record.machine)}</Text>
        <Text style={styles.secondary}>›</Text>
      </View>
      <Text style={styles.secondary}>{new Date(record.date).toLocaleString()}</Text>
      <Text>{duration(record.durationSec)} · {record.app === 'strength' ? formatVolume(record.volumeKg) : `${(record.distanceM / 1000).toFixed(2)} km`}</Text>
    </Pressable>) : <View style={styles.card}><Text style={styles.secondary}>{t(refreshing || overview.loading ? '正在加载…' : '暂无记录')}</Text></View>}
  </ScrollView>
}

const styles = StyleSheet.create({
  page: { padding: 20, gap: 12, paddingBottom: 32 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { fontSize: 24, fontWeight: '700', color: '#0e0f11' },
  back: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: '#eef0f3' },
  backText: { color: '#6b7280', fontSize: 29 },
  card: { borderRadius: 12, backgroundColor: '#fff', borderWidth: 1, borderColor: '#e1e4e9', padding: 14, gap: 6 },
  grow: { flex: 1 },
  name: { fontSize: 16, fontWeight: '600', color: '#0e0f11' },
  secondary: { color: '#6b7280' },
  error: { color: '#b42318' },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 12, rowGap: 12 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  filter: { minHeight: 44, paddingHorizontal: 10, justifyContent: 'center', borderRadius: 8, backgroundColor: '#fff' },
  filterActive: { backgroundColor: '#0e0f11' },
  filterActiveText: { color: '#fff', fontWeight: '600' },
  metric: { width: '50%', gap: 4 },
  delete: { minHeight: 44, justifyContent: 'center', alignItems: 'center', marginTop: 14 },
})
