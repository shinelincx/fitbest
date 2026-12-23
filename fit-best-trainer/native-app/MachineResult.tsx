import { useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { fetchSessions } from '../src/api'
import { MACHINE_MAP, MODE_LABELS } from '../src/mock/data'
import type { MachineSession } from '../src/types'
import { machineSessionMetrics } from '../src/utils/machineSessionMetrics'
import CircleCheck from 'lucide-react-native/icons/circle-check'
import Medal from 'lucide-react-native/icons/medal'
import { DetailHeader, detailStyles as ui } from './DetailUI'
import type { SessionMetric } from '../src/components/sessionMetric'
import { comparableWorkouts } from '../src/utils/comparableWorkouts'
import { formatTime } from '../src/utils/format'
import { WorkoutShareButton } from './SharedWorkout'

export function WorkoutMetrics({ metrics }: { metrics: SessionMetric[] }) {
  return <View style={styles.grid}>
    {metrics.map(({ label, value }) => {
      const [amount, ...units] = value.split(' ')
      return <View key={label} style={styles.metric}>
        <Text style={styles.metricValue} numberOfLines={2} adjustsFontSizeToFit>
          {amount}<Text style={styles.unit}>{units.length ? ' ' + units.join(' ') : ''}</Text>
        </Text>
        <Text style={styles.label}>{label}</Text>
      </View>
    })}
  </View>
}

export function MachineSessionMetrics({ session, result = false }: { session: MachineSession; result?: boolean }) {
  const { t } = useTranslation()
  // 记录详情的大数字已经单独展示距离，完成页则由训练模式决定主指标。
  const stats = machineSessionMetrics(session, t, result).filter(stat => result || stat.label !== t('距离'))
  const order = ['总用时', '距离', '消耗', '平均速度', '平均功率'].map(key => t(key))
  const rank = (metric: SessionMetric) => order.indexOf(metric.label) < 0 ? order.length : order.indexOf(metric.label)
  return <WorkoutMetrics metrics={stats.sort((a, b) => rank(a) - rank(b))} />
}

export default function MachineResult({ session, onBack, onRecords, onRestart }: {
  session: MachineSession; onBack: () => void; onRecords: (id: string) => void; onRestart: () => void
}) {
  const { t } = useTranslation()
  const [history, setHistory] = useState<MachineSession[]>([])
  useEffect(() => {
    if (!session.completed || session.mode === 'free') return
    let current = true
    void fetchSessions().then(records => {
      if (current) setHistory(comparableWorkouts(records.filter(record => !record.a1Acceptance), session))
    }).catch(() => { if (current) setHistory([]) })
    return () => { current = false }
  }, [session])
  const machine = t(MACHINE_MAP[session.machine]?.name ?? session.machine)
  const mode = t(MODE_LABELS[session.mode])
  const distance = session.mode === 'distance'
  const distanceText = `${(session.distanceM / 1000).toFixed(2)} km`
  const elapsed = formatTime(session.durationSec)
  const delta = history.length ? history[0].durationSec - session.durationSec : 0
  const best = history.reduce((min, entry) => Math.min(min, entry.durationSec), Infinity)

  return <View style={ui.screen}>
    <DetailHeader title={t('训练完成')} onBack={onBack} />
    <ScrollView contentContainerStyle={ui.content}>
      <View style={ui.card}>
        <View style={styles.hero}>
          <View style={styles.award}><CircleCheck size={32} color="#00b99d" /></View>
          <Text style={ui.section}>{machine} · {mode}</Text>
          <Text style={styles.heroValue} adjustsFontSizeToFit numberOfLines={1}>{distance ? distanceText : elapsed}</Text>
          <Text style={ui.muted}>{t(distance ? '距离' : '总用时')}
            {session.mode === 'free' ? '' : session.completed ? t(' · 目标达成') : t(' · 提前结束')}</Text>
        </View>
        <MachineSessionMetrics session={session} result />
      </View>
      {history.length > 0 && <View style={[ui.card, ui.row]}>
        <View style={styles.badge}><Medal size={22} color="white" /></View>
        <View style={styles.info}>
          <Text style={ui.section}>
            {delta > 0 ? t('比上次快 {{time}}', { time: formatTime(delta) })
              : delta < 0 ? t('比上次慢 {{time}}', { time: formatTime(-delta) }) : t('与上次用时持平')}
          </Text>
          <Text style={ui.muted}>{session.durationSec <= best ? t(' · 刷新个人最佳')
            : t(' · 距个人最佳差 {{time}}', { time: formatTime(session.durationSec - best) })}</Text>
        </View>
      </View>}
      <Text style={[ui.muted, styles.saved]}>{t(session.syncState ? '训练已保存到本机，联网后自动同步' : '训练已保存')}</Text>
      <WorkoutShareButton session={session} />
      <View style={ui.row}>
        <Pressable accessibilityRole="button" style={[ui.secondary, styles.info]} onPress={onRestart}>
          <Text style={ui.secondaryText}>{t('再来一次')}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" style={[ui.secondary, styles.info]} onPress={() => onRecords(session.id)}>
          <Text style={ui.secondaryText}>{t('查看记录')}</Text>
        </Pressable>
      </View>
    </ScrollView>
  </View>
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', paddingVertical: 15, gap: 7 },
  heroValue: { color: '#131518', fontSize: 42, fontVariant: ['tabular-nums'], fontWeight: '700' },
  award: { width: 62, height: 62, borderRadius: 31, alignItems: 'center', justifyContent: 'center', backgroundColor: '#e1faf5', marginBottom: 5 },
  badge: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#46a6ff', alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 34, paddingTop: 22, paddingBottom: 18,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#e7e7e7' },
  metric: { width: '33.333%', paddingRight: 5, gap: 6 },
  metricValue: { fontSize: 18, fontWeight: '700', color: '#101113', fontVariant: ['tabular-nums'] },
  unit: { fontSize: 11, fontWeight: '500' },
  label: { fontSize: 12, color: '#929292' },
  info: { flex: 1, gap: 4 },
  saved: { textAlign: 'center' },
})
