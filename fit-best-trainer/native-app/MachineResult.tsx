import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import Medal from 'lucide-react-native/icons/medal'
import { fetchSessions } from '../src/api'
import { MODE_LABELS } from '../src/mock/data'
import type { MachineSession } from '../src/types'
import { getSessionUser } from '../src/utils/auth'
import { comparableWorkouts } from '../src/utils/comparableWorkouts'
import { formatTime } from '../src/utils/format'
import { detailStyles as ui } from './DetailUI'
import { MachineIcon } from './SportIcons'
import { WorkoutDetail, WorkoutSummary } from './WorkoutSummary'
import { RecordSheet, SheetOption } from './RecordChart'
import { workoutTarget } from './recordDetails'
import { sportName } from './showMachines'
import { useSportMachines } from './useSportMachines'

export default function MachineResult({ session, onBack, onRecords, onRestart }: {
  session: MachineSession; onBack: () => void; onRecords: (id: string) => void; onRestart: () => void
}) {
  const { t } = useTranslation()
  const [history, setHistory] = useState<MachineSession[]>([])
  const [more, setMore] = useState(false)
  useEffect(() => {
    if (!session.completed || session.mode === 'free') return
    let current = true
    void fetchSessions().then(records => {
      if (current) setHistory(comparableWorkouts(records.filter(record => !record.a1Acceptance), session))
    }).catch(() => { if (current) setHistory([]) })
    return () => { current = false }
  }, [session])
  const catalog = useSportMachines()
  const machine = t(sportName(catalog, session.machine))
  const mode = t(MODE_LABELS[session.mode])
  const delta = history.length ? history[0].durationSec - session.durationSec : 0
  const best = history.reduce((min, entry) => Math.min(min, entry.durationSec), Infinity)

  return <WorkoutDetail title={t('训练完成')} onBack={onBack} onMore={() => setMore(true)}>
    {more && <RecordSheet title={t('更多')} onClose={() => setMore(false)}>
      {close => <SheetOption label={t('查看记录')} onPress={() => close(() => onRecords(session.id))}/>}
    </RecordSheet>}
    <WorkoutSummary session={session} user={getSessionUser()} showMissing />
    <View style={[ui.card, ui.row]}>
      <View style={styles.badge}><MachineIcon machine={session.machine} color="#fff" /></View>
      <View style={styles.info}>
        <Text style={styles.heading}>{machine} · {mode}</Text>
        {session.mode !== 'free' && <Text style={ui.muted}>
          {workoutTarget(session, t)}{t(session.completed ? ' · 目标达成' : ' · 提前结束')}
        </Text>}
      </View>
    </View>
    {history.length > 0 && <View style={[ui.card, ui.row]}>
      <View style={[styles.badge, styles.medal]}><Medal size={19} color="white" /></View>
      <View style={styles.info}>
        <Text style={styles.heading}>
          {delta > 0 ? t('比上次快 {{time}}', { time: formatTime(delta) })
            : delta < 0 ? t('比上次慢 {{time}}', { time: formatTime(-delta) }) : t('与上次用时持平')}
        </Text>
        <Text style={ui.muted}>{session.durationSec <= best ? t(' · 刷新个人最佳')
          : t(' · 距个人最佳差 {{time}}', { time: formatTime(session.durationSec - best) })}</Text>
      </View>
    </View>}
    <Text style={[ui.muted, styles.saved]}>{t(session.syncState ? '训练已保存到本机，联网后自动同步' : '训练已保存')}</Text>
    <View style={ui.row}>
      <Pressable accessibilityRole="button" style={[ui.secondary, styles.info]} onPress={onRestart}>
        <Text style={ui.secondaryText}>{t('再来一次')}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" style={[ui.secondary, styles.info]} onPress={() => onRecords(session.id)}>
        <Text style={ui.secondaryText}>{t('查看记录')}</Text>
      </Pressable>
    </View>
  </WorkoutDetail>
}

const styles = StyleSheet.create({
  badge: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#00cdac', alignItems: 'center', justifyContent: 'center' },
  medal: { backgroundColor: '#46a6ff' },
  heading: { color: '#151719', fontWeight: '500', fontSize: 14 },
  info: { flex: 1, gap: 4 },
  saved: { textAlign: 'center' },
})
