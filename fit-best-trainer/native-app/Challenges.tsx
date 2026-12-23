import { useState } from 'react'
import { Alert, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Rect, Stop, Text as SvgText } from 'react-native-svg'
import CalendarDays from 'lucide-react-native/icons/calendar-days'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import ArrowLeft from 'lucide-react-native/icons/arrow-left'
import Award from 'lucide-react-native/icons/award'
import Trophy from 'lucide-react-native/icons/trophy'
import Link2 from 'lucide-react-native/icons/link-2'
import { useTranslation } from 'react-i18next'
import { EXTERNAL_APPS } from '../src/mock/data'
import { useTrainingOverview } from '../src/hooks/useTrainingOverview'
import { currentUserId, isCloudAccount, isCloudAuthed } from '../src/utils/auth'
import { formatDuration } from '../src/utils/stats'
import { ShowHeader } from './ShowHeader'

type Props = { navigate: (action: 'profile' | 'goals' | 'health' | 'records') => void }
type EventApp = typeof EXTERNAL_APPS[number]
const eventColor = (app: EventApp) => app.id === 'hyrox' ? '#e03e34' : '#60a92c'

const finishes = {
  steel: ['#fff', '#abb1c0', '#73798c', '#eff6ff', '#656878'],
  graphite: ['#9297a5', '#4d515e', '#272730', '#0e0e17'],
  brass: ['#fff4a2', '#ffb314', '#eb7218', '#fff7a3', '#d27704'],
  mint: ['#baf876', '#5db609', '#179627', '#064522'],
  paper: ['#fff', '#f0f4f9', '#c8d3e1'],
} as const

function RaceTimer() {
  return <G transform="rotate(10 100 77)">
    <Rect x={94} y={11} width={12} height={20} rx={3} fill="url(#steel)" />
    <Rect x={85} y={5} width={30} height={13} rx={4} fill="url(#brass)" />
    <Rect x={42} y={23} width={22} height={15} rx={4} fill="url(#steel)" transform="rotate(-38 53 31)" />
    <Rect x={136} y={23} width={22} height={15} rx={4} fill="url(#steel)" transform="rotate(38 147 31)" />
    <Circle cx={100} cy={81} r={58} fill="#671428" />
    <Circle cx={100} cy={78} r={58} fill="url(#brass)" stroke="#ffce6c" strokeWidth={2} />
    <Circle cx={100} cy={78} r={49} stroke="#a24216" strokeWidth={3} fill="url(#graphite)" />
    {Array.from({ length: 12 }, (_, index) =>
      <Path key={index} d="M100 36v5" transform={`rotate(${index * 30} 100 78)`} stroke="#f8f8ff" strokeWidth={3}
        strokeLinecap="round" />)}
    <Path d="M100 78V45a33 33 0 0 1 27 52Z" fill="#ff5b32" />
    <Path d="M83 87 126 56" stroke="#fff" strokeWidth={5} strokeLinecap="round" />
    <Circle cx={100} cy={78} r={7} fill="url(#brass)" />
    <Path d="M59 72Q65 30 112 37Q78 46 59 72" fill="#fff" opacity={0.28} />
  </G>
}

function CoachCalendar() {
  return <G transform="rotate(-6 100 77)">
    <Path d="M49 35 28 117H158L144 30Z" fill="url(#mint)" stroke="#206c20" strokeWidth={4} />
    <Path d="M49 28H140L169 116H76Z" fill="#8591ab" stroke="#48516b" strokeWidth={4} />
    <Path d="M49 28H140L169 112H76Z" fill="url(#paper)" />
    <Path d="M53 36Q49 20 61 20H132Q147 20 151 52H58Z" fill="#aa1830" />
    <Path d="M51 31Q49 17 60 17H132Q145 17 151 48H56Z" fill="url(#paper)" />
    {[65, 96, 127].map(x => <G key={x}>
      <Circle cx={x} cy={33} r={5} fill="#4c566b" />
      <Path d={`M${x - 8} 16q0 -12 8 -7t0 24`} fill="none" stroke="url(#brass)" strokeWidth={7} strokeLinecap="round" />
    </G>)}
    <Path d="M86 76 107 92 132 63" stroke="#0d6329" fill="none" strokeWidth={14} strokeLinecap="round" strokeLinejoin="round" />
    <Path d="M86 73 107 89 132 60" stroke="url(#mint)" fill="none" strokeWidth={14} strokeLinecap="round" strokeLinejoin="round" />
  </G>
}

