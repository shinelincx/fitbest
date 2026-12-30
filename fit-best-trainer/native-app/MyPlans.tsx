import { CoverPhoto } from './CoverPhoto'
import { readImperial } from './workoutPreferences'
import { themedStyles, usePalette } from './appTheme'
import { useState } from 'react'
import {
  Alert, Modal, Pressable, ScrollView, StyleSheet, Text, View,
  type ImageSourcePropType,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import ArrowLeft from 'lucide-react-native/icons/arrow-left'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import Ellipsis from 'lucide-react-native/icons/ellipsis'
import { DetailHeader, detailStylesFor } from './DetailUI'

type Plan = { title: string; level: string; image: ImageSourcePropType; tint: string }

// Dates are generated for browsing a template, never stored against an account.
const minutes = [25, 20, 20, 30, 32, 30, 32, 30, 35, 30, 32, 35, 30, 35, 40, 30, 35, 40, 35, 40, 40, 35, 40, 45]
const twoDigits = (number: number) => String(number).padStart(2, '0')
const monthDay = (date: Date) => `${twoDigits(date.getMonth() + 1)}.${twoDigits(date.getDate())}`
const fullDate = (date: Date) => `${date.getFullYear()}.${monthDay(date)}`

function previewDates() {
  const now = new Date()
  return minutes.map((_, index) => new Date(now.getFullYear(), now.getMonth() + 1, 1 + index * 7, 12))
}

export default function MyPlans({ plans, onClose }: { plans: readonly Plan[]; onClose: () => void }) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const detailStyles = detailStylesFor(palette)
  const { t } = useTranslation()
  const [selected, setSelected] = useState<Plan>()
  const [dates] = useState(previewDates)
  const range = `${fullDate(dates[0])} - ${fullDate(dates[dates.length - 1])}`
  return <View style={detailStyles.screen}>
    <DetailHeader dark={palette.dark} title={t('我的计划')} onBack={onClose}/>
    <ScrollView contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
      {plans.map(plan => <Pressable key={plan.title} accessibilityRole="button"
        onPress={() => setSelected(plan)} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
        <View style={styles.rowBody}>
          <View style={styles.rowLabel}>
            <Text style={styles.name}>{t(plan.title)}</Text>
            <Text style={styles.dates}>{range}</Text>
          </View>
          <ChevronRight color={palette.muted} size={19}/>
        </View>
      </Pressable>)}
    </ScrollView>
    {selected && <PlanOverview plan={selected} dates={dates} range={range} onClose={() => setSelected(undefined)}/>}
  </View>
}

function PlanOverview({ plan, dates, range, onClose }: {
  plan: Plan; dates: Date[]; range: string; onClose: () => void
}) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const detailStyles = detailStylesFor(palette)
  const { t, i18n } = useTranslation()
  const insets = useSafeAreaInsets()
  const weekday = new Intl.DateTimeFormat(i18n.resolvedLanguage ?? i18n.language, { weekday: 'long' })
  function details(title: string, description: string) {
    Alert.alert(title, description, [{ text: t('知道了') }], { cancelable: true })
  }
  return <Modal animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
    <ScrollView style={detailStyles.screen} contentContainerStyle={{ paddingBottom: insets.bottom + 20 }}
      contentInsetAdjustmentBehavior="never" showsVerticalScrollIndicator={false}>
      <CoverPhoto source={plan.image} style={styles.hero}>
        <View style={[styles.cover, { backgroundColor: plan.tint, paddingTop: insets.top + 8 }]}>
          <View style={styles.nav}>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={t('返回')}
              hitSlop={6} style={styles.navButton}><ArrowLeft size={28} color="#fff"/></Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={t('更多')} hitSlop={6} style={styles.navButton}
              onPress={() => details(t('计划详情'), [t(plan.title), range, t('24 天') + ' · ' + t(plan.level)].join('\n'))}>
              <Ellipsis size={27} strokeWidth={3} color="#fff"/>
            </Pressable>
          </View>
          <View style={styles.heroLabel}>
            <Text accessibilityRole="header" numberOfLines={2} adjustsFontSizeToFit style={styles.title}>{t(plan.title)}</Text>
            <Text numberOfLines={1} adjustsFontSizeToFit style={styles.range}>{range}</Text>
          </View>
        </View>
      </CoverPhoto>
      <View style={styles.summary}>
        <View style={styles.metrics}>
          {([['时间', ''], ['距离', readImperial() ? '英里' : '公里'], ['热量', '千卡']] as const)
            .map(([label, unit]) => <View key={label} style={styles.metric}>
              <Text numberOfLines={1} adjustsFontSizeToFit style={styles.value}>—
                {!!unit && <Text style={styles.unit}> {t(unit)}</Text>}
              </Text>
              <Text style={styles.muted}>{t(label)}</Text>
            </View>)}
        </View>
        <View style={styles.progress}>
          <Text style={styles.progressLabel}><Text style={styles.count}>— </Text>/{dates.length} {t('已完成 运动次数')}</Text>
          <View style={styles.track}/>
        </View>
      </View>
      {dates.map((date, index) => {
        const day = t('第 {{day}} 天', { day: index + 1 })
        const level = plan.level === '中级' && (index + 1) % 6 === 0 ? '高级' : plan.level
        const workout = minutes[index] + t('分钟') + ' · ' + t(level)
        const week = weekday.format(date)
        return <Pressable key={index} accessibilityRole="button"
          onPress={() => details(t(plan.title) + ' · ' + day, fullDate(date) + ' ' + week + '\n' + workout)}
          style={({ pressed }) => [styles.day, pressed && styles.pressed]}>
          <View style={styles.calendar}>
            <Text style={styles.date}>{monthDay(date)}</Text>
            <Text style={styles.week} numberOfLines={1} adjustsFontSizeToFit>{week}</Text>
          </View>
          <View style={styles.workout}>
            <Text style={styles.name}>{day}</Text>
            <Text style={styles.muted}>{workout}</Text>
          </View>
          <View style={styles.circle}/>
        </Pressable>
      })}
    </ScrollView>
  </Modal>
}

