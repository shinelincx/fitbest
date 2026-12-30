import { themedStyles, usePalette } from './appTheme'
import { useRef, useState, type ComponentRef } from 'react'
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import ArrowLeft from 'lucide-react-native/icons/arrow-left'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import Svg, { Circle, Path, Rect } from 'react-native-svg'
import ScanLine from 'lucide-react-native/icons/scan-line'
import Settings from 'lucide-react-native/icons/settings'
import Target from 'lucide-react-native/icons/target'
import { useTranslation } from 'react-i18next'
import { getSessionUser, isCloudAuthed } from '../src/utils/auth'
import { useSportOverview } from './useSportOverview'
import ProfilePreview, { type ProfilePage } from './ProfilePreview'

export type ProfileSection = 'records' | 'goals' | 'devices' | 'heart' | 'settings' | 'myPlans' | 'scan'

type MenuItem = {
  label: string
  Icon: React.ComponentType<BadgeProps>
  color: string
} & ({ screen: ProfileSection } | { preview: ProfilePage } | { disabled: true })

const groups: MenuItem[][] = [
  [
    { screen: 'records', label: '运动记录', Icon: Runner, color: '#ffb500' },
    { preview: 'ranking', label: '排行榜', Icon: Columns, color: '#00cdb3' },
    { screen: 'goals', label: '每日目标', Icon: Target, color: '#29d56a' },
    { preview: 'awards', label: '我的成就', Icon: Award, color: '#45a9ff' },
    { preview: 'report', label: '运动报告', Icon: Report, color: '#7c80ff' },
    { screen: 'myPlans', label: '我的计划', Icon: PlanBook, color: '#29d56a' },
    { screen: 'devices', label: '我的设备', Icon: Columns, color: '#00cdb3' },
  ],
  [
    { screen: 'heart', label: '心率设备', Icon: WatchFace, color: '#00cdb3' },
    { preview: 'sync', label: '数据同步', Icon: Sync, color: '#29d56a' },
  ],
  [
    { preview: 'feedback', label: '问题反馈', Icon: Feedback, color: '#49a8ff' },
    { preview: 'help', label: '使用帮助', Icon: Help, color: '#ff665e' },
    { preview: 'about', label: '关于我们', Icon: FitBestIcon, color: 'transparent' },
    { disabled: true, label: '给我们好评', Icon: Star, color: '#7c80ff' },
  ],
]

function Feedback({ size, color }: BadgeProps) {
  return <Svg width={size} height={size} viewBox="0 0 24 24">
    <Path fill={color} fillRule="evenodd" d="M12 2a9.5 9.5 0 1 1 0 19h-1l-5 2 1-3.5A9.5 9.5 0 0 1 12 2ZM6 11.5a1.3 1.3 0 1 0 2.6 0 1.3 1.3 0 0 0-2.6 0Zm4.7 0a1.3 1.3 0 1 0 2.6 0 1.3 1.3 0 0 0-2.6 0Zm4.7 0a1.3 1.3 0 1 0 2.6 0 1.3 1.3 0 0 0-2.6 0Z"/>
  </Svg>
}

function Help({ size, color }: BadgeProps) {
  return <Svg width={size} height={size} viewBox="0 0 24 24">
    <Path d="M7.7 7.2C8 1.9 16.9 2.1 16.7 7.2 16.5 11 12 10.2 12 14" stroke={color} strokeWidth={3.7} fill="none" strokeLinecap="round"/>
    <Circle cx={12} cy={19.5} r={2.2} fill={color}/>
  </Svg>
}

function FitBestIcon() {
  const styles = stylesFor(usePalette())
  return <Image source={require('./art/fitbest-about.png')} style={styles.badge} accessible={false} fadeDuration={0}/>
}

function Star({ size, color }: BadgeProps) {
  return <Svg width={size} height={size} viewBox="0 0 24 24">
    <Path fill={color} stroke={color} strokeWidth={2.5} strokeLinejoin="round" d="M12 3l3.1 5.8 6.3 1-4.5 4.6 1 6.2-5.9-3-5.9 3 1-6.2-4.5-4.6 6.3-1Z"/>
  </Svg>
}

function Report({ size, color }: BadgeProps) {
  return <Svg width={size} height={size} viewBox="0 0 24 24">
    <Path d="M3 5v12q0 2 2 2h16M7 12c5 4 10 3 13-7"
      stroke={color} strokeWidth={2.4} strokeLinecap="round" fill="none" />
  </Svg>
}

