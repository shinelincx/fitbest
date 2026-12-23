import type { ReactNode } from 'react'
import { ImageBackground, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import Search from 'lucide-react-native/icons/search'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import Dumbbell from 'lucide-react-native/icons/dumbbell'
import Plus from 'lucide-react-native/icons/plus'
import X from 'lucide-react-native/icons/x'
import { detailStyles as ui } from './DetailUI'
import { weekdays, type Exercise } from './planModel'
import { exerciseCaption } from './planExerciseLabels'

export function PlanFooter({ label, onPress, disabled, error, accessory }: {
  label: string; onPress: () => void; disabled?: boolean; error?: string; accessory?: ReactNode
}) {
  return <View style={s.footer}>
    {!!error && <Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text>}
    <View style={ui.row}>
      {accessory}
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled}
        style={[ui.primary, s.grow, disabled && s.disabled]} onPress={onPress}>
        <Text style={ui.primaryText}>{label}</Text>
      </Pressable>
    </View>
  </View>
}

export function WeekDays({ checked, onChange, disabled }: {
  checked: number[]; onChange: (day: number) => void; disabled?: boolean
}) {
  const { t } = useTranslation()
  return <View style={s.days}>
    {[1, 2, 3, 4, 5, 6, 0].map(day => {
      const selected = checked.includes(day)
      return <Pressable key={day} accessibilityRole="checkbox" accessibilityLabel={t(weekdays[day])}
        accessibilityState={{ checked: selected }} disabled={disabled} onPress={() => onChange(day)} style={s.day}>
        <View style={[s.dot, selected && s.checked]}>
          <Text adjustsFontSizeToFit numberOfLines={1} style={[s.dayText, selected && s.white]}>{t(weekdays[day].slice(-1))}</Text>
        </View>
      </Pressable>
    })}
  </View>
}

export function PlanCover({ title, caption, index = 0, expanded }: {
  title: string; caption?: string; index?: number; expanded?: boolean
}) {
  const art = [require('./art/plan.jpg'), require('./art/course.jpg'), require('./art/coach.jpg'), require('./art/scenic.jpg')]
  return <ImageBackground style={[s.cover, expanded && s.full]} source={art[index % art.length]}>
    <View style={[s.coverBody, expanded && s.fullBody]}>
      {!!caption && <Text numberOfLines={2} style={s.caption}>{caption}</Text>}
      <Text style={[s.coverTitle, expanded && s.fullTitle]} numberOfLines={3}>{title}</Text>
    </View>
  </ImageBackground>
}

export function ExerciseSearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { t } = useTranslation()
  return <View style={s.search}>
    <Search size={19} color="#8a8f92" />
    <TextInput accessibilityLabel={t('搜索动作')} placeholder={t('搜索动作')} placeholderTextColor="#999"
      autoCorrect={false} returnKeyType="search" style={s.query} value={value} onChangeText={onChange} />
    {!!value && <Pressable accessibilityRole="button" accessibilityLabel={t('清空')} onPress={() => onChange('')} hitSlop={10}>
      <X size={18} color="#747679" />
    </Pressable>}
  </View>
}

export function ExerciseList({ items, limit, displayName, onMore, onPick, adding }: {
  items: Exercise[]; limit: number; displayName: (id: string) => string
  onMore: () => void; onPick: (item: Exercise) => void; adding?: boolean
}) {
  const { t, i18n } = useTranslation()
  if (!items.length) return <Text style={[ui.muted, s.empty]}>{t('未找到匹配动作')}</Text>
  return <View style={s.library}>
    {items.slice(0, limit).map((item, index) => {
      const caption = exerciseCaption(item, i18n.language)
      return <Pressable key={item.id} accessibilityRole="button" onPress={() => onPick(item)}
        style={[s.exercise, index > 0 && s.separator]}>
        <View style={[s.symbol, item.custom && s.personal]}><Dumbbell size={19} color={item.custom ? '#ff8733' : '#00b9ac'} /></View>
        <View style={s.grow}>
          <Text style={s.name}>{displayName(item.id)}</Text>
          {!!caption && <Text style={ui.muted} numberOfLines={1}>{caption}</Text>}
        </View>
        {adding ? <Plus size={21} color="#fb2637" /> : <ChevronRight size={18} color="#a6a6a6" />}
      </Pressable>
    })}
    {items.length > limit && <Pressable accessibilityRole="button" style={[ui.secondary, s.separator]} onPress={onMore}>
      <Text style={ui.secondaryText}>{t('加载更多')}</Text>
    </Pressable>}
  </View>
}

export function OrderBadge({ index }: { index: number }) {
  return <View style={s.badge}><Text style={s.badgeText}>{index + 1}</Text></View>
}

const s = StyleSheet.create({
  grow: { flex: 1 },
  footer: { gap: 9, paddingHorizontal: 15, paddingTop: 10, paddingBottom: 16, backgroundColor: '#fff',
    borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#eee' },
  disabled: { backgroundColor: '#d9dfe5' },
  days: { flexDirection: 'row', marginHorizontal: -4 },
  day: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  dot: { width: '86%', maxWidth: 40, aspectRatio: 1, justifyContent: 'center', alignItems: 'center', borderRadius: 40, backgroundColor: '#f5f5f5' },
  checked: { backgroundColor: '#fb2637' },
  dayText: { color: '#202224', fontSize: 14, fontWeight: '600' },
  white: { color: '#fff' },
  cover: { overflow: 'hidden', borderRadius: 13, backgroundColor: '#202127' },
  coverBody: { minHeight: 154, padding: 20, justifyContent: 'flex-end', gap: 7, backgroundColor: '#0004' },
  caption: { color: '#ffffffee', fontWeight: '500', fontSize: 13 },
  coverTitle: { color: '#fff', fontWeight: '800', fontSize: 22, lineHeight: 30 },
  full: { marginHorizontal: -15, borderRadius: 0 },
  fullBody: { width: '100%', aspectRatio: 1, paddingBottom: 52, backgroundColor: '#1f13324d' },
  fullTitle: { color: '#fff', fontSize: 34, fontWeight: '800', lineHeight: 44, letterSpacing: 1 },
  search: { flexDirection: 'row', paddingHorizontal: 13, gap: 8, alignItems: 'center', borderRadius: 14, backgroundColor: '#fff' },
  query: { flex: 1, minHeight: 46, color: '#101113', fontSize: 15 },
  library: { borderRadius: 14, backgroundColor: '#fff', paddingHorizontal: 15 },
  exercise: { paddingVertical: 12, minHeight: 66, flexDirection: 'row', alignItems: 'center', gap: 12 },
  separator: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#e7e7e7' },
  symbol: { width: 38, height: 38, borderRadius: 12, backgroundColor: '#e1f9f7', alignItems: 'center', justifyContent: 'center' },
  personal: { backgroundColor: '#fff1e7' },
  name: { color: '#16191c', fontSize: 15, fontWeight: '600', lineHeight: 22 },
  empty: { textAlign: 'center', paddingVertical: 50 },
  badge: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#ffedf0', justifyContent: 'center', alignItems: 'center' },
  badgeText: { color: '#fb2637', fontWeight: '700', fontSize: 13 },
})