const stylesFor = themedStyles(palette => StyleSheet.create({
  list: { paddingTop: 15, paddingBottom: 26 },
  row: { backgroundColor: palette.card, paddingLeft: 15 },
  rowBody: { minHeight: 76, flexDirection: 'row', alignItems: 'center', paddingLeft: 8, paddingRight: 12,
    paddingVertical: 12, gap: 10, borderBottomWidth: 1, borderColor: palette.line },
  rowLabel: { flex: 1, gap: 5 },
  name: { color: palette.text, fontSize: 15, lineHeight: 21, fontWeight: '800' },
  dates: { color: palette.muted, fontSize: 12, lineHeight: 17 },
  pressed: { backgroundColor: palette.subtle },
  hero: { aspectRatio: 1, width: '100%', backgroundColor: '#222235' },
  cover: { flex: 1, paddingHorizontal: 15, paddingBottom: 101, justifyContent: 'space-between' },
  nav: { flexDirection: 'row', justifyContent: 'space-between' },
  navButton: { width: 40, height: 40, backgroundColor: '#ffffff26', alignItems: 'center', justifyContent: 'center', borderRadius: 20 },
  heroLabel: { paddingHorizontal: 5, gap: 12 },
  title: { color: '#fff', fontSize: 29, fontWeight: '800', lineHeight: 38, letterSpacing: 1 },
  range: { color: '#fff', fontSize: 14, lineHeight: 19, fontWeight: '700' },
  summary: { backgroundColor: palette.card, marginHorizontal: 14, marginTop: -73, borderRadius: 10 },
  metrics: { minHeight: 91, paddingHorizontal: 24, paddingVertical: 15, flexDirection: 'row', gap: 10,
    alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderColor: palette.line },
  metric: { flexShrink: 1, gap: 2 },
  value: { color: palette.text, fontSize: 21, fontWeight: '900', fontVariant: ['tabular-nums'] },
  unit: { fontWeight: '500', fontSize: 12 },
  muted: { color: palette.muted, fontSize: 12.5, lineHeight: 17 },
  progress: { minHeight: 82, paddingHorizontal: 27, paddingTop: 6, paddingBottom: 22, gap: 7 },
  progressLabel: { color: palette.muted, fontSize: 14, fontWeight: '500' },
  count: { color: palette.text, fontSize: 29, fontWeight: '900' },
  track: { height: 7, borderRadius: 4, backgroundColor: palette.subtle },
  day: { flexDirection: 'row', alignItems: 'center', minHeight: 80, marginTop: 10, marginHorizontal: 15,
    backgroundColor: palette.card, paddingVertical: 12, paddingRight: 15, borderRadius: 10 },
  calendar: { width: 80, paddingHorizontal: 4, minHeight: 50, alignItems: 'center', justifyContent: 'center',
    borderRightWidth: 1, borderColor: palette.line },
  date: { fontSize: 18, color: palette.text, fontWeight: '800', fontVariant: ['tabular-nums'] },
  week: { fontSize: 12.5, lineHeight: 17, color: palette.muted },
  workout: { flex: 1, gap: 3, paddingHorizontal: 19 },
  circle: { height: 17, width: 17, borderRadius: 9, borderColor: '#c5c5c5', borderWidth: 1 },
}))