function Sync({ size, color }: BadgeProps) {
  return <Svg width={size} height={size} viewBox="0 0 24 24">
    <Path d="M11 6H8a6 6 0 0 0 0 12h1m6-12h1a6 6 0 0 1 0 12h-1M13 8a5 5 0 0 0 0 8M11 8a5 5 0 0 1 0 8"
      stroke={color} strokeWidth={2.2} strokeLinecap="round" fill="none" />
  </Svg>
}

type BadgeProps = { size: number; color: string; strokeWidth: number }

function Columns({ size, color }: BadgeProps) {
  return <Svg width={size} height={size} viewBox="0 0 24 24">
    {[10, 4, 8].map((y, i) => <Rect key={y} x={3 + i * 7} y={y} width={5} height={20 - y} rx={1} fill={color}/>)}
  </Svg>
}

function Award({ size, color }: BadgeProps) {
  return <Svg width={size} height={size} viewBox="0 0 24 24">
    <Path d="M2 1h7l4 7H6Zm13 0h7l-4 7h-6Z" fill={color}/>
    <Path fillRule="evenodd" fill={color} d="M12 9a7 7 0 1 1 0 14 7 7 0 0 1 0-14Zm0 3.2 1.1 2.4 2.7.3-2 1.9.6 2.7-2.4-1.4-2.4 1.4.6-2.7-2-1.9 2.7-.3Z"/>
  </Svg>
}

function PlanBook({ size, color }: BadgeProps) {
  return <Svg width={size} height={size} viewBox="0 0 24 24">
    <Path fillRule="evenodd" fill={color} d="M6 2h12q2 0 2 2v16q0 2-2 2H6q-2 0-2-2V4q0-2 2-2Zm1 6v2h10V8Zm0 5v2h6v-2Z"/>
  </Svg>
}

function WatchFace({ size, color }: BadgeProps) {
  return <Svg width={size} height={size} viewBox="0 0 24 24">
    <Path fill={color} d="M8 1h8l1 5H7Zm-1 17h10l-1 5H8Z"/>
    <Circle cx={12} cy={12} r={7.2} fill="none" stroke={color} strokeWidth={2}/>
    <Circle cx={12} cy={12} r={5.2} fill={color}/>
  </Svg>
}

function Runner({ size, color, strokeWidth }: BadgeProps) {
  return <Svg width={size} height={size} viewBox="0 0 24 24">
    <Circle cx={14} cy={3} r={2.55} fill={color} />
    <Path d="M5 12l3-5 5 1 3 4 5-1 M13 8l-3 7 5 1 2 6 M9 13l-3 6-5-2"
      stroke={color} strokeWidth={strokeWidth} fill="none" strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
}

