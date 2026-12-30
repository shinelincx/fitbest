import { themedStyles, usePalette } from './appTheme'
import { kilometresPerMile } from './measurement'
import { readImperial } from './workoutPreferences'
import { memo, useCallback, useEffect, useRef, useState, type ComponentRef } from 'react'
import { Animated, AppState, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View,
  type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'
import { useTranslation } from 'react-i18next'
import Svg, { Circle, Path } from 'react-native-svg'
import type { ProgramProfile, ProgramSegment } from './customProgram'

type Props = {
  profile: ProgramProfile
  initial: ProgramSegment
  onClose: () => void
  onDone: (segment: ProgramSegment) => void
}

const CARD = 140

function StageIcon({ kind, selected }: { kind: string; selected: boolean }) {
  return <Svg width={50} height={50} viewBox="0 0 50 50" accessible={false}>
    <Circle cx={25} cy={25} r={25} fill={selected ? '#ff2638' : '#d0d0d0'}/>
    <StageGlyph kind={kind}/>
  </Svg>
}

function StageGlyph({ kind }: { kind: string }) {
  switch (kind) {
    case '热身':
      return <Path fill="white" d="M25.5 11 36 24h-6c-1 8-5.4 14.4-13.3 15.5C21 35 22 30 22 24h-6.5Z"/>
    case '冷却阶段':
    case '冷却':
      return <Path fill="white" d="M17 12c8.5 1.3 12.8 7.6 13 15h6l-10 12-10-12h6.5c0-6.5-1.3-11-5.5-15Z"/>
    case '恢复阶段':
    case '恢复':
      return <Path fill="white" d="M17 16c9-7 19-2 20 6l5-1-8 9-10-6 6-1c-2-5-7-7-13-7ZM33 34c-9 7-19 2-20-6l-5 1 8-9 10 6-6 1c2 5 7 7 13 7Z"/>
    case '划行':
      return <>
        <Circle cx={21} cy={14.5} r={3.4} fill="white"/>
        <Path d="M20 22l-1.5 8.5" stroke="white" strokeWidth={7} strokeLinecap="round"/>
        <Path d="M20 21l13 3m-15 7 10-2 8 7H13" stroke="white" strokeWidth={3.2} fill="none"
          strokeLinecap="round" strokeLinejoin="round"/>
      </>
    case '休息阶段':
      return <>
        <Path d="M14 20h20v13q0 4-4 4H18q-4 0-4-4Z" fill="white"/>
        <Path d="M33 23q8-2 6 4-1 5-6 5M22 12c-4 3 4 3 0 6m6-6c-4 3 4 3 0 6" stroke="white"
          strokeWidth={1.6} strokeLinecap="round" fill="none"/>
      </>
    case '步行':
      return <>
        <Circle cx={23} cy={11} r={3} fill="white"/>
        <Path d="M23 18l-2 8" stroke="white" strokeWidth={6} strokeLinecap="round"/>
        <Path d="M22 20h10l6 18H15l5-12h9l-2 7h6" stroke="white" strokeWidth={2.8}
          strokeLinecap="round" strokeLinejoin="round" fill="none"/>
      </>
    case '训练':
      return <>
        <Circle cx={30} cy={14} r={2.7} fill="white" opacity={0.35}/>
        <Path d="M30 20l-1 7 8 12m-7-18 3 4h4" stroke="white" strokeWidth={3} opacity={0.35}
          fill="none" strokeLinecap="round" strokeLinejoin="round"/>
        <Circle cx={23} cy={14} r={2.7} fill="white"/>
        <Path d="M17 26l1-5 5-2 4 5 4 1M23 20l-1 7-2 5-6 5m8-10 8 11"
          stroke="white" strokeWidth={2.6} fill="none" strokeLinecap="round" strokeLinejoin="round"/>
        <Path d="m23 21-1 6" stroke="white" strokeWidth={5} strokeLinecap="round"/>
      </>
  }
  const sprint = kind === '冲刺'
  const standing = kind === '站姿'
  return <>
    <Path d="M19.5 26.5h12a5.5 5.5 0 0 1 0 11h-12a5.5 5.5 0 0 1 0-11Z" stroke="white" strokeWidth={2.3} fill="none"/>
    <Circle cx={sprint ? 33 : 27} cy={sprint ? 17 : 14} r={2.8} fill="white"/>
    {sprint && <Path d="M13 17h7m-8 3h5m-4 3h2" stroke="white" strokeWidth={1.5} strokeLinecap="round"/>}
    <Path d={standing ? 'M25 19q-3-2-8 2l4 5' : sprint ? 'M29 20q-3-2-7 1l2 4' : 'M25 20l-5 5'}
      stroke="white" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" fill="none"/>
    <Path d={standing ? 'M25 18l2 5h4m-11 2 4 7' : sprint ? 'M29 20l2 3h3m-11 1 5 8' : 'M25 20l2 3h4m-11 2 8 7'}
      stroke="white" strokeWidth={2.3} strokeLinecap="round" strokeLinejoin="round" fill="none"/>
  </>
}

const StagePicker = memo(function StagePicker({ kinds, kind, select }: {
  kinds: ProgramProfile['kinds']; kind: string; select: (value: string) => void
}) {
  const styles = stylesFor(usePalette())
  const { t } = useTranslation()
  const { width } = useWindowDimensions()
  const list = useRef<ComponentRef<typeof ScrollView>>(null)
  const [start] = useState(() => ({ x: Math.max(0, kinds.indexOf(kind)) * CARD, y: 0 }))
  const [offset] = useState(() => new Animated.Value(start.x))
  function onScroll(event: NativeSyntheticEvent<NativeScrollEvent>) {
    const index = Math.round(event.nativeEvent.contentOffset.x / CARD)
    const next = kinds[index]
    if (next && next !== kind) select(next)
  }

  return <View style={styles.picker}>
    <Animated.ScrollView ref={list} horizontal showsHorizontalScrollIndicator={false} bounces={false}
      snapToInterval={CARD} decelerationRate="fast" contentOffset={start} scrollEventThrottle={16}
      contentContainerStyle={{ paddingHorizontal: Math.max(0, (width - CARD) / 2) }}
      onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: offset } } }], { useNativeDriver: true, listener: onScroll })}>
      {kinds.map((value, index) => {
        const selected = value === kind
        const scale = offset.interpolate({
          inputRange: [(index - 1) * CARD, index * CARD, (index + 1) * CARD],
          outputRange: [0.8, 1, 0.8], extrapolate: 'clamp',
        })
        return <Animated.View key={value} style={{ transform: [{ scale }] }}>
          <Pressable accessibilityRole="radio" accessibilityState={{ checked: selected }}
            style={styles.card} onPress={() => {
              select(value)
              list.current?.scrollTo({ x: index * CARD, animated: true })
            }}>
            <StageIcon kind={value} selected={selected}/>
            <Text style={styles.stageName} numberOfLines={1} adjustsFontSizeToFit>{t(value)}</Text>
          </Pressable>
        </Animated.View>
      })}
    </Animated.ScrollView>
  </View>
})

