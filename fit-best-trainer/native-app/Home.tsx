import { CoverPhoto } from './CoverPhoto'
import { usePalette } from './appTheme'
import { useState } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import Svg, { Circle, Path } from 'react-native-svg'
import { useDevices } from '../src/context/DeviceContext'
import type { MachineType } from '../src/types'
import { currentUserId } from '../src/utils/auth'
import { useSportMachines } from './useSportMachines'
import { loadJSON, saveJSON } from '../src/utils/storage'
import { isCyclingMachine } from './powerTarget'
import { selectedSport } from './showMachines'
import { useExploreCatalog, type CatalogKind } from './exploreCatalog'
import { ShowHeader } from './ShowHeader'
import { ModeIcon, type QuickMode } from './SportIcons'
import { SportDrawer } from './SportDrawer'

export type HomeAction = 'profile'
type Props = {
  activeMachine?: MachineType
  onMachine: (machine: MachineType) => void
  navigate: (action: HomeAction) => void
  onMode: (machine: MachineType, mode: QuickMode) => void
  onExplore: (machine: MachineType, kind: CatalogKind) => void
  onWatch: () => void
}

const modes = [['quick', '快速开始'], ['target', '设定目标'], ['custom', '自定义']] as const
const courseTiles = [
  { kind: 'program', title: '程式模式', art: require('./art/course.jpg') },
  { kind: 'interval', title: '间歇训练', art: require('./art/coach.jpg') },
] as const

export default function Home({ activeMachine, onMachine, navigate, onMode, onExplore, onWatch }: Props) {
  const { t } = useTranslation()
  const palette = usePalette()
  const { devices } = useDevices()
  const [key] = useState(() => 'fitbest:sport-machine:' + currentUserId())
  const [savedChoice] = useState(() => loadJSON<MachineType>(key, 'spin'))
  const [open, setOpen] = useState(false)
  const catalog = useSportMachines()
  const selected = selectedSport(catalog, activeMachine ?? savedChoice)
  const machine = selected?.type
  const catalogQuery = useExploreCatalog(machine)
  const scenicCount = catalogQuery.data?.filter(entry => entry.kind === 'SCENIC').length
  function countBadge(count: number | undefined, unit: '视频' | '课程') {
    if (catalogQuery.error) return t('重新加载')
    return (count ?? '—') + ' ' + t(unit, { count })
  }
  const scenicBadge = countBadge(scenicCount, '视频')
  function openCatalog(kind: CatalogKind) {
    if (!machine) return setOpen(true)
    if (catalogQuery.error) return catalogQuery.refresh()
    onExplore(machine, kind)
  }
  const watchColor = devices.heartRate.connected ? palette.accent : palette.muted

  return <>
    <ShowHeader title={t(selected?.name ?? '选择器械')} onTitle={() => setOpen(true)}
      onProfile={() => navigate('profile')}
      accessory={<Pressable accessibilityRole="button" accessibilityLabel={t('心率设备')} hitSlop={4} onPress={onWatch}
        style={[styles.watch, { backgroundColor: palette.subtle }]}>
        <Svg width={24} height={24} viewBox="0 0 24 24" stroke={watchColor} strokeWidth={1.25} fill="none">
          <Path d="M8 6V4Q8 2 10 2H14Q16 2 16 4V6M8 18V20Q8 22 10 22H14Q16 22 16 20V18M20 10V12"/>
          <Circle cx={12} cy={12} r={7.4}/><Circle cx={12} cy={12} r={4.6}/>
        </Svg>
      </Pressable>} />
    <ScrollView contentContainerStyle={styles.page} refreshControl={<RefreshControl tintColor={palette.muted} refreshing={catalogQuery.loading} onRefresh={catalogQuery.refresh} />}>
      <View style={styles.actions}>{modes.map(([mode, label]) =>
        <Pressable key={mode} accessibilityRole="button" style={styles.mode}
          onPress={() => machine ? onMode(machine, mode) : setOpen(true)}>
          <ModeIcon mode={mode}/><Text numberOfLines={2} adjustsFontSizeToFit style={[styles.actionLabel, { color: palette.text }]}>{t(label)}</Text>
        </Pressable>)}</View>
      <Text accessibilityRole="header" style={[styles.heading, { color: palette.text }]}>{t('运动探索')}</Text>
      <View style={styles.cards}>
        {isCyclingMachine(machine) && <Pressable accessibilityRole="button" accessibilityLabel={t('功率训练')}
          onPress={() => onMode(machine, 'power')} style={({ pressed }) => [styles.cover, pressed && styles.pressed]}>
          <CoverPhoto style={styles.photo} source={require('./art/plan.jpg')}>
            <View style={styles.shade}>
              <Text numberOfLines={1} adjustsFontSizeToFit style={styles.cardTitle}>{t('功率训练')}</Text>
              <View style={styles.chip}><Text style={styles.chipText}>{t('目标功率')} · W</Text></View>
            </View>
          </CoverPhoto>
        </Pressable>}
        <Pressable accessibilityRole="button" accessibilityLabel={t('风景视频') + ' ' + scenicBadge}
          onPress={() => openCatalog('SCENIC')} style={({ pressed }) => [styles.cover, pressed && styles.pressed]}>
          <CoverPhoto style={styles.photo} source={require('./art/scenic.jpg')}>
            <View style={[styles.shade, styles.scenicShade]}>
              <Text numberOfLines={1} adjustsFontSizeToFit style={styles.cardTitle}>{t('风景视频')}</Text>
              <View style={styles.chip}><Text style={styles.chipText}>{scenicBadge}</Text></View>
            </View>
          </CoverPhoto>
        </Pressable>
        {courseTiles.map(({ kind, title, art }) => <Pressable key={kind} accessibilityRole="button"
          onPress={() => openCatalog(kind)} style={({ pressed }) => [styles.cover, pressed && styles.pressed]}>
          <CoverPhoto style={styles.photo} source={art}>
            <View style={styles.shade}>
              <Text numberOfLines={1} adjustsFontSizeToFit style={styles.cardTitle}>{t(title)}</Text>
              <View style={styles.chip}><Text style={styles.chipText}>{countBadge(catalogQuery.courses?.filter(c => c.kind === kind).length, '课程')}</Text></View>
            </View>
          </CoverPhoto>
        </Pressable>)}
      </View>
    </ScrollView>
    {open && <SportDrawer catalog={catalog} selected={machine} onClose={() => setOpen(false)}
      choose={machine => { saveJSON(key, machine); onMachine(machine); setOpen(false) }}/>}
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
  photo: { flex: 1 },
  pressed: { opacity: .82 },
  // Padding belongs to the caption. Percentage-sized images use the parent's inner area.
  shade: { flex: 1, alignItems: 'flex-start', justifyContent: 'flex-end', paddingHorizontal: 20, paddingBottom: 15, gap: 10, backgroundColor: 'rgba(0,0,0,.26)' },
  scenicShade: { backgroundColor: 'rgba(0,0,0,.12)' },
  cardTitle: { color: 'white', fontSize: 21, fontWeight: '700', letterSpacing: 1, lineHeight: 28 },
  chip: { paddingHorizontal: 12, minHeight: 31, borderRadius: 5, backgroundColor: 'rgba(255,255,255,.26)', justifyContent: 'center' },
  chipText: { color: 'white', fontSize: 12, fontWeight: '500' },
})
