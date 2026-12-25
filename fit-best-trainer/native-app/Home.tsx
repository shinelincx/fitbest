import { useState } from 'react'
import { ImageBackground, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import GraduationCap from 'lucide-react-native/icons/graduation-cap'
import Svg, { Circle, Path } from 'react-native-svg'
import { useDevices } from '../src/context/DeviceContext'
import type { MachineType } from '../src/types'
import { currentUserId } from '../src/utils/auth'
import { useSportMachines } from './useSportMachines'
import { loadJSON, saveJSON } from '../src/utils/storage'
import { selectedSport } from './showMachines'
import { useExploreCatalog, type ExploreKind } from './exploreCatalog'
import { ShowHeader } from './ShowHeader'
import { ModeIcon, type QuickMode } from './SportIcons'
import { SportDrawer } from './SportDrawer'
import { SportPreview } from './SportPreview'

export type HomeAction = 'profile'
type Props = {
  activeMachine?: MachineType
  onMachine: (machine: MachineType) => void
  navigate: (action: HomeAction) => void
  onMode: (machine: MachineType, mode: QuickMode) => void
  onExplore: (machine: MachineType, kind: ExploreKind) => void
  onWatch: () => void
}

const modes = [['quick', '快速开始'], ['target', '设定目标'], ['custom', '自定义']] as const
const tiles = [
  { kind: 'VOD', title: '课程训练', unit: '课程', art: require('./art/course.jpg') },
  { kind: 'SCENIC', title: '风景视频', unit: '视频', art: require('./art/scenic.jpg') },
  { kind: null, title: '教练指导', unit: '课程', art: require('./art/coach.jpg') },
] as const

export default function Home({ activeMachine, onMachine, navigate, onMode, onExplore, onWatch }: Props) {
  const { t } = useTranslation()
  const { devices } = useDevices()
  const [key] = useState(() => 'fitbest:sport-machine:' + currentUserId())
  const [savedChoice] = useState(() => loadJSON<MachineType>(key, 'spin'))
  const [open, setOpen] = useState(false)
  const [coaching, setCoaching] = useState(false)
  const catalog = useSportMachines()
  const selected = selectedSport(catalog, activeMachine ?? savedChoice)
  const machine = selected?.type
  const catalogQuery = useExploreCatalog(machine)
  const watchColor = devices.heartRate.connected ? '#ff2436' : '#a2a2a2'

  return <>
    <ShowHeader title={t(selected?.name ?? '选择器械')} onTitle={() => setOpen(true)}
      onProfile={() => navigate('profile')}
      accessory={<Pressable accessibilityRole="button" accessibilityLabel={t('心率设备')} hitSlop={4} onPress={onWatch}
        style={styles.watch}>
        <Svg width={24} height={24} viewBox="0 0 24 24" stroke={watchColor} strokeWidth={1.25} fill="none">
          <Path d="M8 6V4Q8 2 10 2H14Q16 2 16 4V6M8 18V20Q8 22 10 22H14Q16 22 16 20V18M20 10V12"/>
          <Circle cx={12} cy={12} r={7.4}/><Circle cx={12} cy={12} r={4.6}/>
        </Svg>
      </Pressable>} />
    <ScrollView contentContainerStyle={styles.page} refreshControl={<RefreshControl refreshing={catalogQuery.loading} onRefresh={catalogQuery.refresh} />}>
      <View style={styles.actions}>{modes.map(([mode, label]) =>
        <Pressable key={mode} accessibilityRole="button" style={styles.mode}
          onPress={() => machine ? onMode(machine, mode) : setOpen(true)}>
          <ModeIcon mode={mode}/><Text style={styles.actionLabel}>{t(label)}</Text>
        </Pressable>)}</View>
      <Text accessibilityRole="header" style={styles.heading}>{t('运动探索')}</Text>
      <View style={styles.cards}>
        {tiles.map(({ kind, title, unit, art }) => {
          const count = kind ? catalogQuery.data?.filter(entry => entry.kind === kind).length : undefined
          const badge = kind && catalogQuery.error ? t('重新加载') : (count ?? '—') + ' ' + t(unit)
          const openTile = !kind ? () => setCoaching(true) : !machine ? () => setOpen(true)
            : catalogQuery.error ? catalogQuery.refresh : () => onExplore(machine, kind)
          return <Pressable key={title} accessibilityRole="button" accessibilityLabel={t(title) + ' ' + badge}
            onPress={openTile} style={({ pressed }) => [styles.cover, pressed && styles.pressed]}>
            <ImageBackground style={styles.photo} source={art} resizeMode="cover">
              <View style={[styles.shade, kind === 'SCENIC' && styles.scenicShade]}/>
              <Text style={styles.cardTitle}>{t(title)}</Text>
              <View style={styles.chip}><Text style={styles.chipText}>{badge}</Text></View>
            </ImageBackground>
          </Pressable>
        })}
      </View>
    </ScrollView>
    {open && <SportDrawer catalog={catalog} selected={machine} onClose={() => setOpen(false)}
      choose={machine => { saveJSON(key, machine); onMachine(machine); setOpen(false) }}/>}
    {coaching && <SportPreview title={t('教练指导')} onBack={() => setCoaching(false)}>
      <ScrollView contentContainerStyle={styles.coaching}>
        <View style={styles.cover}>
          <ImageBackground style={styles.photo} source={require('./art/coach.jpg')} resizeMode="cover">
            <View style={styles.shade}/>
            <Text style={styles.cardTitle}>{t('教练指导')}</Text>
            {selected && <View style={styles.chip}><Text style={styles.chipText}>{t(selected.name)}</Text></View>}
          </ImageBackground>
        </View>
        <View style={styles.emptyCoach}><GraduationCap size={48} strokeWidth={1.6} color="#cbcbce"/></View>
      </ScrollView>
    </SportPreview>}
  </>
}

const styles = StyleSheet.create({
  watch: { width: 39, height: 39, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: '#f1f1f1' },
  page: { paddingBottom: 28 },
  coaching: { padding: 15 },
  emptyCoach: { minHeight: 250, alignItems: 'center', justifyContent: 'center' },
  actions: { marginTop: 69.5, marginBottom: 50, flexDirection: 'row' },
  mode: { flex: 1, alignItems: 'center', gap: 11 },
  actionLabel: { fontSize: 13, lineHeight: 19, textAlign: 'center', color: '#16191b', fontWeight: '500' },
  heading: { marginHorizontal: 15, fontSize: 16, color: '#121416', fontWeight: '500', lineHeight: 24, marginBottom: 14 },
  cards: { paddingHorizontal: 15, gap: 15 },
  cover: { borderRadius: 10, overflow: 'hidden', backgroundColor: '#131519', width: '100%', aspectRatio: 2.153, minHeight: 135, maxHeight: 330 },
  photo: { flex: 1, alignItems: 'flex-start', justifyContent: 'flex-end', paddingHorizontal: 20, paddingBottom: 15, gap: 10 },
  pressed: { opacity: .82 },
  shade: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,.26)' },
  scenicShade: { backgroundColor: 'rgba(0,0,0,.12)' },
  cardTitle: { color: 'white', fontSize: 21, fontWeight: '700', letterSpacing: 1, lineHeight: 28 },
  chip: { paddingHorizontal: 12, minHeight: 31, borderRadius: 5, backgroundColor: 'rgba(255,255,255,.26)', justifyContent: 'center' },
  chipText: { color: 'white', fontSize: 12, fontWeight: '500' },
})