const wing = 'M92 151C58 165 38 154 26 143L37 141C23 139 15 131 12 123L26 124C9 115 6 108 6 92Q6 88 10 91L54 115Z'
const eight = 'M100 107C70 107 66 128 80 135C62 147 72 168 100 168S138 147 120 135C134 128 130 107 100 107ZM100 120C111 120 111 130 100 130S89 120 100 120ZM100 141C113 141 113 154 100 154S87 141 100 141Z'
const ai = 'M53 166L72 109H97L117 166H97L94 156H74L71 166ZM78 142H90L84 123ZM122 109H141V166H122Z'

function Emblem({ race }: { race: boolean }) {
  const mark = race ? eight : ai
  const word = race ? 'ROUNDS' : 'COACH'
  return <Svg width={190} height={190} viewBox="0 0 200 200" accessible={false}>
    <Defs>
      {Object.entries(finishes).map(([id, colors]) => <LinearGradient key={id} id={id} x1="15%" y1="0%" x2="72%" y2="100%">
        {colors.map((color, index) => <Stop key={index} offset={index / (colors.length - 1)} stopColor={color} />)}
      </LinearGradient>)}
      <RadialGradient id="shade" rx="50%" ry="50%" cx="50%" cy="50%">
        <Stop offset={0} stopColor="#181429" stopOpacity={0.6} />
        <Stop offset={1} stopColor="#181429" stopOpacity={0} />
      </RadialGradient>
    </Defs>
    <Ellipse cx={100} cy={146} rx={98} ry={48} fill="url(#shade)" />
    <Path d="M100 173Q45 161 30 90Q16 46 100 45Q184 46 170 90Q155 161 100 173Z"
      stroke="url(#graphite)" strokeWidth={9} fill={race ? '#bc1632' : '#2c8c1b'} />
    <Path d="M31 71Q30 44 100 43Q169 44 169 71" fill="none" stroke="url(#steel)" strokeWidth={2} />
    {race ? <RaceTimer /> : <CoachCalendar />}
    {[false, true].map(right => <G key={String(right)} transform={right ? 'translate(200 0) scale(-1 1)' : undefined}>
      <Path d={wing} fill="#111321" transform="translate(0 3)" />
      <Path d={wing} fill="url(#graphite)" stroke="url(#steel)" strokeWidth={1} />
      <Path d="M72 143 33 74 44 67 88 142" fill="url(#graphite)" />
      <Path d="M25 42 28 49 36 50 30 55 31 63 25 59 18 63 20 55 14 50 22 49Z" fill="url(#brass)" />
      <Path d="M26 80 43 69M30 86 47 75" stroke="url(#brass)" strokeWidth={6} strokeLinecap="round" />
      <Circle cx={37} cy={23} r={2.5} fill="#fff" />
      <Circle cx={24} cy={28} r={1.5} fill="#fff" />
    </G>)}
    <Path d={mark} fillRule="evenodd" fill="#12121e" stroke="#12121e" strokeWidth={3} transform="translate(0 2.5)" />
    <Path d={mark} fillRule="evenodd" fill="url(#graphite)" stroke="url(#steel)" strokeWidth={2.5} />
    <SvgText x={100} y={187} textAnchor="middle" fontSize={17} fontWeight="900" stroke="#e8efff" strokeWidth={3}>{word}</SvgText>
    <SvgText x={100} y={187} textAnchor="middle" fontSize={17} fontWeight="900" fill="#202331">{word}</SvgText>
  </Svg>
}

