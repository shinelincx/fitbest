import { readImperial } from './workoutPreferences'
import { themedStyles, usePalette } from './appTheme'
import { useRef, useState, type ComponentRef } from 'react'
import { Image, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import ArrowLeft from 'lucide-react-native/icons/arrow-left'
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg'
import type { MachineType } from '../src/types'
import { getSessionUser } from '../src/utils/auth'
import { loadJSON } from '../src/utils/storage'
import { BottomSheet } from './BottomSheet'
import { detailStylesFor } from './DetailUI'
import { selectedSport } from './showMachines'
import { useSportMachines } from './useSportMachines'

export function MachineHeader({ title, onBack, onTitle }: {
  title: string; onBack: () => void; onTitle?: () => void
}) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  return <View style={styles.header}>
    <Pressable accessibilityRole="button" accessibilityLabel={t('返回')} onPress={onBack} style={styles.back}>
      <ArrowLeft size={26} color={palette.text} strokeWidth={2.4}/>
    </Pressable>
    <Pressable accessibilityRole={onTitle ? 'button' : 'header'} disabled={!onTitle} onPress={onTitle} style={styles.title}>
      <Text numberOfLines={1} adjustsFontSizeToFit style={styles.heading}>{title}</Text>
      {!!onTitle && <View style={styles.triangle}/>}
    </Pressable>
  </View>
}

export function MachinePicker<K extends string>({ catalog, value, onSelect, onClose }: {
  catalog: readonly { type: K; name: string }[]; value: K; onSelect: (type: K) => void; onClose: () => void
}) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const ui = detailStylesFor(palette)
  const { t } = useTranslation()
  const { height } = useWindowDimensions()
  const { bottom } = useSafeAreaInsets()
  const list = useRef<ComponentRef<typeof ScrollView>>(null)
  const step = 50
  const area = Math.max(160, Math.min(394, height - bottom - 135))
  const padding = area < step * 5 + 10 ? step : 2 * step
  const [initial] = useState(() => ({ x: 0, y: Math.max(0, catalog.findIndex(item => item.type === value)) * step }))
  const [draft, setDraft] = useState(value)
  return <BottomSheet onClose={onClose} style={{ backgroundColor: palette.card }}>
    {close => <>
      <View style={[styles.wheel, { height: area }]}>
        <View style={{ height: padding * 2 + step }}>
          <View pointerEvents="none" style={[styles.highlight, { top: padding + 7 }]}/>
          <ScrollView ref={list} contentOffset={initial} contentContainerStyle={{ paddingVertical: padding }}
            snapToInterval={step} decelerationRate="fast" bounces={false} showsVerticalScrollIndicator={false}
            scrollEventThrottle={16} onScroll={event => {
              const item = catalog[Math.round(event.nativeEvent.contentOffset.y / step)]
              if (item) setDraft(item.type)
            }}>
            {catalog.map(({ type, name }, index) =>
              <Pressable key={type} accessibilityRole="radio" accessibilityState={{ checked: type === draft }}
                style={[styles.option, { height: step }]} onPress={() => {
                  list.current?.scrollTo({ y: step * index, animated: false })
                  setDraft(type)
                }}>
                <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.optionText, type === draft && styles.current]}>
                  {t(name)}
                </Text>
              </Pressable>)}
          </ScrollView>
        </View>
      </View>
      <Pressable accessibilityRole="button" style={[ui.primary, styles.confirm, { marginBottom: Math.max(10, 40 - bottom) }]}
        onPress={() => close(() => onSelect(draft))}>
        <Text style={ui.primaryText}>{t('确定')}</Text>
      </Pressable>
    </>}
  </BottomSheet>
}

const periods = ['今日', '本周', '本月'] as const
const positions = [
  { place: 2, size: 64, background: '#e9edf5', color: '#96a5bd', light: '#ced6e6' },
  { place: 1, size: 80, background: '#fcedd2', color: '#f6a12b', light: '#ffd760' },
  { place: 3, size: 64, background: '#fce7dc', color: '#fb834e', light: '#ffb081' },
]

export function Avatar({ size, background, color, uri }: { size: number; background: string; color: string; uri?: string }) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const shape = { width: size, height: size, borderRadius: size / 2 }
  return uri ? <Image source={{ uri }} style={shape}/> :
    <View style={[styles.avatar, shape, { backgroundColor: background }]}>
      <Svg width={size * .52} height={size * .52} viewBox="0 0 28 28" fill="none" stroke={color} strokeWidth={2.5}>
        <Circle cx={14} cy={9} r={6.5}/>
        <Path d="M14 15.5c-5 0-9 2.8-11 6.3-.9 1.8.1 3.2 2.3 3.2h17.4c2.2 0 3.2-1.4 2.3-3.2-2-3.5-6-6.3-11-6.3Z"/>
      </Svg>
    </View>
}

function Distance() {
  const palette = usePalette()
  const styles = stylesFor(palette)
  return <View style={styles.distance}>
    <Text style={styles.value}>—</Text><Text style={styles.unit}>{readImperial() ? 'mi' : 'km'}</Text>
  </View>
}

