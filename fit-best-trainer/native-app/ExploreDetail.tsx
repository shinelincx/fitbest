import { themedStyles, usePalette } from './appTheme'
import { useState } from 'react'
import { Image, Pressable, ScrollView, StatusBar, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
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
import type { MachineType } from '../src/types'
import { formatDuration } from '../src/utils/stats'
import { catalogDuration, levels, targetMetrics, type ExploreVideo } from './exploreCatalog'
import { detailStyles as ui } from './DetailUI'

import { courseArt } from './courseArt'
import { readImperial } from './workoutPreferences'

const covers = { VOD: courseArt.program, SCENIC: courseArt.scenic }

function BannerCrop({ source, ratio, focus }: { source: number; ratio: number; focus: number }) {
  const styles = stylesFor(usePalette())
  const [frame, setFrame] = useState({ width: 0, height: 0 })
  const width = Math.max(frame.width, frame.height * ratio)
  const left = Math.max(frame.width - width, Math.min(0, frame.width / 2 - focus * width))
  return <View style={styles.background} onLayout={({ nativeEvent: { layout } }) => {
    setFrame({ width: layout.width, height: layout.height })
  }}>
    <Image source={source} resizeMode="cover" style={{ position: 'absolute', left, top: 0, width, height: frame.height }} />
  </View>
}

export function ExploreCover({ entry, expanded, art }: { entry: Pick<ExploreVideo, 'kind' | 'imageUrl'>; expanded?: boolean; art?: number }) {
  const styles = stylesFor(usePalette())
  const [failed, setFailed] = useState(false)
  const url = !failed && entry.imageUrl
  const fallback = art ?? covers[entry.kind]
  // The course artwork places the athlete at the right edge.
  if (expanded && !url && entry.kind !== 'SCENIC') {
    const asset = Image.resolveAssetSource(fallback)
    if (asset?.width && asset.height) return <BannerCrop source={fallback}
      ratio={asset.width / asset.height} focus={0.83} />
  }
  return <Image source={url ? { uri: url } : fallback} onError={() => setFailed(true)} resizeMode="cover" style={styles.cover}/>
}

type Props = {
  course?: { art: number; summary: string; overview: React.ReactNode; start: () => void }
  entry: ExploreVideo
  machine: MachineType
  onBack: () => void
  onWatch: () => void
  onPreview: (title: string) => void
  marked: boolean
  onMark: () => void
}

function Graphic({ entry, machine }: Pick<Props, 'entry' | 'machine'>) {
  const styles = stylesFor(usePalette())
  const { t } = useTranslation()
  const segments = entry.segments
  const imperial = readImperial()
  const metrics = segments.map(part => targetMetrics(machine, part, imperial))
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
        <Text numberOfLines={1} style={styles.legendText}>{t(label)}</Text></View>)}</View>
  </View>
}