function ChallengeDetail({ app, onClose, onRecords }: { app: EventApp; onClose: () => void; onRecords: () => void }) {
  const { t } = useTranslation()
  const insets = useSafeAreaInsets()
  const overview = useTrainingOverview(currentUserId(), isCloudAccount() && !isCloudAuthed())
  const entries = overview.week.filter(session => session.app === app.id)
  const duration = entries.reduce((time, item) => time + item.durationSec, 0)
  const race = app.id === 'hyrox'
  const accent = { backgroundColor: eventColor(app) }
  const facts = [
    { Icon: CalendarDays, label: '本周训练', value: overview.loading ? t('正在加载…')
      : `${entries.length} ${t('次')} · ${formatDuration(duration)}` },
    { Icon: Award, label: '挑战类型', value: t(race ? '室内体能赛备赛' : '体能赛专项训练') },
    { Icon: Trophy, label: '训练方式', value: t(race ? '8 组模拟赛计时' : 'AI 教练定制计划') },
  ]

  async function openTraining(records = false) {
    try {
      // 两个赛事训练端都使用 HashRouter，记录页与各自的账号和训练历史关联。
      await Linking.openURL('https://cloud.thinkfiter.com' + app.href + (records ? '#/records' : ''))
    } catch {
      Alert.alert(t('无法打开训练链接，请稍后重试。'))
    }
  }

  return <Modal animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
    <View style={styles.page}>
      <ScrollView showsVerticalScrollIndicator={false} contentInsetAdjustmentBehavior="never">
        <View style={[detail.hero, accent, { paddingTop: insets.top + 8 }]}>
          <View style={detail.emblem}><Emblem race={race} /></View>
          <Pressable accessibilityRole="button" accessibilityLabel={t('返回')} onPress={onClose}
            style={[detail.back, { top: insets.top + 14 }]} hitSlop={4}>
            <ArrowLeft size={26} color="#fff" strokeWidth={2.4} />
          </Pressable>
          <Text accessibilityRole="header" style={detail.title}>{app.name} {t('挑战')}</Text>
          <Text style={detail.subtitle}>{t(app.subtitle)}</Text>
          <View style={detail.tag}>
            <CalendarDays color="#fff" size={14} />
            <Text style={detail.tagLabel}>{t(race ? '模拟赛计时' : 'AI 教练')}</Text>
          </View>
        </View>
        <View style={detail.content}>
          <View style={detail.heading}>
            <Text accessibilityRole="header" style={detail.section}>{t('挑战详情')}</Text>
            <Pressable style={detail.all} accessibilityRole="button" onPress={onRecords}>
              <Text style={detail.label}>{t('查看全部')}</Text><ChevronRight color="#999" size={16} />
            </Pressable>
          </View>
          <View style={detail.panel}>
            {facts.map(({ Icon, label, value }) => <View key={label} style={detail.row}>
              <View style={detail.icon}><Icon size={16} color="#17191b" /></View>
              <View style={[detail.fact, detail.divider]}>
                <Text style={detail.label}>{t(label)}</Text>
                <Text style={detail.value}>{value}</Text>
              </View>
            </View>)}
            <Pressable accessibilityRole="link" style={detail.row} onPress={() => void openTraining(true)}>
              <View style={detail.icon}><Link2 size={17} color="#17191b" /></View>
              <View style={detail.fact}>
                <Text style={detail.label}>{t('相关记录')}</Text>
                <Text style={detail.value}>{app.name} · {t('查看记录')}</Text>
              </View>
              <ChevronRight color="#999" size={17} />
            </Pressable>
          </View>
          {overview.failed && <Pressable accessibilityRole="button" onPress={overview.retry} style={detail.retry}>
            <Text style={detail.label}>{t('部分训练记录加载失败，已显示此设备可用的记录。')} {t('重试')}</Text>
          </Pressable>}
        </View>
      </ScrollView>
      <View style={[detail.footer, { paddingBottom: Math.max(30, insets.bottom + 8) }]}>
        <Pressable accessibilityRole="link" onPress={() => void openTraining()}
          style={({ pressed }) => [detail.start, accent, pressed && styles.pressed]}>
          <Text style={detail.startText}>{t('开始训练')}</Text>
        </Pressable>
      </View>
    </View>
  </Modal>
}

export default function Challenges({ navigate }: Props) {
  const { t } = useTranslation()
  const [selected, setSelected] = useState<EventApp>()
  return <View style={styles.page}>
    <ShowHeader title={t('挑战')} onProfile={() => navigate('profile')} />
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      {EXTERNAL_APPS.map(app => {
        const race = app.id === 'hyrox'
        return <View key={app.id}>
          <Text style={styles.section} accessibilityRole="header">{t(race ? '赛事训练' : '专项训练')}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={`${app.name} ${t('挑战')} · ${t('查看详情')}`}
            onPress={() => setSelected(app)}
            style={({ pressed }) => [styles.card, { backgroundColor: eventColor(app) }, pressed && styles.pressed]}>
            <View style={styles.tag}>
              <CalendarDays color="#fff" size={13} />
              <Text style={styles.category}>{t(race ? '模拟赛计时' : 'AI 教练')}</Text>
            </View>
            <Emblem race={race} />
            <Text style={styles.title}>{app.name} {t('挑战')}</Text>
            <Text style={styles.subtitle}>{t(app.subtitle)}</Text>
            <View style={styles.start}><Text style={styles.action}>{t('查看详情')}</Text></View>
          </Pressable>
        </View>
      })}
      <View>
        <Text style={styles.section} accessibilityRole="header">{t('本周目标')}</Text>
        <View style={styles.menu}>
          {([['goals', '设置目标'], ['health', '目标进度'], ['records', '训练记录']] as const).map(([action, label]) =>
            <Pressable key={action} accessibilityRole="button" onPress={() => navigate(action)} style={styles.item}>
              <Text style={styles.label}>{t(label)}</Text><ChevronRight color="#969696" size={17} />
            </Pressable>)}
        </View>
      </View>
    </ScrollView>
    {selected && <ChallengeDetail app={selected} onClose={() => setSelected(undefined)}
      onRecords={() => { setSelected(undefined); navigate('records') }} />}
  </View>
}