export default function ProfileRanking({ onClose }: { onClose: () => void }) {
  const palette = usePalette()
  const ui = detailStylesFor(palette)
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  const { bottom } = useSafeAreaInsets()
  const user = getSessionUser()
  const catalog = useSportMachines()
  const [choice, setChoice] = useState<MachineType>(() => user ? loadJSON('fitbest:sport-machine:' + user.id, 'spin') : 'spin')
  const current = selectedSport(catalog, choice)
  const [open, setOpen] = useState(false)
  const [period, setPeriod] = useState<typeof periods[number]>('今日')
  return <View style={ui.screen}>
    <MachineHeader title={t(current?.name ?? '排行榜')} onBack={onClose} onTitle={current ? () => setOpen(true) : undefined}/>
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
      <View accessibilityRole="tablist" style={styles.tabs}>
        {periods.map(key => <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: period === key }}
          hitSlop={{ top: 6, bottom: 6 }} style={[styles.tab, period === key && styles.selected]} onPress={() => setPeriod(key)}>
          <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.tabLabel, period === key && styles.ink]}>{t(key)}</Text>
        </Pressable>)}
      </View>
      <View style={styles.podium} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {positions.map(({ place, size, background, color, light }) =>
          <View style={styles.place} key={place}>
            <View>
              <Avatar size={size} background={background} color={color}/>
              <View style={styles.medal}>
                <Svg width={20} height={20} viewBox="0 0 20 20" style={StyleSheet.absoluteFill}>
                  <Defs><LinearGradient id={'medal' + place} x1="0" y1="0" x2="0" y2="100%">
                    <Stop offset="0" stopColor={light}/><Stop offset="1" stopColor={color}/>
                  </LinearGradient></Defs>
                  <Path d="M10 1 18 5.5V14.5L10 19 2 14.5V5.5Z" stroke="#fff" strokeLinejoin="round"
                    fill={'url(#medal' + place + ')'}/>
                </Svg>
                <Text allowFontScaling={false} style={styles.medalText}>{place}</Text>
              </View>
            </View>
            <Text style={styles.placeholder}>—</Text>
            <Distance/>
          </View>)}
      </View>
      <View style={styles.empty}>
        <Text style={styles.tabLabel}>{t(current ? '暂无排名' : '暂无可用器械')}</Text>
      </View>
    </ScrollView>
    <View style={[styles.footer, { paddingBottom: bottom, marginBottom: -bottom }]}>
      <Text accessibilityLabel={t('我的排名') + ' —'} style={styles.rank}>—</Text>
      <Avatar size={40} background="#cef6f6" color="#20b6ba" uri={user?.avatar}/>
      <Text style={styles.name} numberOfLines={1}>{user?.nickname || '—'}</Text>
      <Distance/>
    </View>
    {open && current && <MachinePicker catalog={catalog} value={current.type} onSelect={setChoice} onClose={() => setOpen(false)}/>}
  </View>
}

const stylesFor = themedStyles(palette => StyleSheet.create({
  header: { height: 56, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 55 },
  back: { position: 'absolute', left: 5, width: 44, height: 48, alignItems: 'center', justifyContent: 'center' },
  title: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 5 },
  heading: { color: palette.text, fontSize: 18, fontWeight: '500', flexShrink: 1, includeFontPadding: false },
  triangle: { borderLeftWidth: 3.5, borderRightWidth: 3.5, borderTopWidth: 4.5, borderColor: 'transparent', borderTopColor: palette.text },
  content: { paddingTop: 25, paddingBottom: 20 },
  tabs: { marginHorizontal: 25, flexDirection: 'row', backgroundColor: palette.subtle, borderRadius: 11,
    paddingHorizontal: 5, paddingVertical: 3 },
  tab: { flex: 1, minHeight: 30, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  selected: { backgroundColor: palette.card },
  tabLabel: { fontSize: 15, color: palette.muted },
  ink: { color: palette.text },
  podium: { marginHorizontal: '5%', marginTop: 58, flexDirection: 'row', alignItems: 'flex-end' },
  place: { flex: 1, alignItems: 'center' },
  avatar: { alignItems: 'center', justifyContent: 'center' },
  medal: { position: 'absolute', right: 1, bottom: 3, width: 20, height: 20, alignItems: 'center', justifyContent: 'center' },
  medalText: { fontSize: 11, color: '#fff', fontWeight: '700', includeFontPadding: false },
  placeholder: { color: palette.muted, fontSize: 15, lineHeight: 20, marginVertical: 6 },
  distance: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  value: { color: palette.text, fontSize: 18, fontWeight: '700', lineHeight: 24 },
  unit: { color: palette.muted, fontSize: 13 },
  empty: { marginTop: 50, marginHorizontal: 15, backgroundColor: palette.card, borderRadius: 11, minHeight: 78,
    justifyContent: 'center', alignItems: 'center' },
  footer: { minHeight: 90, paddingHorizontal: 15, backgroundColor: palette.card, flexDirection: 'row', alignItems: 'center' },
  rank: { width: 52, fontSize: 16, color: palette.muted },
  name: { flex: 1, marginHorizontal: 15, color: palette.text, fontSize: 15 },
  wheel: { paddingBottom: 10, justifyContent: 'center' },
  highlight: { position: 'absolute', left: 33, right: 33, backgroundColor: palette.subtle, borderRadius: 10, height: 36 },
  option: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 38 },
  optionText: { color: palette.muted, fontSize: 18 },
  current: { color: palette.text, fontSize: 20, fontWeight: '500' },
  confirm: { minHeight: 60, marginHorizontal: 15, backgroundColor: '#f62839' },
}))