export default function ExploreDetail({ entry, machine, onBack, onWatch, onPreview, marked, onMark, course }: Props) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  const { width, height } = useWindowDimensions()
  const { top, bottom } = useSafeAreaInsets()
  const { devices: { heartRate } } = useDevices()
  const scenic = entry.kind === 'SCENIC'
  const duration = catalogDuration(entry)
  const level = levels.find(label => entry.tags.includes(label))
  const free = ['spin', 'bike', 'upright'].includes(machine) ? '自由骑' : machine === 'treadmill' ? '自由跑' : '自由运动'
  const actions = <View style={[styles.actions, { top }]}>
    <Pressable accessibilityRole="button" accessibilityLabel={t('返回')} onPress={onBack} style={styles.icon}>
      <ArrowLeft size={26} color="white" strokeWidth={2.5}/>
    </Pressable>
    <View style={styles.grow}/>
    {!scenic && <Pressable accessibilityRole="button" accessibilityLabel={t('更多')} onPress={() => onPreview('课程详情')} style={styles.icon}>
      <Ellipsis color="white" size={26} strokeWidth={3}/>
    </Pressable>}
    <Pressable onPress={onMark} accessibilityRole="button" accessibilityState={{ selected: marked }} style={styles.icon} accessibilityLabel={t('收藏')}>
      <Heart color={marked ? '#fb2637' : 'white'} fill={marked ? '#fb2637' : 'none'} size={24} strokeWidth={2.3}/>
    </Pressable>
  </View>
  return <View style={styles.root}>
    <StatusBar barStyle="light-content"/>
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: scenic ? 0 : bottom + 26 }}>
      <View style={[styles.hero, { minHeight: scenic ? height : Math.max(420, Math.min(width * 1.21, 605)),
        paddingTop: top + 88, paddingBottom: scenic ? bottom + 29 : 0 }]}>
        <View style={styles.background} pointerEvents="none">
          <ExploreCover entry={entry} expanded art={course?.art} />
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
            {!!duration && <Text style={styles.meta}>{formatDuration(duration)}</Text>}
            <Text accessibilityRole="header" style={styles.sceneTitle}>{entry.title}</Text>
            {!!entry.description && <Text style={[styles.copy, { color: '#f2f2f2' }]}>{entry.description}</Text>}
          </View>
          <View style={ui.row}>
            <Pressable accessibilityRole="button" onPress={() => onPreview(free)} style={[styles.button, styles.free]}>
              <Text style={ui.primaryText}>{t(free)}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => onPreview('课程训练')} style={[styles.button, styles.play]}>
              <Text style={ui.primaryText}>{t('课程训练')}</Text>
            </Pressable>
          </View>
        </> : <>
          <Text accessibilityRole="header" style={styles.name}>{entry.title}</Text>
          <View style={styles.metadata}>
            {(course || !!duration) && <View style={styles.pair}><Timer size={15} color="white"/><Text style={styles.meta}>{course?.summary ?? formatDuration(duration)}</Text></View>}
            {!!level && <View style={styles.pair}><ChartNoAxesColumnIncreasing size={16} color="white"/>
              <Text style={styles.meta}>{t(level)}</Text>
            </View>}
          </View>
          <Pressable style={styles.button} accessibilityRole="button" accessibilityLabel={t(course ? '开始运动' : '下载')}
            disabled={!course} onPress={course?.start}>
            <Text style={ui.primaryText}>{t(course ? '开始运动' : '下载')}</Text>
          </Pressable>
        </>}
      </View>
      {!scenic && <View style={styles.sections}>
        {course?.overview ?? <Graphic entry={entry} machine={machine}/>}
        <Pressable accessibilityRole="button" onPress={onWatch} style={[styles.panel, ui.row]}>
          <Watch color={palette.muted} size={26} strokeWidth={1.3} />
          <Text style={styles.caption}>{t('心率设备')}</Text>
          <Text style={styles.gray}>{heartRate.connected ? (heartRate.metrics.heartRate ?? '—') + ' bpm' : t('未绑定')}</Text>
        </Pressable>
        {!!entry.description && <Text style={styles.copy}>{entry.description}</Text>}
      </View>}
    </ScrollView>
    {actions}
  </View>
}

const stylesFor = themedStyles(palette => StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.page },
  hero: { justifyContent: 'flex-end', paddingHorizontal: 15, backgroundColor: '#272839' },
  cover: { ...StyleSheet.absoluteFill, width: '100%', height: '100%' },
  background: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
  actions: { position: 'absolute', left: 13, right: 13, height: 56, flexDirection: 'row', alignItems: 'center', gap: 6 },
  icon: { backgroundColor: '#0005', borderRadius: 22, width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
  grow: { flex: 1 },
  name: { fontSize: 38, fontWeight: '900', color: 'white' },
  metadata: { flexDirection: 'row', alignItems: 'center', gap: 41, marginTop: 30, marginBottom: 48, flexWrap: 'wrap' },
  pair: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  meta: { color: 'white', fontSize: 15, fontWeight: '500', flexShrink: 1 },
  sceneInfo: { paddingHorizontal: 17, gap: 11, marginBottom: 47 },
  sceneTitle: { fontSize: 28, fontWeight: '900', color: '#fff' },
  copy: { color: palette.text, fontSize: 14, lineHeight: 21 },
  button: { ...ui.primary, minHeight: 60 },
  free: { flex: 1, backgroundColor: '#92a2ff' },
  play: { flex: 1, backgroundColor: '#c38bef' },
  sections: { gap: 12, paddingHorizontal: 20, paddingTop: 25 },
  panel: { borderRadius: 11, padding: 20, minHeight: 80, backgroundColor: palette.card },
  caption: { fontSize: 16, color: palette.text, flex: 1 },
  gray: { fontSize: 13, color: palette.muted },
  chart: { flexDirection: 'row', alignItems: 'flex-end', height: 80, marginTop: 10 },
  legend: { flexDirection: 'row', justifyContent: 'space-around', marginTop: 11, gap: 8 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1 },
  legendText: { color: palette.muted, fontSize: 12, flexShrink: 1 },
  dot: { width: 7, height: 7, borderRadius: 4 },
}))
