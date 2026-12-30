import { CoverPhoto } from './CoverPhoto'
import { readImperial } from './workoutPreferences'
import { themedStyles, usePalette } from './appTheme'
import { useEffect, useState } from 'react'
import { BackHandler, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import ArrowLeft from 'lucide-react-native/icons/arrow-left'
import CalendarDays from 'lucide-react-native/icons/calendar-days'
import TriangleRight from 'lucide-react-native/icons/triangle-right'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import { ShowHeader } from './ShowHeader'
import { DetailHeader } from './DetailUI'
import MyPlans from './MyPlans'

// Display the cycling templates without reading or changing a user's strength plan.
const templates = [
  { title: '初级进阶计划', level: '初级', image: require('./art/course.jpg'), tint: '#49183366' },
  { title: '燃脂骑行计划', level: '中级', image: require('./art/plan.jpg'), tint: '#09062b44' },
  { title: '力量骑行计划', level: '高级', image: require('./art/course.jpg'), tint: '#51072c77' },
  { title: '耐力骑行计划', level: '高级', image: require('./art/plan.jpg'), tint: '#123c7766' },
] as const
type Template = typeof templates[number]
const sampleDurations = [25, 20, 20]

const allTemplates = [
  templates[1],
  { title: '山地步行计划', level: '中级', image: require('./art/scenic.jpg'), tint: '#1a24353d' },
  { title: '跑步入门计划', level: '初级', image: require('./art/login-runner.png'), tint: '#20234955' },
  { title: '跑步减脂计划', level: '中级', image: require('./art/login-motion.jpg'), tint: '#12204755' },
  { title: '步行减脂计划', level: '初级', image: require('./art/scenic.jpg'), tint: '#38432844' },
  templates[2],
  { title: '耐力划行计划', level: '高级', image: require('./art/course.jpg'), tint: '#07254c66' },
  templates[0],
  templates[3],
] as const

function PlanDetail({ plan, overview: fromOverview, onBack }: { plan: Template; overview: boolean; onBack: () => void }) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  const insets = useSafeAreaInsets()
  const [overview, setOverview] = useState(fromOverview)
  const [day, setDay] = useState<number>()
  function back() {
    if (day !== undefined) setDay(undefined)
    else if (overview && !fromOverview) setOverview(false)
    else onBack()
  }
  return <Modal visible animationType="slide" onRequestClose={back} statusBarTranslucent navigationBarTranslucent>
    <View style={styles.screen}>
      <ScrollView key={day ?? String(overview)} contentInsetAdjustmentBehavior="never" showsVerticalScrollIndicator={false}>
        <CoverPhoto source={require('./art/plan.jpg')} style={styles.hero}>
          <View style={[styles.cover, { backgroundColor: plan.tint }, overview && day === undefined && styles.raised]}>
            <Text style={[styles.title, styles.detailTitle]} numberOfLines={2} adjustsFontSizeToFit>{t(plan.title)}</Text>
          </View>
        </CoverPhoto>
        {day !== undefined ? <View style={styles.description}>
          <Text style={styles.label}>{t('第 {{day}} 天', { day: day + 1 })}</Text>
          <View style={styles.row}><CalendarDays size={18} color={palette.text}/>
            <Text style={styles.text}>{sampleDurations[day]} {t('分钟')}</Text></View>
          <View style={styles.row}><TriangleRight size={18} color={palette.text}/>
            <Text style={styles.text}>{t('训练强度')} · {t(plan.level)}</Text></View>
        </View> : overview ? <View style={[styles.overview, { paddingBottom: insets.bottom + 30 }]}>
          <View style={styles.panel}>
            <View style={styles.metrics}>
              {([['时间', ''], ['距离', readImperial() ? '英里' : '公里'], ['热量', '千卡']] as const).map(([caption, unit]) =>
                <View key={caption} style={styles.metric}>
                  <Text style={styles.amount}>— <Text style={styles.unit}>{unit && t(unit)}</Text></Text>
                  <Text style={styles.gray}>{t(caption)}</Text>
                </View>)}
            </View>
            <View style={styles.progress}>
              <Text style={styles.gray}><Text style={styles.amount}>— </Text> {t('已完成 运动次数')}</Text>
              <View style={styles.track} />
            </View>
          </View>
          <Text style={styles.label}>{t('训练安排')}</Text>
          {sampleDurations.map((minutes, index) => <Pressable key={index} accessibilityRole="button"
            onPress={() => setDay(index)} style={[styles.panel, styles.day]}>
            <Text style={styles.date}>—</Text>
            <View style={styles.slot}>
              <Text style={styles.label}>{t('第 {{day}} 天', { day: index + 1 })}</Text>
              <Text style={styles.gray}>{minutes}{t('分钟')} · {t(plan.level)}</Text>
            </View>
            <ChevronRight size={18} color={palette.muted}/>
          </Pressable>)}
        </View> : <View style={styles.description}>
          <View style={styles.row}><CalendarDays size={18} color={palette.text}/><Text style={styles.text}>{t('24 天')}</Text></View>
          <View style={styles.row}><TriangleRight size={18} color={palette.text}/><Text style={styles.text}>{t(plan.level)}</Text></View>
          <Text style={styles.gray}>{t('通过不同强度的骑行练习，逐步提高骑行能力。')}</Text>
        </View>}
      </ScrollView>
      <Pressable accessibilityRole="button" accessibilityLabel={t('返回')} onPress={back}
        style={[styles.back, { top: insets.top + 10 }]}><ArrowLeft color="white" size={25}/></Pressable>
      {(!overview || day !== undefined) && <Pressable accessibilityRole="button"
        disabled={day !== undefined} onPress={() => setOverview(true)}
        style={[styles.start, { marginBottom: insets.bottom + 16 }]}>
        <Text style={styles.white}>{t(day === undefined ? '开启计划' : '开始运动')}</Text>
      </Pressable>}
    </View>
  </Modal>
}

