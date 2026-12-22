import { useEffect, useState } from 'react'
import { Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { fetchSessions } from '../src/api'
import { MACHINE_MAP, MODE_LABELS } from '../src/mock/data'
import type { MachineSession } from '../src/types'
import { machineSessionMetrics } from '../src/utils/machineSessionMetrics'
import SessionMetricCards from '../src/components/SessionMetricCards'
import { comparableWorkouts } from '../src/utils/comparableWorkouts'
import { formatTime } from '../src/utils/format'

export function MachineSessionMetrics({ session, result = false }: { session: MachineSession; result?: boolean }) {
  const { t } = useTranslation()
  const stats = machineSessionMetrics(session, t, result)
  return <SessionMetricCards metrics={stats} />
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
      if (current) setHistory(comparableWorkouts(records, session))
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
  const [shareError, setShareError] = useState(false)

  async function share() {
    setShareError(false)
    try {
      await Share.share({ message: [t('训练完成'), `${machine} · ${mode}`, elapsed, distanceText].join('\n') })
    } catch {
      setShareError(true)
    }
  }

  return <ScrollView contentContainerStyle={styles.page}>
    <Pressable accessibilityRole="button" style={styles.button} onPress={onBack}><Text>{t('返回器械列表')}</Text></Pressable>
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.title}>{t('训练完成')}</Text>
      <Text style={styles.secondary}>{machine} · {mode}
        {session.mode === 'free' ? '' : session.completed ? t(' · 目标达成') : t(' · 提前结束')}</Text>
      <View style={styles.hero}>
        <Text style={styles.secondary}>{t(distance ? '距离' : '总用时')}</Text>
        <Text style={styles.heroValue}>{distance ? distanceText : elapsed}</Text>
      </View>
      <MachineSessionMetrics session={session} result />
      {history.length > 0 && <Text style={styles.secondary}>
        {delta > 0 ? t('比上次快 {{time}}', { time: formatTime(delta) })
          : delta < 0 ? t('比上次慢 {{time}}', { time: formatTime(-delta) }) : t('与上次用时持平')}
        {session.durationSec <= best ? t(' · 刷新个人最佳')
          : t(' · 距个人最佳差 {{time}}', { time: formatTime(session.durationSec - best) })}
      </Text>}
      <Text style={styles.secondary}>{t(session.syncState ? '训练已保存到本机，联网后自动同步' : '训练已保存')}</Text>
      {shareError && <Text accessibilityLiveRegion="polite">{t('分享失败，请重试。')}</Text>}
      <Pressable accessibilityRole="button" style={styles.button} onPress={() => void share()}><Text>{t('分享成绩')}</Text></Pressable>
      <View style={styles.actions}>
        <Pressable accessibilityRole="button" style={[styles.button, styles.primary]} onPress={onRestart}>
          <Text style={styles.primaryLabel}>{t('再来一次')}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" style={[styles.button, styles.action]} onPress={() => onRecords(session.id)}>
          <Text>{t('查看记录')}</Text>
        </Pressable>
      </View>
    </View>
  </ScrollView>
}

const styles = StyleSheet.create({
  page: { padding: 20, gap: 12, paddingBottom: 32 },
  title: { fontSize: 28, fontWeight: '700', color: '#101113' },
  secondary: { color: '#606873', fontSize: 14 },
  card: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#e1e4e9', borderRadius: 14, padding: 16, gap: 12 },
  hero: { alignItems: 'center', paddingVertical: 16, gap: 8 },
  heroValue: { color: '#101113', fontSize: 40, fontVariant: ['tabular-nums'], fontWeight: '700' },
  button: { minHeight: 44, borderRadius: 10, borderWidth: 1, borderColor: '#e1e4e9', alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', gap: 8 },
  action: { flex: 1 },
  primary: { flex: 1, backgroundColor: '#101113' },
  primaryLabel: { color: '#fff', fontWeight: '600' },
})
