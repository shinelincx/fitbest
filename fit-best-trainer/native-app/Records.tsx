import { themedStyles, usePalette } from './appTheme'
import { readImperial } from './workoutPreferences'
import { kilometresPerMile, metresPerMile } from './measurement'
import { sportLabel } from './sportType'
import { useState, type ReactNode } from 'react'
import { Alert, FlatList, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import CirclePlus from 'lucide-react-native/icons/circle-plus'
import Medal from 'lucide-react-native/icons/medal'
import ClipboardList from 'lucide-react-native/icons/clipboard-list'
import { MachineIcon } from './SportIcons'
import { DetailHeader, detailStylesFor } from './DetailUI'
import RecordChart, { RecordSheet, RecordStamp, SheetOption } from './RecordChart'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import { MODE_LABELS } from '../src/mock/data'
import type { MachineSession, MachineType } from '../src/types'
import { loadJSON } from '../src/utils/storage'
import { WorkoutDetail, WorkoutSummary } from './WorkoutSummary'
import { activityValue } from './dailyGoalPreview'
import { useSportOverview } from './useSportOverview'
import { currentUserId, getSessionUser, isCloudAccount, isCloudAuthed } from '../src/utils/auth'
import { initialRecordKey, recordDateTime, recordDuration, recordKey, workoutTarget } from './recordDetails'
import { recordMachines, selectedSport, sportName } from './showMachines'
import { useSportMachines } from './useSportMachines'
import { SportPreview } from './SportPreview'

type Props = { onClose: () => void; initialId?: string }
type Overview = ReturnType<typeof useSportOverview>

function Entry({ record, machineName, onSelect }: { record: MachineSession; machineName: string; onSelect: () => void }) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  const imperial = readImperial()
  const calories = activityValue(record, 'calories')
  const metrics = [
    [Number.isFinite(record.distanceM) ? (record.distanceM / (imperial ? metresPerMile : 1000)).toFixed(2) : '—', t(imperial ? '英里' : '公里')],
    [recordDuration(record.durationSec), t('时间')],
    [calories === undefined ? '—' : String(Number(calories.toFixed(1))), t('热量')],
  ]
  return <Pressable accessibilityRole="button" style={styles.entry} onPress={onSelect}>
    <View style={styles.entryHead}>
      <View style={styles.glyph}><MachineIcon machine={record.machine} color="#fff" /></View>
      <View style={styles.grow}>
        <Text style={styles.entryName} numberOfLines={2}>
          {machineName} · {t(sportLabel(record) ?? (record.mode === 'free' ? '快速开始' : MODE_LABELS[record.mode]))}
        </Text>
        {!!record.bluetoothName && <Text numberOfLines={1} ellipsizeMode="middle" style={styles.device}>
          {t('蓝牙名称')}  {record.bluetoothName}
        </Text>}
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

export default function Records(props: Props) {
  const owner = currentUserId()
  return <RecordList key={owner ?? 'guest'} {...props} owner={owner} />
}

function RecordList({ onClose, initialId, owner }: Props & { owner: string | null }) {
  const palette = usePalette()
  const ui = detailStylesFor(palette)
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  const overview = useSportOverview(owner, isCloudAccount() && !isCloudAuthed())
  const [selected, setSelected] = useState(() => initialRecordKey(initialId))
  const [filterChoice, setFilter] = useState<MachineType>()
  const [sheet, setSheet] = useState(false)
  const [adding, setAdding] = useState(false)
  const [preferred] = useState(() => loadJSON<MachineType>('fitbest:sport-machine:' + owner, 'spin'))
  const initial = initialId ? overview.all.find(item => recordKey(item) === initialRecordKey(initialId)) : undefined
  const catalog = useSportMachines()
  const filters = recordMachines(catalog, overview.all)
  const homeType = selectedSport(catalog, preferred)?.type
  const chosen = selectedSport(filters, filterChoice ?? initial?.machine ?? homeType ?? preferred)
  const filter = chosen?.type
  const records = overview.all.filter(item => item.machine === filter)
  const notice = <>
    {(!overview.online || overview.failed) && <Text style={styles.secondary}>{t(!overview.online
      ? '当前离线，显示此设备可用的训练记录。' : '部分训练记录加载失败，已显示此设备可用的记录。')}</Text>}
    {overview.failed && <Pressable accessibilityRole="button"
      disabled={overview.refreshing} style={styles.button} onPress={overview.retry}>
      <Text style={ui.secondaryText}>{t(overview.refreshing ? '正在加载…' : '重试')}</Text>
    </Pressable>}
  </>

  return <View style={ui.screen}>
    <DetailHeader dark={palette.dark} surface="page" title={t(chosen?.name ?? '运动记录')}
      onTitle={filters.length ? () => setSheet(true) : undefined} onBack={onClose}
      right={<Pressable accessibilityRole="button" accessibilityLabel={t('添加运动')} style={styles.headerButton}
        onPress={() => setAdding(true)}><CirclePlus size={24} color={palette.text} strokeWidth={2.1} /></Pressable>} />
    {adding && <SportPreview title={t('添加运动')} onBack={() => setAdding(false)}>
      <ScrollView contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
        <View style={ui.card}>
          {chosen && <View style={ui.row}>
            <MachineIcon machine={chosen.type} color={palette.accent}/><Text style={ui.section}>{t(chosen.name)}</Text>
          </View>}
          <Text style={ui.muted}>{recordDateTime(overview.time.toISOString())}</Text>
        </View>
        <View style={ui.card}>
          {[['时间', '分钟'], ['距离', readImperial() ? '英里' : '公里'], ['热量', '千卡']].map(([field, unit]) =>
            <View style={ui.row} key={field}>
              <Text style={styles.entryName}>{t(field)}</Text>
              <TextInput keyboardType="decimal-pad" maxLength={8} placeholder="—" placeholderTextColor={palette.muted} accessibilityLabel={t(field)}
                style={[ui.input, styles.grow, { textAlign: 'right' }]}/>
              <Text style={ui.muted}>{t(unit)}</Text>
            </View>)}
        </View>
        <Pressable accessibilityRole="button" style={ui.primary} disabled>
          <Text style={ui.primaryText}>{t('保存')}</Text>
        </Pressable>
      </ScrollView>
    </SportPreview>}
    <FlatList contentContainerStyle={styles.page} refreshing={overview.refreshing} onRefresh={overview.retry}
      data={records} keyExtractor={recordKey} showsVerticalScrollIndicator={false}
      ListHeaderComponent={<View>
        {notice}
        <RecordChart key={filter} now={overview.time} records={records} loading={overview.loading} />
        <View style={styles.listHeading}>
          <Text accessibilityRole="header" style={styles.title}>{t('运动记录')}</Text>
        </View>
      </View>}
      renderItem={({ item }) => <Entry record={item} machineName={t(sportName(catalog, item.machine))}
        onSelect={() => setSelected(recordKey(item))} />}
      ListEmptyComponent={<View style={styles.empty}>
        <ClipboardList size={45} strokeWidth={1.5} color={palette.muted} />
        <Text style={ui.muted}>{t(overview.refreshing || overview.loading ? '正在加载…' : '还没有这类训练记录')}</Text>
      </View>} />
    {sheet && <RecordSheet title={t('设备类型')} onClose={() => setSheet(false)}>
      {close => filters.map(({ type, name }) => <SheetOption key={type} label={t(name)}
        checked={type === filter} icon={<MachineIcon machine={type} color={type === filter ? palette.accent : palette.muted} />}
        onPress={() => close(() => setFilter(type))} />)}
    </RecordSheet>}
    {selected && <RecordDetail key={selected} selected={selected} overview={overview}
      notice={notice} onClose={() => setSelected(undefined)} />}
  </View>
}

// FitBest 不提供同口径的勋章、单次峰值或逐秒速度曲线，保留布局，不用其他训练的均速代替。
function RecordStats({ session }: { session: MachineSession }) {
  const palette = usePalette()
  const ui = detailStylesFor(palette)
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  const imperial = readImperial()
  const average = Number.isFinite(session.avgSpeed) && session.avgSpeed > 0 ? Number((session.avgSpeed / (imperial ? kilometresPerMile : 1)).toFixed(2)) : '—'
  return <>
    <View style={ui.card}>
      <View style={ui.row}>
        <View style={[styles.glyph, styles.award]}><Medal size={19} color="#fff" /></View>
        <Text style={styles.entryName}>{t('成就')}</Text>
      </View>
      <View style={styles.badges}>
        <View style={styles.badge}>
          <View style={styles.medal}>
            <View style={styles.medalTrim} />
            <Text style={styles.stars}>★  ★  ★</Text>
            <Text style={styles.medalValue}>—</Text>
            <Text style={styles.medalUnit}>{imperial ? 'MI' : 'KM'}</Text>
          </View>
          <Text style={styles.badgeName}>— {t(imperial ? '英里' : '公里')}</Text>
        </View>
      </View>
    </View>
    <View style={ui.card}>
      <View style={ui.row}>
        <View style={[styles.glyph, styles.sport]}><MachineIcon machine={session.machine} color="#fff" /></View>
        <Text style={styles.entryName}>{t('速度')}</Text>
      </View>
      <View style={styles.comparison}>
        {([[t('平均'), average], [t('最大'), '—']] as const).map(([label, value]) => <View key={label} style={styles.stat}>
          <Text style={styles.speed}>{value}</Text>
          <Text style={styles.secondary}>{label}</Text>
        </View>)}
      </View>
      <Text style={styles.secondary}>{imperial ? 'mph' : t('公里/时')}</Text>
      <View style={styles.bars} />
    </View>
  </>
}

export function RecordDetail({ selected, overview, notice, onClose, inline }: {
  selected: string; overview: Overview; notice?: ReactNode; onClose: () => void; inline?: boolean
}) {
  const palette = usePalette()
  const ui = detailStylesFor(palette)
  const { t } = useTranslation()
  const [owner] = useState(currentUserId)
  const catalog = useSportMachines()
  const user = getSessionUser()
  const session = (user?.id ?? null) === owner ? overview.all.find(item => recordKey(item) === selected) : undefined

  function more() {
    if (!session || currentUserId() !== owner) return
    Alert.alert(t('训练数据'), [
      t(sportName(catalog, session.machine)) + ' · ' + t(sportLabel(session) ?? MODE_LABELS[session.mode]),
      session.bluetoothName && t('蓝牙名称') + ' · ' + session.bluetoothName,
      (session.mode !== 'free' || session.sportTypeCode === 2) && workoutTarget(session, t),
      recordDateTime(session.date),
      session.endedAt && Number.isFinite(Date.parse(session.endedAt)) && t('结束时间') + ' · ' + recordDateTime(session.endedAt),
      t('总用时') + ' · ' + recordDuration(session.durationSec),
    ].filter(Boolean).join('\n'))
  }

  const detail = <WorkoutDetail title={session && t(sportName(catalog, session.machine))} onBack={onClose} onMore={more}>
    {notice}
    {session ? <>
      <WorkoutSummary session={session} user={user} />
      <RecordStats session={session} />
    </> : <Text style={ui.muted}>{t(overview.loading ? '正在加载…' : '未找到这条训练记录')}</Text>}
  </WorkoutDetail>
  if (inline) return detail
  return <Modal animationType="slide" onRequestClose={onClose}>
    <SafeAreaView style={ui.screen}>{detail}</SafeAreaView>
  </Modal>
}

const stylesFor = themedStyles(palette => StyleSheet.create({
  comparison: { flexDirection: 'row', marginVertical: 24 },
  speed: { fontWeight: '800', color: palette.text, fontSize: 27, fontVariant: ['tabular-nums'] },
  bars: { height: 100, marginLeft: 18, borderLeftWidth: 1, borderBottomWidth: 1, borderColor: palette.line },
  page: { paddingHorizontal: 15, gap: 12, paddingBottom: 32 },
  listHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  headerButton: { width: 38, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, fontWeight: '700', color: palette.text },
  grow: { flex: 1, gap: 3 },
  secondary: { color: palette.muted, fontSize: 13 },
  button: { minHeight: 44, justifyContent: 'center', alignItems: 'center', backgroundColor: palette.card, borderRadius: 10 },
  empty: { alignItems: 'center', paddingTop: 21, gap: 18 },
  entry: { backgroundColor: palette.card, borderRadius: 11, paddingHorizontal: 15 },
  entryHead: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 63, paddingVertical: 13,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.line },
  entryName: { color: palette.text, fontWeight: '500', fontSize: 14 },
  device: { color: palette.muted, fontSize: 12 },
  glyph: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fb2637', borderRadius: 15 },
  date: { color: palette.muted, fontSize: 11 },
  entryStats: { flexDirection: 'row', paddingTop: 30, paddingBottom: 23, alignItems: 'center' },
  stat: { flex: 1, alignItems: 'center', gap: 10, paddingHorizontal: 4 },
  middle: { flex: 1.3, borderLeftWidth: StyleSheet.hairlineWidth, borderRightWidth: StyleSheet.hairlineWidth, borderColor: palette.line },
  statValue: { fontSize: 20, fontWeight: '800', color: palette.text, fontVariant: ['tabular-nums'] },
  award: { backgroundColor: '#46a6ff' },
  sport: { backgroundColor: '#00cdac' },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingVertical: 7 },
  badge: { alignItems: 'center', gap: 8, width: '28%' },
  badgeName: { color: palette.text, fontSize: 12, fontWeight: '600', textAlign: 'center' },
  medal: { width: 77, maxWidth: '100%', aspectRatio: 1, borderRadius: 40, alignItems: 'center', justifyContent: 'center',
    overflow: 'hidden', backgroundColor: '#343dd0', borderWidth: 1, borderColor: '#f1c55b' },
  medalTrim: { position: 'absolute', top: '71%', width: '150%', aspectRatio: 1, borderRadius: 100,
    borderWidth: 1, borderColor: '#ffdf95', backgroundColor: '#2936b7' },
  stars: { color: '#ffdf95', fontSize: 8, lineHeight: 10 },
  medalValue: { width: '88%', textAlign: 'center', color: '#ffe298', fontWeight: '900', fontSize: 24, lineHeight: 30 },
  medalUnit: { width: '70%', textAlign: 'center', color: '#fff2c6', fontWeight: '700', fontSize: 9, lineHeight: 12 },
}))