export default function Profile({ onClose, navigate, readScrollTop, onScrollTop }: {
  onClose: () => void; navigate: (screen: ProfileSection) => void
  readScrollTop: () => number; onScrollTop: (offset: number) => void
}) {
  const { t } = useTranslation()
  const palette = usePalette()
  const styles = stylesFor(palette)
  const user = isCloudAuthed() ? getSessionUser() : null
  const [preview, setPreview] = useState<ProfilePage>()
  const overview = useSportOverview(user?.id ?? null, false, !!user)
  const days = new Set(overview.counted.map(item => new Date(item.date).toDateString())).size
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null)
  const [scrollTop] = useState(readScrollTop)
  const restored = useRef(scrollTop === 0)

  const retry = overview.failed && <Pressable accessibilityRole="button" style={styles.note} onPress={overview.retry}>
    <Text style={styles.muted}>{t('部分训练记录加载失败，已显示此设备可用的记录。')} {t('重试')}</Text>
  </Pressable>

  return <View style={styles.page}>
    <View style={styles.header}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('返回')} style={styles.icon}
        onPress={onClose}>
        <ArrowLeft size={26} color={palette.text} strokeWidth={2.4} />
      </Pressable>
      <Text numberOfLines={1} accessibilityRole="header" style={styles.title}>
        {t('我的')}
      </Text>
      <View style={styles.row}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('扫码')} style={styles.icon} onPress={() => navigate('scan')}>
          <ScanLine size={23} color={palette.text} strokeWidth={1.7} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={t('设置')} style={styles.icon} onPress={() => navigate('settings')}>
          <Settings size={23} color={palette.text} strokeWidth={1.7} />
        </Pressable>
      </View>
    </View>
    <ScrollView ref={scroller} contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false} scrollEventThrottle={32}
      onScroll={event => { if (restored.current) onScrollTop(event.nativeEvent.contentOffset.y) }}
      onContentSizeChange={() => {
        if (restored.current) return
        restored.current = true
        scroller.current?.scrollTo({ y: scrollTop, animated: false })
      }}>
      <Pressable style={styles.identity} accessibilityRole="button" onPress={() => setPreview('identity')}>
        <View>
          {user?.avatar ? <Image source={{ uri: user.avatar }} style={styles.avatar} accessibilityLabel={t('头像')} />
            : <View style={styles.avatar}>
              <Svg width={28} height={28} viewBox="0 0 28 28" fill="none" stroke="#20b6ba" strokeWidth={2.2}>
                <Circle cx={14} cy={9} r={5.8}/>
                <Path d="M14 15c-5 0-9 2.8-10.6 6.3-.9 1.8.1 3.2 2.3 3.2h16.6c2.2 0 3.2-1.4 2.3-3.2C23 17.8 19 15 14 15Z"/>
              </Svg>
            </View>}
          <View style={styles.edit}>
            <Svg width={11} height={11} viewBox="0 0 12 12">
              <Path d="M2 4h8L8 2m2 6H2l2 2" stroke="#15171b" strokeWidth={1.3} fill="none" strokeLinecap="round" />
            </Svg>
          </View>
        </View>
        <Text numberOfLines={1} style={styles.name}>{user?.nickname || '—'}</Text>
        <ChevronRight size={19} color={palette.text} />
      </Pressable>
      <View style={styles.totals}>
        {[{ label: '运动天数', value: days }, { label: '运动次数', value: overview.counted.length }].map(({ label, value }) =>
          <Pressable key={label} accessibilityRole="button" style={styles.metric} onPress={() => navigate('records')}>
            <Text style={styles.number} adjustsFontSizeToFit numberOfLines={1}>{overview.loading || (overview.failed && !value) ? '—' : value}</Text>
            <Text style={styles.muted}>{t(label)}</Text>
          </Pressable>)}
      </View>
      {retry}
      {groups.map(group => <View key={group[0].label} style={styles.menu}>
        {group.map((item, index) =>
          <Pressable key={item.label} accessibilityRole="button" accessibilityLabel={t(item.label)}
            style={({ pressed }) => [styles.menuRow, index > 0 && styles.border, pressed && styles.pressed]}
            disabled={'disabled' in item}
            onPress={'disabled' in item ? undefined : () => 'screen' in item ? navigate(item.screen) : setPreview(item.preview)}>
            <View style={[styles.badge, { backgroundColor: item.color }]}><item.Icon size={18} color="white" strokeWidth={2.5} /></View>
            <Text style={styles.menuLabel}>{t(item.label)}</Text>
            <ChevronRight size={18} strokeWidth={1.9} color={palette.muted} style={styles.chevron}/>
          </Pressable>)}
      </View>)}
    </ScrollView>
    {preview && <ProfilePreview page={preview} overview={overview} days={days} onClose={() => setPreview(undefined)}/>}
  </View>
}

const stylesFor = themedStyles(palette => StyleSheet.create({
  page: { flex: 1, backgroundColor: palette.page },
  header: { height: 56, paddingLeft: 6, paddingRight: 10, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  icon: { width: 42, height: 46, alignItems: 'center', justifyContent: 'center' },
  title: { position: 'absolute', left: 73, right: 97, textAlign: 'center', fontSize: 18, color: palette.text, fontWeight: '500' },
  content: { paddingTop: 28, paddingHorizontal: 15, paddingBottom: 30 },
  identity: { flexDirection: 'row', alignItems: 'center', paddingLeft: 6, marginRight: -3, minHeight: 98, gap: 15 },
  avatar: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: '#cef6f7' },
  edit: { position: 'absolute', bottom: 0, right: 0, width: 19, height: 19, backgroundColor: '#fff', elevation: 2, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  name: { flex: 1, fontSize: 20, color: palette.text, fontWeight: '500' },
  totals: { flexDirection: 'row', gap: 12, marginBottom: 15 },
  metric: { flex: 1, backgroundColor: palette.card, minHeight: 97, padding: 10, borderRadius: 11, gap: 11, alignItems: 'center', justifyContent: 'center' },
  number: { color: palette.text, fontSize: 31, lineHeight: 39, fontWeight: '800', fontVariant: ['tabular-nums'] },
  muted: { color: palette.muted, fontSize: 12 },
  note: { padding: 12, minHeight: 44 },
  menu: { backgroundColor: palette.card, borderRadius: 13, paddingHorizontal: 14, marginTop: 15 },
  menuRow: { flexDirection: 'row', alignItems: 'center', minHeight: 60, gap: 11 },
  border: { borderTopColor: palette.line, borderTopWidth: 1 },
  badge: { width: 29, height: 29, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  menuLabel: { flex: 1, fontSize: 15, color: palette.text, fontWeight: '500' },
  chevron: { marginRight: -3 },
  pressed: { opacity: .55 },
}))
