import { useEffect, useState } from 'react'
import { ActivityIndicator, BackHandler, FlatList, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import Svg, { G, Defs, LinearGradient, Rect, Stop } from 'react-native-svg'
import ArrowLeft from 'lucide-react-native/icons/arrow-left'
import Heart from 'lucide-react-native/icons/heart'
import ListFilter from 'lucide-react-native/icons/list-filter'
import type { MachineType } from '../src/types'
import { currentUserId } from '../src/utils/auth'
import { loadJSON, saveJSON } from '../src/utils/storage'
import { BottomSheet } from './BottomSheet'
import { ExploreFilter } from './Explore'
import { exploreStyles as s } from './exploreStyles'
import ExploreDetail from './ExploreDetail'
import { courseTotals, phases, stageLabel, type Course, type CourseKind } from './course'
import { durationGroup, useExploreCatalog } from './exploreCatalog'

import { courseArt as covers } from './courseArt'

const colors: Record<string, string> = { warmup: '#45cfff', work: '#56dfbc', recovery: '#88a7ff', cooldown: '#ffa656' }

function summary(course: Course, t: (key: string) => string) {
  const { seconds, meters } = courseTotals(course)
  return [
    seconds >= 60 && Math.floor(seconds / 60) + ' ' + t('分钟').trim(),
    seconds % 60 && seconds % 60 + ' s',
    meters && meters / 1000 + ' km',
    course.repeats > 1 && '× ' + course.repeats,
  ].filter(Boolean).join(' · ')
}

function Profile({ course, small = false }: { course: Course; small?: boolean }) {
  const { stages, repeats } = course
  const metric = stages[0].intensity?.metric
  const uniform = metric && stages.every(stage => stage.intensity?.metric === metric && Number.isFinite(stage.intensity?.max))
  const values = stages.map(stage => uniform ? stage.intensity!.max : stage.phase === 'work' ? 1 : .48)
  const max = Math.max(1, ...values)
  // Long intervals show one cycle, with the repeat count in the summary.
  const count = stages.length * repeats <= 48 ? stages.length * repeats : stages.length
  const width = 300 / count
  return <Svg height={small ? 22 : 77} width="100%" viewBox="0 0 300 70" preserveAspectRatio="none">
    <Defs>{Object.entries(colors).map(([phase, color]) => <LinearGradient key={phase} id={phase} x1="0%" y1="0%" x2="0%" y2="100%">
      <Stop offset="0%" stopColor={color} stopOpacity=".35"/><Stop offset="100%" stopColor={color} stopOpacity="0"/>
    </LinearGradient>)}</Defs>
    {Array.from({ length: count }, (_, i) => {
      const index = i % stages.length
      const phase = stages[index].phase
      const height = Math.max(9, values[index] / max * 63)
      const pos = { x: i * width, y: 70 - height, width: width - Math.min(3, width * .12) }
      return <G key={i}>
        <Rect {...pos} height={height} fill={'url(#' + phase + ')'}/>
        <Rect {...pos} height={small ? 7 : 3} fill={colors[phase]}/>
      </G>
    })}
  </Svg>
}

export default function CourseList({ machine, kind, onStart, onClose, onWatch }: {
  machine: MachineType; kind: CourseKind; onStart: (course: Course) => void; onClose: () => void; onWatch: () => void
}) {
  const { t } = useTranslation()
  const { courses, loading, error, refresh } = useExploreCatalog(machine)
  const key = ['fitbest:course-favorites', currentUserId(), machine, kind].join(':')
  const [marks, setMarks] = useState(() => loadJSON<string[]>(key, []))
  const [favorites, setFavorites] = useState(false)
  const [filter, setFilter] = useState(false)
  const [details, setDetails] = useState(false)
  const [duration, setDuration] = useState(0)
  const [by, setBy] = useState('')
  const [auto, setAuto] = useState(false)
  const [selected, select] = useState<Course>()
  const items = courses?.filter(c => c.kind === kind && (!favorites || marks.includes(c.id))) ?? []
  const visible = items.filter(c => (!by || c.stages.some(stage => stage.by === by)) &&
    (!duration || durationGroup(courseTotals(c).seconds) === duration))
  function back() {
    if (selected) select(undefined)
    else if (favorites) setFavorites(false)
    else onClose()
  }
  useEffect(() => {
    if (!selected && !favorites) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (selected) select(undefined)
      else setFavorites(false)
      return true
    })
    return () => sub.remove()
  }, [selected, favorites])
  if (selected) {
    const eligible = machine !== 'treadmill' && selected.stages.some(stage => stage.intensity?.metric === 'level')
    const marked = marks.includes(selected.id)
    const overview = <View style={styles.panel}>
      <Text style={styles.caption}>{t('概览')}</Text>
      <Profile course={selected}/>
      {eligible && <Pressable accessibilityRole="switch" accessibilityState={{ checked: auto }}
        style={styles.auto} onPress={() => setAuto(!auto)}>
        <Text style={styles.autoLabel}>{t('按分段档位自动调阻')}</Text>
        <View style={[styles.track, auto && styles.enabled]}><View style={styles.thumb}/></View>
      </Pressable>}
      <View style={styles.legend}>{Array.from(new Set(selected.stages.map(stage => stage.phase))).map(phase =>
        <Text key={phase} style={styles.legendText}><Text style={{ color: colors[phase] }}>● </Text>{t(phases[phase])}</Text>)}</View>
    </View>
    return <>
      <ExploreDetail machine={machine} entry={{ id: selected.id, kind: 'VOD', title: selected.title, tags: [], segments: [] }}
        course={{ art: covers[kind], summary: summary(selected, t), overview, start: () => onStart(eligible && auto ? { ...selected, autoResistance: true } : selected) }}
        onBack={back} onWatch={onWatch} onPreview={() => setDetails(true)} marked={marked} onMark={() => {
          const next = marked ? marks.filter(id => id !== selected.id) : [...marks, selected.id]
          setMarks(next)
          saveJSON(key, next)
        }}/>
      {details && <BottomSheet style={s.sheet} onClose={() => setDetails(false)}>{close => <>
        <View style={s.sheetTitle}><Text style={s.title}>{t('课程详情')}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={t('关闭')} style={s.close} onPress={() => close()}><Text>×</Text></Pressable></View>
        <ScrollView contentContainerStyle={styles.stages}>
          <Text style={s.actionText}>{summary(selected, t)}</Text>
          <Text style={styles.note}>{t(eligible && auto ? '按分段档位自动调阻' : '分段目标需手动调节。')}</Text>
          {selected.stages.map((stage, i) => <Text key={i} style={s.actionText}>{i + 1}.  {stageLabel(stage, t)}</Text>)}
        </ScrollView>
      </>}</BottomSheet>}
    </>
  }
  const active = !!duration
  return <SafeAreaView style={s.safe}>
    <View style={s.header}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('返回')} style={s.icon} onPress={back}><ArrowLeft size={26} color="#141719"/></Pressable>
      <Text style={s.title} accessibilityRole="header">{t(favorites ? '我的收藏' : kind === 'program' ? '程式模式' : '间歇训练')}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={t('我的收藏')} accessibilityState={{ selected: favorites }}
        style={s.icon} onPress={() => setFavorites(!favorites)}>
        <ListFilter size={23} color="#15172a"/><Heart style={s.heart} color={favorites ? '#fb2637' : '#15172a'} fill={favorites ? '#fb2637' : '#15172a'} size={13}/>
      </Pressable>
    </View>
    <View style={s.page}>
      <View><ScrollView horizontal contentContainerStyle={s.chipList} showsHorizontalScrollIndicator={false}>
        {[['', '全部'], ['time', '时长'], ['distance', '距离']].map(([value, label]) =>
          <Pressable key={label} accessibilityRole="button" accessibilityState={{ selected: value === by }}
            style={[s.chip, by === value && s.highlight]} onPress={() => setBy(value)}>
            <Text style={[s.actionText, by === value && s.white]}>{t(label)}</Text>
          </Pressable>)}
      </ScrollView></View>
      <FlatList data={visible} keyExtractor={c => c.id} contentContainerStyle={s.list} refreshing={loading} onRefresh={refresh}
        ListEmptyComponent={loading ? <ActivityIndicator color="#fb2637"/> :
          <View style={styles.empty}><Text style={styles.note}>{t(error || '暂无数据')}</Text>
            {!!error && <Pressable style={s.icon} accessibilityRole="button" onPress={refresh}><Text style={s.red}>{t('重新加载')}</Text></Pressable>}</View>}
        renderItem={({ item }) => <Pressable accessibilityRole="button" accessibilityLabel={item.title + ' · ' + summary(item, t)}
          style={s.card} onPress={() => { setAuto(false); select(item) }}>
          <Image source={covers[kind]} style={styles.photo}/>
          <View style={s.shade}/>
          <View style={s.caption}><Text style={s.cardTitle} numberOfLines={2}>{item.title}</Text>
            <Text style={s.meta}>{summary(item, t)}</Text></View>
          <View style={s.chart}><Profile course={item} small/></View>
        </Pressable>}/>
      {(active || items.some(c => courseTotals(c).seconds > 0)) && <Pressable accessibilityRole="button" style={s.filter} onPress={() => setFilter(true)}>
        <ListFilter size={18} color={active ? '#fb2637' : '#151719'}/><Text style={[s.actionText, active && s.red]}>{t('筛选')}</Text>
      </Pressable>}
      {filter && <ExploreFilter scenic initial={{ duration, tag: '' }} onClose={() => setFilter(false)} onApply={v => setDuration(v.duration)}/>}
    </View>
  </SafeAreaView>
}

const styles = StyleSheet.create({
  photo: { ...StyleSheet.absoluteFill, height: '100%', width: '100%' },
  panel: { backgroundColor: '#26262b', padding: 20, borderRadius: 11, gap: 13 },
  caption: { color: 'white', fontSize: 16 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 15, justifyContent: 'center' },
  auto: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48 },
  autoLabel: { flex: 1, color: '#fff', fontSize: 15, fontWeight: '600' },
  track: { width: 44, borderRadius: 14, padding: 3, backgroundColor: '#62646c' },
  enabled: { backgroundColor: '#ff403b', alignItems: 'flex-end' },
  thumb: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#fff' },
  legendText: { color: '#d2d2d6', fontSize: 12 },
  stages: { gap: 17, paddingVertical: 20 },
  note: { color: '#777981', fontSize: 14 },
  empty: { alignItems: 'center', marginTop: 80 },
})
