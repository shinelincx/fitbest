import { readImperial } from './workoutPreferences'
import { themedStyles, usePalette } from './appTheme'
import { useState } from 'react'
import { Image, Pressable, StyleSheet, Text, View } from 'react-native'
import Svg, { Circle, Defs, LinearGradient, Path, Stop, Text as SvgText } from 'react-native-svg'
import ChevronDown from 'lucide-react-native/icons/chevron-down'
import UserRound from 'lucide-react-native/icons/user-round'
import { useTranslation } from 'react-i18next'
import { MACHINE_MAP } from '../src/mock/data'
import type { MachineSession } from '../src/types'
import { getSessionUser } from '../src/utils/auth'
import { ServiceSheet } from './ServiceUI'
import { detailStylesFor } from './DetailUI'
import { distanceGoals } from './reportMilestones'

type Kind = 'days' | 'workouts' | 'distance'
type Collection = { title: string; kind: Kind; value: number; goals: readonly number[] }
function miles(km: number) {
  return (km / 1.609344).toFixed(2)
}

type Award = { kind: Kind; goal: number; achieved: boolean }

// Thresholds are local display milestones, not event registrations or server rewards.
const dayGoals = [1, 7, 30, 60, 100, 180, 365, 730]
const workoutGoals = [1, 10, 30, 50, 100, 200, 500, 1000]

export function Medal({ kind, goal, achieved }: Award) {
  const imperial = kind === 'distance' && readImperial()
  const amount = imperial ? miles(goal) : String(goal)
  const days = kind === 'days'
  const distance = kind === 'distance'
  const paint = !achieved ? ['#c5c5c5', '#9c9c9c'] : days ? ['#4486d3', '#24467b']
    : distance ? ['#ffad5b', '#e86a29'] : ['#17967e', '#008ca7']
  const trim = achieved ? '#ffd696' : '#e9e9e9'
  const ink = achieved ? '#ffe9c7' : '#efefef'
  const size = imperial ? Math.min(32, 95 / amount.length) : goal > 999 ? 23 : goal > 99 ? 30 : goal > 9 ? 43 : 49
  return <Svg width="100%" height="100%" viewBox="0 0 84 84">
    <Defs>
      <LinearGradient id="face" x1="0%" y1="0%" x2="100%" y2="100%">
        <Stop offset="0%" stopColor={paint[0]} />
        <Stop offset="100%" stopColor={paint[1]} />
      </LinearGradient>
    </Defs>
    {days ? <>
      <Path d="M34 4Q42 0 50 4L71 16Q78 20 78 29V54Q78 63 71 67L50 79Q42 84 34 79L13 67Q6 63 6 54V29Q6 20 13 16Z"
        fill="url(#face)" stroke={trim} strokeWidth={1.5} />
      <Path d="M48 3Q6 32 25 73L34 79Q42 84 50 79L56 76Q43 42 69 15Z"
        fill={achieved ? '#22517b' : '#aaa'} stroke={ink} strokeWidth={1.3} />
    </> : distance ? <>
      <Circle cx={42} cy={42} r={39} stroke={trim} strokeWidth={1.6} fill="url(#face)" />
      <Path d="M12 62Q45 49 72 62" fill="none" stroke={ink} strokeWidth={1.25} />
      <SvgText x={42} y={16} fontSize={8} fill={ink} textAnchor="middle">★  ★  ★</SvgText>
    </> : <>
      <Path d="M42 2C70 2 82 12 76 36Q60 81 42 82Q24 81 8 36C2 12 14 2 42 2Z"
        fill="url(#face)" stroke={trim} strokeWidth={1.5} />
      <Path d="M13 54Q57 62 76 34" stroke={ink} strokeWidth={1.4} fill="none" />
    </>}
    <SvgText x={42} y={distance ? 52 : days ? 56 : 47} fontSize={distance ? Math.min(size, 36) : size}
      fontWeight="bold" textAnchor="middle" fill={ink}>{amount}</SvgText>
    <SvgText x={42} y={distance ? 69 : 67} fontSize={7.5} fill={ink} fontWeight="bold" textAnchor="middle">
      {days ? 'DAYS' : distance ? (imperial ? 'MI' : 'KM') : 'DONE'}
    </SvgText>
  </Svg>
}

