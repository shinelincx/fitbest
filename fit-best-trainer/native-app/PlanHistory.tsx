import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import Dumbbell from 'lucide-react-native/icons/dumbbell'
import Check from 'lucide-react-native/icons/check'
import { isWarmupRow } from '../src/openfit/upstream/frontend/src/lib/workout-model.js'
import { sessionVolume, setsDoneActive, workoutDuration } from '../src/openfit/upstream/frontend/src/lib/history.js'
import type { Schedule, Values, Workout } from './planModel'
import { detailStyles as ui } from './DetailUI'
import { OrderBadge } from './PlanUI'

function line(row: Values, unit: string) {
  const load = (row.w ?? 0) + ' ' + unit
  if (row.min != null) return row.min + ' 分钟' + (row.speed ? ' · ' + row.speed + ' km/h' : '')
  if (row.sec != null) return row.sec + ' 秒' + (row.w ? ' · ' + load : '')
  return load + ' × ' + (row.r ?? 0)
}

type Summary = { workout: Workout; state: Schedule }

function Metrics({ workout, state }: Summary) {
  const { t } = useTranslation()
  const seconds = Math.floor(workoutDuration(workout) / 1000)
  const duration = [Math.floor(seconds / 3600), String(Math.floor(seconds / 60) % 60).padStart(2, '0'),
    String(seconds % 60).padStart(2, '0')].join(':')
  const stats = [
    [t('组数'), setsDoneActive(workout)],
    [t('时间'), duration],
    [t('训练量') + ' (' + (state.unit ?? 'kg') + ')', Math.round(sessionVolume(workout, state) * 10) / 10],
  ]
  return <View style={s.metrics}>
    {stats.map(([label, value], index) => <View key={label} style={[s.cell, index > 0 && s.divider]}>
      <Text style={s.value} adjustsFontSizeToFit numberOfLines={1}>{value}</Text>
      <Text style={s.legend}>{label}</Text>
    </View>)}
  </View>
}

export function PlanHistoryItem({ workout, state, onOpen }: Summary & { onOpen: () => void }) {
  const { t } = useTranslation()
  return <Pressable accessibilityRole="button" onPress={onOpen} style={ui.card}>
    <View style={ui.row}>
      <View style={s.icon}><Dumbbell size={18} color="#fff" /></View>
      <Text numberOfLines={2} style={s.name}>{workout.name || t('训练记录')}</Text>
      <Text style={s.legend}>{workout.d?.replaceAll('-', '.')}</Text>
    </View>
    <Metrics workout={workout} state={state} />
  </Pressable>
}

export function PlanHistory({ workout, state, displayName }: Summary & { displayName: (id: string) => string }) {
  const { t } = useTranslation()
  const unit = state.unit ?? 'kg'
  return <>
    <View style={ui.card}>
      <View style={ui.row}>
        <View style={s.summary}>
          <Text style={s.title}>{workout.name || t('训练记录')}</Text>
          <Text style={ui.muted}>{workout.d?.replaceAll('-', '.')}</Text>
        </View>
        <View style={s.medal}><Dumbbell size={25} color="#00b7b3" /></View>
      </View>
      <Metrics workout={workout} state={state} />
      {!!workout.note && <Text style={s.note}>{workout.note}</Text>}
    </View>
    {workout.entries.map((entry, index) => <View key={index} style={ui.card}>
      <View style={ui.row}>
        <OrderBadge index={index} />
        <Text style={[ui.section, s.grow]}>{displayName(entry.id)}{entry.sg ? ' · ' + t('超级组') : ''}</Text>
      </View>
      {entry.sets?.map((set, order) => {
        const details = set.sides ? (['L', 'R'] as const).filter(side => set.sides?.[side]?.done)
          .map(side => t(side === 'L' ? '左' : '右') + ' ' + line(set.sides![side], unit)).join(' / ')
          : set.done ? line(set, unit) : ''
        return details ? <View key={order} style={s.set}>
          <Text style={ui.muted}>{isWarmupRow(set) ? t('热身') : t('第 {{num}} 组', { num: order + 1 })}</Text>
          <Text style={s.data}>{details}</Text><Check size={16} color="#06bb9c" strokeWidth={2.8} />
        </View> : null
      })}
      {!!entry.note && <Text style={s.note}>{entry.note}</Text>}
    </View>)}
  </>
}

const s = StyleSheet.create({
  grow: { flex: 1 },
  name: { flex: 1, fontSize: 15, fontWeight: '500', color: '#101112' },
  icon: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#fb2637', alignItems: 'center', justifyContent: 'center' },
  medal: { width: 55, height: 55, borderRadius: 28, backgroundColor: '#d4f9fa', alignItems: 'center', justifyContent: 'center' },
  title: { fontWeight: '800', fontSize: 24, color: '#111' },
  summary: { flex: 1, gap: 8, paddingVertical: 10 },
  metrics: { flexDirection: 'row', paddingTop: 20, borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#eee', paddingBottom: 5 },
  cell: { flex: 1, alignItems: 'center', gap: 6, paddingHorizontal: 5 },
  divider: { borderLeftWidth: StyleSheet.hairlineWidth, borderColor: '#eee' },
  value: { fontSize: 19, color: '#101112', fontWeight: '800', fontVariant: ['tabular-nums'] },
  legend: { color: '#898b8d', fontSize: 12, textAlign: 'center' },
  set: { flexDirection: 'row', gap: 10, alignItems: 'center', paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#eee' },
  data: { flex: 1, fontSize: 15, fontWeight: '600', textAlign: 'right', color: '#131515' },
  note: { fontSize: 14, color: '#545454', lineHeight: 21, padding: 11, borderRadius: 10, backgroundColor: '#f7f7f7' },
})