export default function CyclingPlans({ onProfile, onClose }: { onProfile: () => void; onClose?: () => void }) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  const [choices, setChoices] = useState(false)
  const [detail, setDetail] = useState<Template | 'overview'>()
  useEffect(() => {
    if (!choices) return
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { setChoices(false); return true })
    return () => listener.remove()
  }, [choices])
  if (onClose) return <MyPlans plans={allTemplates} onClose={onClose}/>
  const featured = templates[1]
  return <View style={styles.screen}>
    <ScrollView key={String(choices)} showsVerticalScrollIndicator={false}>
      {choices ? <DetailHeader dark={palette.dark} surface="page" title={t('选择计划')} onBack={() => setChoices(false)}/>
        : <ShowHeader title={t('计划')} onProfile={onProfile} />}
      {choices ? <View style={styles.choices}>
        {templates.map(plan => <Pressable key={plan.title} onPress={() => setDetail(plan)} style={styles.card} accessibilityRole="button">
          <CoverPhoto source={plan.image} style={[styles.choice, { backgroundColor: plan.tint }]}>
            <View style={[styles.caption, { backgroundColor: plan.tint }]}>
              <Text style={styles.white}>{t('24 天')} · {t(plan.level)}</Text>
              <Text style={styles.choiceTitle}>{t(plan.title)}</Text>
            </View>
          </CoverPhoto>
        </Pressable>)}
      </View> : <View style={styles.landing}>
        <Pressable accessibilityRole="button" onPress={() => setDetail('overview')} style={styles.card}>
          <CoverPhoto source={featured.image} style={styles.hero}>
            <View style={[styles.cover, { backgroundColor: featured.tint }]}>
              <View style={styles.chip}><CalendarDays color="#fff" size={14}/>
                <Text style={styles.white}>{t('24 天')}</Text>
              </View>
              <Text style={styles.title}>{t(featured.title)}</Text>
            </View>
          </CoverPhoto>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => setDetail('overview')} style={styles.action}>
          <Text style={styles.label}>{t('概览')}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => setChoices(true)} style={styles.action}>
          <Text style={styles.label}>{t('创建新的计划')}</Text>
        </Pressable>
      </View>}
    </ScrollView>
    {detail && <PlanDetail plan={detail === 'overview' ? featured : detail} overview={detail === 'overview'}
      onBack={() => setDetail(undefined)} />}
  </View>
}

const stylesFor = themedStyles(palette => StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.page },
  landing: { paddingHorizontal: 16, paddingBottom: 20, gap: 12 },
  card: { borderRadius: 10, overflow: 'hidden', backgroundColor: '#232533' },
  cover: { flex: 1, justifyContent: 'flex-end', alignItems: 'flex-start', paddingHorizontal: 25, paddingBottom: 32, gap: 9 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#ffffff33', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 5 },
  title: { color: '#fff', fontSize: 27, lineHeight: 34, fontWeight: '800', letterSpacing: 1 },
  detailTitle: { fontSize: 34, lineHeight: 42, fontWeight: '900' },
  action: { backgroundColor: palette.card, minHeight: 60, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  label: { color: palette.text, fontSize: 16, fontWeight: '800' },
  choices: { padding: 10, gap: 10 },
  choice: { width: '100%', aspectRatio: 2.5 },
  caption: { flex: 1, justifyContent: 'center', paddingHorizontal: 22, gap: 9 },
  choiceTitle: { color: 'white', fontSize: 23, fontWeight: '800' },
  white: { color: '#fff', fontSize: 14, fontWeight: '500' },
  back: { position: 'absolute', left: 15, width: 42, height: 42, borderRadius: 21, backgroundColor: '#ffffff29', alignItems: 'center', justifyContent: 'center' },
  hero: { width: '100%', aspectRatio: 1 },
  raised: { paddingBottom: 100 },
  overview: { paddingHorizontal: 15, marginTop: -73, paddingBottom: 32, gap: 10 },
  panel: { backgroundColor: palette.card, borderRadius: 12 },
  metrics: { flexDirection: 'row', justifyContent: 'space-between', gap: 10, padding: 24, borderBottomWidth: 1, borderColor: palette.line },
  metric: { flexShrink: 1 },
  amount: { fontWeight: '800', fontSize: 20, color: palette.text },
  unit: { fontSize: 12, fontWeight: '500' },
  progress: { paddingHorizontal: 24, paddingBottom: 25, paddingTop: 12, gap: 10 },
  track: { height: 7, borderRadius: 4, backgroundColor: palette.subtle },
  day: { flexDirection: 'row', alignItems: 'center', minHeight: 80, paddingRight: 18 },
  date: { width: 80, textAlign: 'center', fontSize: 17, color: palette.text },
  slot: { flex: 1, gap: 4, borderLeftWidth: 1, borderColor: palette.line, paddingHorizontal: 16 },
  description: { padding: 22, gap: 18 },
  row: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  text: { color: palette.text, fontWeight: '600', fontSize: 15 },
  gray: { color: palette.muted, fontSize: 13, lineHeight: 20 },
  start: { backgroundColor: '#fc2535', marginHorizontal: 20, minHeight: 60, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
}))