function StepButton({ label, plus, disabled, change }: {
  label: string; plus: boolean; disabled: boolean; change: () => void
}) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  const repeat = useRef<ReturnType<typeof setInterval> | undefined>(undefined)
  const stop = useCallback(() => {
    clearInterval(repeat.current)
    repeat.current = undefined
  }, [])
  useEffect(() => {
    if (disabled) return
    const listener = AppState.addEventListener('change', state => { if (state !== 'active') stop() })
    return () => { listener.remove(); stop() }
  }, [disabled, stop])

  const stroke = disabled ? palette.line : palette.text
  return <Pressable accessibilityRole="button" accessibilityLabel={t(plus ? '提高' : '降低') + ' ' + t(label)}
    disabled={disabled} accessibilityState={{ disabled }} style={styles.button}
    onPress={change} onPressOut={stop} delayLongPress={350} onLongPress={() => {
      stop()
      change()
      repeat.current = setInterval(change, 65)
    }}>
    <Svg width={24} height={24} viewBox="0 0 24 24" accessible={false}>
      <Circle cx={12} cy={12} r={10.6} stroke={stroke} strokeWidth={1.5} fill="none"/>
      <Path d={plus ? 'M7.5 12h9M12 7.5v9' : 'M7.5 12h9'} stroke={stroke} strokeWidth={1.5} strokeLinecap="round"/>
    </Svg>
  </Pressable>
}