const detail = StyleSheet.create({
  hero: { paddingHorizontal: 27, paddingBottom: 30 },
  emblem: { alignSelf: 'center' },
  back: { position: 'absolute', left: 15, width: 40, height: 40, borderRadius: 20,
    alignItems: 'center', justifyContent: 'center', backgroundColor: '#ffffff22' },
  title: { color: '#fff', fontSize: 22, fontWeight: '800', lineHeight: 29, marginTop: 11 },
  subtitle: { color: '#ffffffce', fontSize: 15, lineHeight: 23 },
  tag: { flexDirection: 'row', gap: 6, alignSelf: 'flex-start', alignItems: 'center', paddingHorizontal: 7, marginTop: 12,
    minHeight: 30, backgroundColor: '#ffffff33', borderRadius: 5 },
  tagLabel: { fontSize: 14, fontWeight: '500', color: '#fff' },
  content: { paddingHorizontal: 15, paddingBottom: 16 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 64, paddingTop: 12 },
  section: { fontSize: 17, fontWeight: '800', color: '#111' },
  all: { minHeight: 44, flexDirection: 'row', alignItems: 'center' },
  panel: { backgroundColor: '#fff', borderRadius: 11, paddingHorizontal: 20, paddingBottom: 18 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  icon: { alignSelf: 'flex-start', marginTop: 16, height: 33, width: 33, borderRadius: 10, alignItems: 'center',
    justifyContent: 'center', backgroundColor: '#f4f4f4' },
  fact: { flex: 1, gap: 5, paddingTop: 15, paddingBottom: 12, minHeight: 82 },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#eaeaea' },
  label: { fontSize: 12, color: '#959595' },
  value: { fontWeight: '800', fontSize: 15, lineHeight: 22, color: '#080808' },
  retry: { paddingVertical: 14 },
  footer: { backgroundColor: '#fff', paddingTop: 18, paddingHorizontal: 20, boxShadow: '0 -3px 16px #00000009' },
  start: { borderRadius: 11, minHeight: 60, justifyContent: 'center', alignItems: 'center' },
  startText: { color: '#fff', fontSize: 16, fontWeight: '500' },
})

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#f8f8f8' },
  content: { paddingHorizontal: 15, paddingTop: 9, paddingBottom: 24, gap: 16 },
  section: { color: '#191b1d', fontWeight: '800', fontSize: 15, lineHeight: 22, marginBottom: 17 },
  card: { alignItems: 'center', borderRadius: 20, paddingTop: 38, paddingBottom: 38 },
  tag: { position: 'absolute', top: 15, left: 19, flexDirection: 'row', alignItems: 'center', gap: 5,
    borderRadius: 5, backgroundColor: '#ffffff33', minHeight: 23, paddingHorizontal: 10 },
  category: { color: '#fff', fontSize: 12, fontWeight: '500' },
  title: { color: '#fff', fontSize: 21, lineHeight: 28, fontWeight: '800', marginTop: 7, textAlign: 'center' },
  subtitle: { color: '#ffffffcc', fontSize: 15, lineHeight: 22, marginTop: 7, textAlign: 'center', paddingHorizontal: 12 },
  start: { marginTop: 26, minHeight: 36, minWidth: '64%', paddingHorizontal: 12, paddingVertical: 5,
    backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', borderRadius: 28 },
  pressed: { opacity: 0.8 },
  action: { color: '#070707', fontSize: 16, fontWeight: '700' },
  menu: { backgroundColor: '#fff', borderRadius: 16, paddingHorizontal: 16 },
  item: { minHeight: 54, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  label: { color: '#191b1d', fontSize: 15 },
})
