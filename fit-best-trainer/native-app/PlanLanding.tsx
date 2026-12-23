import { useTranslation } from 'react-i18next'
import { Image, ImageBackground, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import UserRound from 'lucide-react-native/icons/user-round'
import { DetailHeader, detailStyles as ui } from './DetailUI'
import CalendarDays from 'lucide-react-native/icons/calendar-days'
import { isoOf, startOfWeek, weekStartOf } from '../src/openfit/upstream/frontend/src/lib/format.js'
import { workoutDuration } from '../src/openfit/upstream/frontend/src/lib/history.js'
import { programmeStatus } from '../src/openfit/upstream/frontend/src/lib/programmes.js'
import type { Routine, Schedule, Session, Workout } from './planModel'
import { ShowHeader } from './ShowHeader'

type Props = {
  state: Schedule
  drafts: ReadonlyMap<string, Session>
  loading: boolean
  syncError: string
  pending?: boolean
  onRefresh: () => void
  onProfile: () => void
  onOverview: () => void
  onCreate: () => void
  onOfficial: () => void
  onProgramme: () => void
  onRoutine: (routine: Routine) => void
}

export default function PlanLanding({ state, drafts, loading, syncError, pending, onRefresh,
  onProfile, onOverview, onCreate, onOfficial, onProgramme, onRoutine }: Props) {
  const { t } = useTranslation()
  const programme = programmeStatus(state)
  const draft = state.routines?.find(item => drafts.has(item.id))
  const routine = draft ?? state.routines?.at(-1)
  let title = t('官方训练计划')
  let caption = t('选择计划')
  let open = onOfficial

  if (programme && !draft) {
    // OpenFit counts the calendar week containing the start as week one.
    const end = startOfWeek(programme.run.startedOn, weekStartOf(state))
    end.setDate(end.getDate() + programme.weeks * 7 - 1)
    title = programme.programme.name
    caption = programme.paused ? t('已暂停') : t('结束于 {{date}}', { date: isoOf(end).replaceAll('-', '.') })
    open = onProgramme
  } else if (routine) {
    title = routine.name
    caption = draft ? t('继续训练') : t('我的计划')
    open = () => onRoutine(routine)
  }

  return <ScrollView contentContainerStyle={styles.page}
    refreshControl={<RefreshControl refreshing={loading} onRefresh={onRefresh} />}>
    <ShowHeader title={t('计划')} onProfile={onProfile} />
    <View style={styles.content}>
      <Pressable accessibilityRole="button" onPress={open} style={styles.cover}>
        <ImageBackground source={require('./art/plan.jpg')} resizeMode="cover" style={styles.image}>
          <View style={styles.badge}>
            <CalendarDays size={14} strokeWidth={2.7} color="#fff" />
            <Text style={styles.caption} numberOfLines={1}>{caption}</Text>
          </View>
          <Text style={styles.title} numberOfLines={2}>{title}</Text>
        </ImageBackground>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={onOverview} style={styles.action}>
        <Text style={styles.label}>{t('概览')}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={onCreate} style={styles.action}>
        <Text style={styles.label}>{t('创建新的计划')}</Text>
      </Pressable>
      {!!(syncError || pending) && <Text accessibilityLiveRegion="polite" style={styles.status}>
        {syncError || t('已存本机，等待同步。可下拉重试。')}
      </Text>}
    </View>
  </ScrollView>
}

type Options = {
  onBack: () => void
  onProfile: () => void
  onCreate: () => void
  onOfficial: () => void
  onProgramme: () => void
  onImport: () => void
}

export function PlanChoices({ onBack, onProfile, onCreate, onOfficial, onProgramme, onImport }: Options) {
  const { t } = useTranslation()
  const choices = [
    { title: t('自定义计划'), subtitle: t('选择动作和训练日'), image: require('./art/course.jpg'), onPress: onCreate },
    { title: t('官方训练计划'), subtitle: t('浏览训练模板'), image: require('./art/plan.jpg'), onPress: onOfficial },
    { title: t('多周计划'), subtitle: t('每周排程 · 循环排程'), image: require('./art/coach.jpg'), onPress: onProgramme },
    { title: t('导入计划'), subtitle: t('从文件导入'), image: require('./art/scenic.jpg'), onPress: onImport },
  ]
  return <View style={ui.screen}>
    <DetailHeader title={t('创建新的计划')} onBack={onBack} right={
      <Pressable accessibilityRole="button" accessibilityLabel={t('我的')} onPress={onProfile} style={styles.profile}>
        <UserRound size={20} color="#00bdbd" />
      </Pressable>
    } />
    <ScrollView contentContainerStyle={styles.choices}>
      {choices.map(item => <Pressable key={item.title} accessibilityRole="button" onPress={item.onPress} style={styles.choice}>
        <ImageBackground source={item.image} resizeMode="cover" style={styles.choiceImage}>
          <Text style={styles.subtitle}>{item.subtitle}</Text>
          <Text style={styles.choiceTitle}>{item.title}</Text>
        </ImageBackground>
      </Pressable>)}
    </ScrollView>
  </View>
}

type SavedWorkout = Workout & { routineIds?: string[]; routineId?: string }

export function PlanOverview({ workouts, routines = [], onHistory }: {
  workouts: SavedWorkout[]; routines?: Routine[]; onHistory: () => void
}) {
  const { t } = useTranslation()
  const seconds = Math.floor(workouts.reduce((total, workout) => total + workoutDuration(workout), 0) / 1000)
  const duration = [Math.floor(seconds / 3600), String(Math.floor(seconds / 60) % 60).padStart(2, '0'),
    String(seconds % 60).padStart(2, '0')].join(':')
  const days = new Set(workouts.map(item => item.d).filter(Boolean)).size
  const ids = new Set(workouts.flatMap(item => item.routineIds ?? [item.routineId]))
  const used = routines.filter(item => ids.has(item.id)).length
  return <View style={styles.overview}>
    <View style={styles.hero}>
      <Image source={require('./art/plan.jpg')} resizeMode="cover" style={styles.heroImage} />
      <View style={styles.heroText}>
        <Text style={styles.title}>{t('训练概览')}</Text>
        {!!workouts.length && <Text style={styles.subtitle}>
          {[...new Set([workouts.at(-1)?.d, workouts[0].d])].filter(Boolean).join(' – ').replaceAll('-', '.')}
        </Text>}
      </View>
    </View>
    <Pressable accessibilityRole="button" accessibilityLabel={t('计划训练记录')} onPress={onHistory} style={styles.summary}>
      <View style={styles.metrics}>
        {[[t('时长'), duration], [t('运动天数'), days], [t('运动次数'), workouts.length]].map(([name, value]) =>
          <View key={name}><Text style={styles.amount}>{value}</Text><Text style={styles.metric}>{name}</Text></View>)}
      </View>
      <View style={styles.progress}>
        {routines.length
          ? <Text style={styles.metric}><Text style={styles.amount}>{used} </Text>/ {routines.length} {t('已训练的计划')}</Text>
          : <Text style={styles.metric}>{t('暂无计划')}</Text>}
        <View style={styles.track}>
          <View style={[styles.fill, { width: routines.length ? `${used / routines.length * 100}%` : 0 }]} />
        </View>
      </View>
    </Pressable>
  </View>
}

const styles = StyleSheet.create({
  page: { paddingBottom: 32 },
  content: { paddingHorizontal: 16, gap: 12 },
  cover: { width: '100%', aspectRatio: 1124 / 1130, borderRadius: 10, overflow: 'hidden', marginBottom: 13, backgroundColor: '#22202c' },
  image: { flex: 1, justifyContent: 'flex-end', alignItems: 'flex-start', paddingHorizontal: 26, paddingBottom: 32, gap: 4 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 10, minHeight: 34, borderRadius: 5, maxWidth: '100%' },
  caption: { flexShrink: 1, fontSize: 12, color: '#fff', fontWeight: '500', includeFontPadding: false },
  title: { fontSize: 27, lineHeight: 32, fontWeight: '800', color: '#fff', letterSpacing: 1, includeFontPadding: false,
    textShadowColor: '#0008', textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 } },
  action: { backgroundColor: '#fff', minHeight: 60, borderRadius: 10, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 16 },
  label: { color: '#000', fontSize: 16, fontWeight: '800', textAlign: 'center', includeFontPadding: false },
  status: { color: '#6b7280', textAlign: 'center', fontSize: 13 },
  choices: { padding: 10, gap: 10 },
  choice: { width: '100%', aspectRatio: 2.5, borderRadius: 10, overflow: 'hidden', backgroundColor: '#22202c' },
  choiceImage: { flex: 1, justifyContent: 'center', alignItems: 'flex-start', paddingHorizontal: 22, gap: 9 },
  subtitle: { color: '#fff', fontSize: 14, fontWeight: '500', textShadowRadius: 4, textShadowColor: '#000' },
  choiceTitle: { color: '#fff', fontSize: 23, fontWeight: '800', letterSpacing: 1, textShadowRadius: 4, textShadowColor: '#000' },
  profile: { width: 38, height: 38, justifyContent: 'center', alignItems: 'center', borderRadius: 19, backgroundColor: '#cef6f6' },
  overview: { marginHorizontal: -15 },
  hero: { width: '100%', aspectRatio: 1.4, justifyContent: 'flex-end', backgroundColor: '#22202c' },
  heroImage: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' },
  heroText: { paddingHorizontal: 20, paddingBottom: 100, gap: 12 },
  summary: { marginHorizontal: 15, marginTop: -73, borderRadius: 12, backgroundColor: '#fff' },
  metrics: { padding: 24, flexDirection: 'row', justifyContent: 'space-between', borderBottomWidth: 1, borderColor: '#f1f1f1' },
  amount: { color: '#000', fontSize: 20, fontWeight: '800' },
  metric: { marginTop: 2, color: '#878787', fontSize: 13 },
  progress: { paddingHorizontal: 24, paddingTop: 10, paddingBottom: 22, gap: 8 },
  track: { height: 7, backgroundColor: '#f1f1f1', borderRadius: 4, overflow: 'hidden' },
  fill: { height: 7, backgroundColor: '#00bdb9', borderRadius: 4 },
})