export default function ProgramStepEditor({ profile, initial, onClose, onDone }: Props) {
  const styles = stylesFor(usePalette())
  const { t } = useTranslation()
  const [segment, setSegment] = useState(initial)
  const select = useCallback((kind: string) => {
    setSegment(prev => prev.kind === kind ? prev : { ...prev, kind })
  }, [])

  function row(field: 'seconds' | 'primary' | 'secondary', range: ProgramProfile['primary']) {
    const { label, unit, min, max, step } = range
    const miles = unit === 'km/h' && readImperial()
    const value = segment[field]
    function adjust(delta: number) {
      setSegment(prev => {
        const next = Math.round((prev[field] + delta) * 100) / 100
        return { ...prev, [field]: Math.max(min, Math.min(max, next)) }
      })
    }
    return <View style={styles.row}>
      <Text style={styles.label} numberOfLines={2} adjustsFontSizeToFit>{t(label)}
        {!!unit && <Text style={styles.unit}> ({miles ? 'mph' : t(unit)})</Text>}
      </Text>
      <StepButton label={label} plus={false} disabled={value <= min} change={() => adjust(-step)}/>
      <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit>
        {field === 'seconds' ? String(Math.floor(value / 60)).padStart(2, '0') + ':' + String(value % 60).padStart(2, '0')
          : miles ? (value / kilometresPerMile).toFixed(2) : step < 1 ? value.toFixed(1) : value}
      </Text>
      <StepButton label={label} plus disabled={value >= max} change={() => adjust(step)}/>
    </View>
  }

  return <View style={styles.sheet}>
    <View style={styles.header}>
      <Pressable accessibilityRole="button" style={styles.action} onPress={onClose}>
        <Text style={styles.text}>{t('取消')}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" style={styles.action} onPress={() => onDone(segment)}>
        <Text style={[styles.text, styles.done]}>{t('完成')}</Text>
      </Pressable>
    </View>
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
      <StagePicker kinds={profile.kinds} kind={segment.kind} select={select}/>
      <View style={styles.rows}>
        {row('seconds', { ...profile.time, label: '时间', unit: '' })}
        {row('primary', profile.primary)}
        {profile.secondary && row('secondary', profile.secondary)}
      </View>
    </ScrollView>
  </View>
}

const stylesFor = themedStyles(palette => StyleSheet.create({
  sheet: { flex: 1, backgroundColor: palette.page, borderTopLeftRadius: 12, borderTopRightRadius: 12, overflow: 'hidden' },
  header: { height: 72, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.line },
  action: { justifyContent: 'center', paddingHorizontal: 20, height: 66 },
  text: { fontSize: 17, color: palette.text },
  done: { color: palette.dark ? '#7bbcff' : '#0066ce' },
  scroll: { paddingTop: 38, paddingBottom: 40 },
  picker: { height: 160, marginBottom: 50 },
  card: { width: CARD, height: 160, borderRadius: 10, backgroundColor: palette.card, alignItems: 'center', paddingTop: 25, paddingHorizontal: 8 },
  stageName: { color: palette.text, fontSize: 18, fontWeight: '500', marginTop: 36, lineHeight: 24, textAlign: 'center' },
  rows: { paddingHorizontal: 15, gap: 30 },
  row: { flexDirection: 'row', alignItems: 'center', borderRadius: 16, backgroundColor: palette.card, paddingHorizontal: 17, minHeight: 72 },
  label: { flex: 1, fontSize: 15, fontWeight: '700', color: palette.text },
  unit: { color: palette.muted },
  button: { width: 44, height: 56, justifyContent: 'center', alignItems: 'center' },
  value: { width: 84, textAlign: 'center', fontSize: 22, fontWeight: '900', color: palette.text, fontVariant: ['tabular-nums'] },
}))
