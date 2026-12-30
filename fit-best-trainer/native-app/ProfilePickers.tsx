import { bodyNumbers } from '../src/utils/profileNumbers'
import { readImperial } from './workoutPreferences'
import { profileMetricValue, profileUnitValue } from './profileFields'
import { themedStyles, usePalette } from './appTheme'
import { useRef, useState, type ComponentRef } from 'react'
import { Animated, Pressable, ScrollView, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'
import { useTranslation } from 'react-i18next'
import Svg, { Path } from 'react-native-svg'
import WorkoutNumber from './WorkoutNumber'

type PickerProps = { value: number; onChange: (value: number) => void }
type ScrollEvent = NativeSyntheticEvent<NativeScrollEvent>
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
const red = '#fb2637'

export function AgeWheel({ value, onChange }: PickerProps) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  const [height, setHeight] = useState(0)
  const [first] = useState(() => Math.min(8, value))
  const [last] = useState(() => Math.max(80, value))
  return <View style={styles.wheel} onLayout={event => setHeight(event.nativeEvent.layout.height)}>
    {height > 0 && <AgeList key={height} first={first} last={last} step={Math.min(80, Math.floor(height / 4.6))}
      value={value} onChange={onChange}/>}
    <Text pointerEvents="none" style={styles.ageUnit} numberOfLines={2} adjustsFontSizeToFit>{t('周岁')}</Text>
  </View>
}

function AgeList({ first, last, value, onChange, step }: PickerProps & { first: number; last: number; step: number }) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const list = useRef<ComponentRef<typeof ScrollView>>(null)
  const [initial] = useState(() => ({ x: 0, y: (value - first) * step }))
  const [offset] = useState(() => new Animated.Value(initial.y))
  const [ages] = useState(() => Array.from({ length: last - first + 1 }, (_, i) => first + i))
  const scroll = (event: ScrollEvent) => {
    const age = clamp(first + Math.round(event.nativeEvent.contentOffset.y / step), first, last)
    if (age !== value) onChange(age)
  }
  return <View style={{ height: step * 5, width: '100%' }}>
    <Animated.ScrollView ref={list} contentOffset={initial} contentContainerStyle={{ paddingVertical: step * 2 }}
      snapToInterval={step} bounces={false} decelerationRate="fast" showsVerticalScrollIndicator={false}
      onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: offset } } }], { useNativeDriver: true, listener: scroll })}
      scrollEventThrottle={16} onMomentumScrollEnd={scroll}>
      {ages.map((age, index) => {
        const inputRange = [-2, -1, 0, 1, 2].map(delta => step * (index + delta))
        const scale = offset.interpolate({ inputRange, outputRange: [0.3, 0.4, 1, 0.4, 0.3], extrapolate: 'clamp' })
        const opacity = offset.interpolate({ inputRange, outputRange: [0.43, 0.43, 1, 0.43, 0.43], extrapolate: 'clamp' })
        const translateY = offset.interpolate({ inputRange, outputRange: [-12, 0, 0, 0, 12], extrapolate: 'clamp' })
        return <Pressable key={age} accessibilityRole="button" accessibilityState={{ selected: age === value }}
          style={{ height: step, justifyContent: 'center' }} onPress={() => {
            list.current?.scrollTo({ y: index * step, animated: false })
            onChange(age)
          }}>
          <Animated.View style={{ opacity, transform: [{ translateY }, { scale }] }}>
            <WorkoutNumber allowFontScaling={false} style={[styles.digit, { textAlign: 'center', fontSize: step * 0.8 }]}>{age}</WorkoutNumber>
          </Animated.View>
        </Pressable>
      })}
    </Animated.ScrollView>
  </View>
}

// One native scroll surface for the entire range. Draw only the ticks in the visible window.
function Ruler({ horizontal, value, min, max, scale, onChange }: PickerProps & { horizontal: boolean; scale: number; min: number; max: number }) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  const list = useRef<ComponentRef<typeof ScrollView>>(null)
  const [size, setSize] = useState(0)
  const [first] = useState(() => Math.min(min, value))
  const [last] = useState(() => Math.max(max, value))
  const step = 11
  const [initial] = useState(() => {
    const offset = (value - first) * step
    return horizontal ? { x: offset, y: 0 } : { x: 0, y: offset }
  })
  const [position, setPosition] = useState(value)
  const scroll = (event: ScrollEvent) => {
    const offset = event.nativeEvent.contentOffset
    const tick = clamp(first + (horizontal ? offset.x : offset.y) / step, first, last)
    setPosition(tick)
    if (Math.round(tick) !== value) onChange(Math.round(tick))
  }
  const range = (last - first) * step + size
  const radius = Math.ceil(size / (2 * step))
  let major = ''
  let minor = ''
  for (let i = Math.max(first, Math.floor(position) - radius); i <= Math.min(last, Math.ceil(position) + radius); i++) {
    const center = (i - position) * step + size / 2
    const long = i % 10 === 0
    const length = long ? 43 : 33
    const path = horizontal ? 'M' + center + ' 43v-' + length : 'M0 ' + center + 'h' + length
    if (long) major += path
    else minor += path
  }
  return <View style={styles.ruler} onLayout={e => setSize(horizontal ? e.nativeEvent.layout.width : e.nativeEvent.layout.height)}
    accessible accessibilityRole="adjustable" accessibilityLabel={t(horizontal ? '体重' : '身高')}
    accessibilityValue={{ min: first / scale, max: last / scale, now: value / scale }}
    accessibilityActions={[{ name: 'increment', label: t('增加') }, { name: 'decrement', label: t('减少') }]}
    onAccessibilityAction={({ nativeEvent }) => {
      const next = clamp(value + (nativeEvent.actionName === 'increment' ? 1 : -1), first, last)
      const offset = (next - first) * step
      list.current?.scrollTo({ x: horizontal ? offset : 0, y: horizontal ? 0 : offset, animated: false })
      onChange(next)
    }}>
    {size > 0 && <>
      <ScrollView ref={list} horizontal={horizontal} contentOffset={initial} style={StyleSheet.absoluteFill}
        showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false} bounces={false}
        snapToInterval={step} decelerationRate="fast" onScroll={scroll} onMomentumScrollEnd={scroll} scrollEventThrottle={16}>
        <View style={horizontal ? { width: range, height: '100%' } : { height: range, width: '100%' }}/>
      </ScrollView>
      <View pointerEvents="none" style={horizontal ? styles.horizontal : styles.vertical}>
        <Svg width={horizontal ? size : 43} height={horizontal ? 43 : size}>
          <Path d={minor} stroke="#99a8b5" strokeWidth={1}/>
          <Path d={major} stroke={palette.text} strokeWidth={2}/>
        </Svg>
      </View>
    </>}
  </View>
}

