import { themedStyles, usePalette } from './appTheme'
import { useState } from 'react'
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import ArrowLeft from 'lucide-react-native/icons/arrow-left'
import CircleMinus from 'lucide-react-native/icons/circle-minus'
import CirclePlus from 'lucide-react-native/icons/circle-plus'
import Svg, { Circle, Path } from 'react-native-svg'
import type { DailyGoalValues } from './dailyGoalPreview'
import { adjustDailyGoal, readDailyGoals, saveDailyGoals } from './dailyGoalSettings'
import { authenticatedOwner } from './session'

const items = [
  { key: 'calories', label: '热量', unit: '千卡', color: '#ff6e1a', radius: 53, arc: 0.65 },
  { key: 'steps', label: '步数', unit: '步', color: '#ffca25', radius: 38, arc: 0.42 },
  { key: 'minutes', label: '时间', unit: '分钟', color: '#459fff', radius: 23, arc: 0.25 },
] as const

// These decorative arcs are the illustration above the title, not today's progress.
function Illustration() {
  return <Svg width={120} height={120} viewBox="0 0 120 120" accessible={false}>
    {items.map(({ key, radius, color }) => <Circle key={key} cx={60} cy={60} r={radius}
      stroke={color} strokeOpacity={0.11} strokeWidth={13} fill="none" />)}
    {items.map(({ key, radius, color, arc }) => {
      const length = 2 * Math.PI * radius
      return <Circle key={key} cx={60} cy={60} r={radius} fill="none" stroke={color} strokeWidth={13}
        strokeLinecap="round" transform="rotate(-90 60 60)" strokeDasharray={[arc * length, length]} />
    })}
  </Svg>
}

export function MetricIcon({ kind }: { kind: (typeof items)[number]['key'] }) {
  return <Svg width={18} height={18} viewBox="0 0 24 24" accessible={false}>
    {kind === 'calories' ? <Path fill="#ff6e1a" d="M9 1c5 2 7 6 6 10 1-1 2-3 2-4 6 6 4 12-2 16 1-4-1-6-4-8 0 3-3 4-2 8C2 20 1 13 6 8c0 2 1 3 1 3 2-2 3-6 2-10Z" />
      : kind === 'steps' ? <Path fill="#ffb900" d="M3 5l4-3q1-1 3 1l3 3-3 2 1 1 3-2 2 2-3 2 1 1 3-2 4 3q2 2 1 4l-1 1-8-1L2 8Q1 6 3 5ZM2 10l10 8 9 2-1 2h-8L1 12Z"/>
      : <>
        <Circle cx={12} cy={12} r={10} fill="#459fff" />
        <Path d="M12 6v6l-4 4" stroke="white" strokeWidth={1.6} strokeLinecap="round" fill="none" />
      </>}
  </Svg>
}

export default function DailyGoals({ onClose, onChange }: {
  onClose: () => void
  onChange?: (next: DailyGoalValues) => void
}) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  const [owner] = useState(authenticatedOwner)
  const [values, setValues] = useState(() => readDailyGoals(owner))

  function save(next: DailyGoalValues) {
    if (!saveDailyGoals(owner, next)) {
      Alert.alert(t('保存失败，请重试。'))
      return
    }
    setValues(next)
    onChange?.(next)
  }
  return <View style={styles.page}>
    <Pressable accessibilityRole="button" accessibilityLabel={t('返回')} onPress={onClose} style={styles.back}>
      <ArrowLeft size={25} color={palette.text} strokeWidth={2.3} />
    </Pressable>
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={styles.heading}>
        <Illustration />
        <Text style={styles.title} accessibilityRole="header">{t('每日目标')}</Text>
        <Text style={styles.description}>{t('根据你目前的活跃程度或你希望达到的活跃程度设定目标。')}</Text>
      </View>
      {items.map(({ key, label, unit }) => {
        function adjust(direction: -1 | 1) {
          const Icon = direction === 1 ? CirclePlus : CircleMinus
          const next = adjustDailyGoal(values, key, direction)
          const disabled = !owner || !next
          return <Pressable accessibilityRole="button" disabled={disabled} accessibilityState={{ disabled }}
            accessibilityLabel={t(direction === 1 ? '提高' : '降低') + ' ' + t(label)} style={styles.adjust}
            onPress={() => { if (next) save(next) }}>
            <Icon size={25} color={disabled ? palette.line : palette.text} strokeWidth={1.45} />
          </Pressable>
        }
        return <View key={key} style={styles.row}>
          <MetricIcon kind={key} />
          <Text style={styles.label}>{t(label)}</Text>
          {adjust(-1)}
          <Text accessibilityLiveRegion="polite" accessibilityLabel={values[key] + ' ' + t(unit)}
            style={styles.number} adjustsFontSizeToFit numberOfLines={1}>{values[key]}</Text>
          {adjust(1)}
        </View>
      })}
    </ScrollView>
  </View>
}

const stylesFor = themedStyles(palette => StyleSheet.create({
  page: { flex: 1, backgroundColor: palette.page },
  back: { width: 44, height: 56, marginLeft: 5, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 15, paddingBottom: 32, gap: 12 },
  heading: { alignItems: 'center', paddingTop: 25, marginBottom: 20 },
  title: { fontSize: 21, color: palette.text, fontWeight: '800', marginTop: 30 },
  description: { maxWidth: 280, paddingTop: 7, color: palette.text, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  row: { minHeight: 72, alignItems: 'center', flexDirection: 'row', borderRadius: 15, paddingHorizontal: 16, backgroundColor: palette.card },
  label: { flex: 1, color: palette.text, fontSize: 15, fontWeight: '700', marginHorizontal: 14 },
  adjust: { width: 44, height: 50, alignItems: 'center', justifyContent: 'center' },
  number: { width: '24%', maxWidth: 96, color: palette.text, fontSize: 22, fontWeight: '900', textAlign: 'center',
    fontVariant: ['tabular-nums'] },
}))