function Group({ group }: { group: Collection }) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(false)
  const [selected, setSelected] = useState<number>()
  const { title, kind, value, goals } = group
  const d = detailStylesFor(palette)
  const imperial = kind === 'distance' && readImperial()
  function label(goal: number) {
    if (kind === 'distance') return imperial ? miles(goal) + ' mi' : goal + ' km'
    if (kind === 'days') return t('{{count}}天', { count: goal })
    return goal === 1 ? t('首次运动') : t('{{count}}次运动', { count: goal })
  }
  const completed = goals.filter(goal => value >= goal).length
  return <View style={styles.group}>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded }} style={styles.groupTitle} onPress={() => setExpanded(!expanded)}>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.count}>{completed} / {goals.length}</Text>
      <ChevronDown size={16} color={palette.text} strokeWidth={2.5} style={expanded ? styles.up : undefined} />
    </Pressable>
    <View style={styles.grid}>
      {(expanded ? goals : goals.slice(0, 3)).map(goal => <Pressable key={goal} accessibilityRole="button"
        accessibilityLabel={label(goal) + ' · ' + t(value >= goal ? '已获得' : '未获得')} style={styles.tile} onPress={() => setSelected(goal)}>
        <View style={styles.medal}><Medal kind={kind} goal={goal} achieved={value >= goal} /></View>
        <Text numberOfLines={1} adjustsFontSizeToFit style={styles.caption}>{label(goal)}</Text>
        <View style={styles.progress}>{value < goal && <View style={styles.track}>
          <View style={[styles.bar, { width: `${value / goal * 100}%` }]} />
        </View>}</View>
      </Pressable>)}
    </View>
    {selected !== undefined && <ServiceSheet dark={palette.dark} title={title} onClose={() => setSelected(undefined)}>
      <View style={[d.card, styles.detail]}>
        <View style={styles.large}><Medal kind={kind} goal={selected} achieved={value >= selected} /></View>
        <Text style={d.section}>{label(selected)} · {t(value >= selected ? '已获得' : '未获得')}</Text>
        <Text style={d.muted}>{t('累计')} {imperial ? miles(value) : kind === 'distance' ? Math.floor(value * 100) / 100 : value} / {imperial ? miles(selected) : selected} {imperial ? 'mi' : kind === 'distance' ? 'km' : t(kind === 'days' ? '天' : '次')}</Text>
      </View>
    </ServiceSheet>}
  </View>
}

export default function ProfileAwards({ days, count, sessions }: {
  days: number; count: number; sessions: readonly MachineSession[]
}) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  const user = getSessionUser()
  const distances = new Map<MachineSession['machine'], number>([['treadmill', 0]])
  for (const session of sessions) {
    if (!Number.isFinite(session.distanceM) || session.distanceM <= 0) continue
    distances.set(session.machine, (distances.get(session.machine) ?? 0) + session.distanceM)
  }
  return <>
    <View style={styles.identity}>
      {user?.avatar ? <Image source={{ uri: user.avatar }} style={styles.avatar} accessibilityLabel={t('头像')} />
        : <View style={styles.avatar}><UserRound size={55} color="#24b7b7" strokeWidth={2.1} /></View>}
      <Text style={styles.nickname} numberOfLines={1}>{user?.nickname || '—'}</Text>
    </View>
    <Group group={{ title: t('运动天数'), kind: 'days', value: days, goals: dayGoals }} />
    <Group group={{ title: t('运动次数'), kind: 'workouts', value: count, goals: workoutGoals }} />
    {[...distances].map(([machine, meters]) => <Group key={machine} group={{
      title: t(machine === 'treadmill' ? '跑步机/走步机' : MACHINE_MAP[machine]?.name ?? machine),
      kind: 'distance', value: meters / 1000, goals: distanceGoals,
    }} />)}
  </>
}

const stylesFor = themedStyles(palette => StyleSheet.create({
  identity: { alignItems: 'center', paddingTop: 30, paddingBottom: 20, gap: 19 },
  avatar: { width: 98, height: 98, borderRadius: 49, alignItems: 'center', justifyContent: 'center', backgroundColor: '#cef6f7' },
  nickname: { fontSize: 16, color: palette.text, lineHeight: 21 },
  group: { backgroundColor: palette.card, borderRadius: 11, overflow: 'hidden' },
  groupTitle: { flexDirection: 'row', paddingHorizontal: 11, alignItems: 'center', minHeight: 48, gap: 12, borderBottomColor: palette.line, borderBottomWidth: 1 },
  title: { fontSize: 14, color: palette.text, flexShrink: 1, fontWeight: '500' },
  count: { fontSize: 14, color: palette.text, flex: 1, fontWeight: '500' },
  up: { transform: [{ rotate: '180deg' }] },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingVertical: 19, rowGap: 21 },
  tile: { width: '33.333%', alignItems: 'center', paddingHorizontal: 4, gap: 9 },
  medal: { width: '79%', maxWidth: 82, aspectRatio: 1 },
  caption: { fontSize: 14, fontWeight: '500', color: palette.text, lineHeight: 20 },
  progress: { height: 4, width: '60%' },
  track: { flex: 1, backgroundColor: palette.subtle, borderRadius: 2, overflow: 'hidden' },
  bar: { height: 4, borderRadius: 2, backgroundColor: '#fb2637' },
  detail: { alignItems: 'center', paddingVertical: 26 },
  large: { width: 130, height: 130 },
}))