export function BodyRuler({ field, value, onChange }: PickerProps & { field: 'heightCm' | 'weightKg' }) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  const [imperial, setImperial] = useState(readImperial)
  const weight = field === 'weightKg'
  const scale = weight || imperial ? 10 : 1
  const limits = bodyNumbers.find(item => item.id === field)!
  const ticks = (metric: number) => Math.round(Number(profileUnitValue(field, metric, imperial)) * scale)
  // Two adjacent pound ticks can round to the same tenth of a kilogram.
  // Retain the selected tick while editing and submit only metric values.
  const [selected, setSelected] = useState<number>()
  const tick = selected ?? ticks(value)
  const display = selected === undefined ? profileUnitValue(field, value, imperial) : (tick / scale).toFixed(scale === 1 ? 0 : 1)
  return <View style={[styles.track, weight && styles.weightTrack]}>
    <Ruler key={imperial ? 'imperial' : field} horizontal={weight} scale={scale}
      min={ticks(limits.min)} max={ticks(limits.max)} value={tick}
      onChange={n => {
        setSelected(n)
        onChange(profileMetricValue(field, n / scale, imperial))
      }}/>
    {weight ? <View pointerEvents="none" style={styles.weight}>
      <WorkoutNumber adjustsFontSizeToFit numberOfLines={1} allowFontScaling={false} style={styles.digit}>{display}</WorkoutNumber>
      <Text style={styles.kg}>{imperial ? 'lb' : t('千克')}</Text>
    </View> : <>
      <View pointerEvents="none" style={styles.line}/>
      <View pointerEvents="none" style={styles.heightValue}>
        <WorkoutNumber adjustsFontSizeToFit numberOfLines={1} allowFontScaling={false} style={styles.digit}>{display}</WorkoutNumber>
      </View>
      <View style={styles.units}>
        {(['厘米', '英尺'] as const).map((unit, i) => <Pressable key={unit} accessibilityRole="radio"
          accessibilityState={{ checked: imperial === !!i }} onPress={() => { setSelected(undefined); setImperial(!!i) }}
          hitSlop={{ top: 6, bottom: 6 }} style={[styles.unit, i === 1 && styles.rightUnit]}>
          <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.unitText, imperial !== !!i && styles.inactive]}>{t(unit)}</Text>
        </Pressable>)}
      </View>
    </>}
  </View>
}

const stylesFor = themedStyles(palette => StyleSheet.create({
  wheel: { flex: 1, marginTop: 22, justifyContent: 'center', alignItems: 'center', overflow: 'hidden' },
  ageUnit: { position: 'absolute', left: '70%', width: '28%', color: palette.muted, fontSize: 14 },
  ruler: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
  horizontal: { position: 'absolute', left: 0, top: '50%', marginTop: 27 },
  vertical: { position: 'absolute', left: 0, top: 0 },
  track: { height: '90%', maxHeight: 330, marginTop: 30, overflow: 'hidden' },
  weightTrack: { marginTop: 0, marginBottom: 36 },
  digit: { fontSize: 54, fontWeight: '900', color: palette.text, includeFontPadding: false },
  weight: { position: 'absolute', top: '50%', marginTop: -70, left: '50%', right: 0, height: 140,
    paddingLeft: 19, borderLeftWidth: 2, borderLeftColor: red },
  kg: { fontSize: 14, marginLeft: 4, marginTop: 7, color: palette.text },
  line: { position: 'absolute', left: 0, width: '74%', top: '50%', height: 2, backgroundColor: red },
  heightValue: { position: 'absolute', bottom: '50%', left: '54%', right: 0, marginBottom: -6 },
  units: { position: 'absolute', left: '36%', top: '50%', marginTop: 18, flexDirection: 'row', width: '40%',
    borderWidth: 1, borderColor: palette.line, borderRadius: 19, height: 35 },
  unit: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  rightUnit: { borderLeftWidth: 1, borderLeftColor: palette.line },
  unitText: { fontSize: 16, fontWeight: '500', color: palette.text },
  inactive: { color: palette.muted },
}))
