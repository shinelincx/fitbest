import { useState } from 'react'
import { Image, Modal, Pressable, ScrollView, StatusBar, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'
import { useTranslation } from 'react-i18next'
import ArrowLeft from 'lucide-react-native/icons/arrow-left'
import Ellipsis from 'lucide-react-native/icons/ellipsis'
import Heart from 'lucide-react-native/icons/heart'
import Timer from 'lucide-react-native/icons/timer'
import Watch from 'lucide-react-native/icons/watch'
import ChartNoAxesColumnIncreasing from 'lucide-react-native/icons/chart-no-axes-column-increasing'
import { useDevices } from '../src/context/DeviceContext'
import { MACHINE_MAP } from '../src/mock/data'
import type { MachineType } from '../src/types'
import { formatDuration } from '../src/utils/stats'
import { catalogDuration, targetMetrics, type CatalogEntry } from './exploreCatalog'
import { detailStyles as ui } from './DetailUI'

const covers = { VOD: require('./art/course.jpg'), SCENIC: require('./art/scenic.jpg'), PROGRAM: require('./art/coach.jpg') }

function BannerCrop({ source, ratio, focus }: { source: number; ratio: number; focus: number }) {
  const [frame, setFrame] = useState({ width: 0, height: 0 })
  const width = Math.max(frame.width, frame.height * ratio)
  const left = Math.max(frame.width - width, Math.min(0, frame.width / 2 - focus * width))
  return <View style={styles.background} onLayout={({ nativeEvent: { layout } }) => {
    setFrame({ width: layout.width, height: layout.height })
  }}>
    <Image source={source} resizeMode="cover" style={{ position: 'absolute', left, top: 0, width, height: frame.height }} />
  </View>
}

export function ExploreCover({ entry, expanded }: { entry: CatalogEntry; expanded?: boolean }) {
  const [failed, setFailed] = useState(false)
  const url = !failed && entry.imageUrl
  const fallback = covers[entry.kind]
  // The two landscape banners place the athlete at the right edge.
  if (expanded && !url && entry.kind !== 'SCENIC') {
    const asset = Image.resolveAssetSource(fallback)
    if (asset?.width && asset.height) return <BannerCrop source={fallback}
      ratio={asset.width / asset.height} focus={entry.kind === 'PROGRAM' ? 0.74 : 0.83} />
  }
  return <Image source={url ? { uri: url } : fallback} onError={() => setFailed(true)} resizeMode="cover" style={styles.cover}/>
}

type Props = {
  entry: CatalogEntry
  machine: MachineType
  saved: boolean
  favorite: () => void
  onBack: () => void
  onWatch: () => void
  onStart: () => void
  onEquipment: () => void
}

function Graphic({ entry, machine }: Pick<Props, 'entry' | 'machine'>) {
  const { t } = useTranslation()
  const segments = entry.segments
  const metrics = segments.map(part => targetMetrics(machine, part))
  // Prefer one common measurement across every segment. Durations are the fallback.
  const common = metrics[0]?.find(field => metrics.every(row => row.some(item => item.label === field.label)))
  const values = segments.map((part, index) => common
    ? metrics[index].find(item => item.label === common.label)!.value : part.seconds)
  const max = Math.max(1, ...values)
  const bars = values.map((value, index) => ({
    label: segments[index].title, height: Math.max(6, 66 * value / max),
    color: ['#27c9fc', '#48daa8', '#ff9e24'][index % 3],
  }))
  if (!bars.length) return null
  return <View style={styles.panel}>
    <View style={ui.row}><Text style={styles.caption}>{t('概览')}</Text>
      <Text style={styles.gray}>{t(common?.label ?? '时长')}</Text></View>
    <View style={[styles.chart, { gap: Math.min(10, 70 / bars.length) }]}>
      {bars.map(({ height, color }, i) =>
        <Svg key={i} height={height} style={{ flex: 1 }}>
          <Defs><LinearGradient id="bar" x1="0%" y1="0%" x2="0%" y2="100%">
            <Stop offset="0%" stopColor={color} stopOpacity=".4"/><Stop offset="100%" stopColor={color} stopOpacity="0"/>
          </LinearGradient></Defs>
          <Rect width="100%" height="100%" fill="url(#bar)"/><Rect width="100%" height={3} fill={color}/>
        </Svg>)}
    </View>
    <View style={styles.legend}>{bars.slice(0, 3).map(({ label, color }, i) =>
      <View key={i} style={styles.legendItem}><View style={[styles.dot, { backgroundColor: color }]}/>
        <Text numberOfLines={1} style={styles.legendText}>{label}</Text></View>)}</View>
  </View>
}

export default function ExploreDetail({ entry, machine, saved, favorite, onBack, onWatch, onStart, onEquipment }: Props) {
  const { t } = useTranslation()
  const { width, height } = useWindowDimensions()
  const { top, bottom } = useSafeAreaInsets()
  const { devices: { heartRate } } = useDevices()
  const [more, setMore] = useState(false)
  const scenic = entry.kind === 'SCENIC'
  const duration = catalogDuration(entry)
  const info = [t(MACHINE_MAP[machine].name), duration && formatDuration(duration), entry.coach].filter(Boolean).join(' · ')
  const actions = <View style={[styles.actions, { top }]}>
    <Pressable accessibilityRole="button" accessibilityLabel={t('返回')} onPress={onBack} style={styles.icon}>
      <ArrowLeft size={26} color="white" strokeWidth={2.5}/>
    </Pressable>
    <View style={styles.grow}/>
    {!scenic && <Pressable accessibilityRole="button" accessibilityLabel={t('更多')} onPress={() => setMore(true)} style={styles.icon}>
      <Ellipsis color="white" size={26} strokeWidth={3}/>
    </Pressable>}
    <Pressable accessibilityRole="button" style={styles.icon} onPress={favorite} accessibilityState={{ selected: saved }}
      accessibilityLabel={t(saved ? '取消收藏' : '收藏')}>
      <Heart color={saved ? '#ff3547' : 'white'} fill={saved ? '#ff3547' : 'none'} size={24} strokeWidth={2.3}/>
    </Pressable>
  </View>
  return <View style={styles.root}>
    <StatusBar barStyle="light-content"/>
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: scenic ? 0 : bottom + 26 }}>
      <View style={[styles.hero, { minHeight: scenic ? height : Math.max(420, Math.min(width * 1.21, 605)),
        paddingTop: top + 88, paddingBottom: scenic ? bottom + 29 : 0 }]}>
        <View style={styles.background} pointerEvents="none">
          <ExploreCover entry={entry} expanded />
          <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
            <Defs><LinearGradient id="scrim" x1="0%" y1="0%" x2="0%" y2="100%">
              <Stop offset="0%" stopColor="#090b22" stopOpacity=".42"/>
              <Stop offset="38%" stopColor="#0b1534" stopOpacity={scenic ? .1 : .34}/>
              <Stop offset="100%" stopColor="#151519" stopOpacity={scenic ? .64 : .93}/>
            </LinearGradient></Defs><Rect width="100%" height="100%" fill="url(#scrim)"/>
          </Svg>
        </View>
        {scenic ? <>
          <View style={styles.sceneInfo}>
            <Text style={styles.meta}>{info}</Text>
            <Text accessibilityRole="header" style={styles.sceneTitle}>{entry.title}</Text>
            {!!entry.description && <Text style={styles.copy}>{entry.description}</Text>}
          </View>
          <View style={ui.row}>
            <Pressable accessibilityRole="button" onPress={onEquipment} style={[styles.button, styles.free]}>
              <Text style={ui.primaryText}>{t('自由运动')}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={onStart} style={[styles.button, styles.play]}>
              <Text style={ui.primaryText}>{t('播放视频')}</Text>
            </Pressable>
          </View>
        </> : <>
          <Text accessibilityRole="header" style={styles.name}>{entry.title}</Text>
          <View style={styles.metadata}>
            {!!duration && <View style={styles.pair}><Timer size={15} color="white"/><Text style={styles.meta}>{formatDuration(duration)}</Text></View>}
            <View style={styles.pair}><ChartNoAxesColumnIncreasing size={16} color="white"/>
              <Text style={styles.meta}>{entry.tags[0] || t(MACHINE_MAP[machine].name)}</Text>
            </View>
          </View>
          <Pressable style={styles.button} accessibilityRole="button" onPress={onStart}>
            <Text style={ui.primaryText}>{t(entry.kind === 'PROGRAM' ? '训练分段' : '播放视频')}</Text>
          </Pressable>
        </>}
      </View>
      {!scenic && <View style={styles.sections}>
        <Graphic entry={entry} machine={machine}/>
        <Pressable accessibilityRole="button" onPress={onWatch} style={[styles.panel, ui.row]}>
          <Watch color="#929296" size={26} strokeWidth={1.3} />
          <Text style={styles.caption}>{t('心率设备')}</Text>
          <Text style={styles.gray}>{heartRate.connected ? (heartRate.metrics.heartRate ?? '—') + ' bpm' : t('未绑定')}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={onEquipment} style={[styles.panel, ui.row]}>
          <Text style={styles.caption}>{t('连接器械')}</Text><Text style={styles.gray}>{t(MACHINE_MAP[machine].name)}</Text>
        </Pressable>
        {!!entry.description && <Text style={styles.copy}>{entry.description}</Text>}
      </View>}
    </ScrollView>
    {actions}
    <Modal visible={more} transparent onRequestClose={() => setMore(false)} animationType="fade" statusBarTranslucent>
      <View style={styles.modal}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('关闭')} style={styles.grow} onPress={() => setMore(false)}/>
        <View style={[ui.card, { paddingBottom: bottom + 22 }]}>
          <Text style={ui.section}>{entry.title}</Text><Text style={ui.muted}>{[info,...entry.tags].join(' · ')}</Text>
          <Pressable accessibilityRole="button" style={ui.primary} onPress={() => { setMore(false); onEquipment() }}>
            <Text style={ui.primaryText}>{t('连接器械')}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" style={ui.secondary} onPress={() => setMore(false)}><Text style={ui.secondaryText}>{t('关闭')}</Text></Pressable>
        </View>
      </View>
    </Modal>
  </View>
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#16161a' },
  hero: { justifyContent: 'flex-end', paddingHorizontal: 15, backgroundColor: '#272839' },
  cover: { ...StyleSheet.absoluteFill, width: '100%', height: '100%' },
  background: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
  actions: { position: 'absolute', left: 13, right: 13, height: 56, flexDirection: 'row', alignItems: 'center', gap: 6 },
  icon: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
  grow: { flex: 1 },
  name: { fontSize: 38, fontWeight: '900', color: 'white' },
  metadata: { flexDirection: 'row', alignItems: 'center', gap: 41, marginTop: 30, marginBottom: 48, flexWrap: 'wrap' },
  pair: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  meta: { color: 'white', fontSize: 15, fontWeight: '500', flexShrink: 1 },
  sceneInfo: { paddingHorizontal: 17, gap: 11, marginBottom: 47 },
  sceneTitle: { fontSize: 28, fontWeight: '900', color: '#fff' },
  copy: { color: '#f2f2f2', fontSize: 14, lineHeight: 21 },
  button: { ...ui.primary, minHeight: 60 },
  free: { flex: 1, backgroundColor: '#92a2ff' },
  play: { flex: 1, backgroundColor: '#c38bef' },
  sections: { gap: 12, paddingHorizontal: 20, paddingTop: 25 },
  panel: { borderRadius: 11, padding: 20, minHeight: 80, backgroundColor: '#26262b' },
  caption: { fontSize: 16, color: 'white', flex: 1 },
  gray: { fontSize: 13, color: '#bcbcc0' },
  chart: { flexDirection: 'row', alignItems: 'flex-end', height: 80, marginTop: 10 },
  legend: { flexDirection: 'row', justifyContent: 'space-around', marginTop: 11, gap: 8 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1 },
  legendText: { color: '#bcbcc0', fontSize: 12, flexShrink: 1 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  modal: { flex: 1, backgroundColor: '#0008' },
})
