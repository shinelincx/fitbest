import { themedStyles, usePalette } from './appTheme'
import { sportLabel } from './sportType'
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
import { detailStylesFor } from './DetailUI'
import { MachineIcon } from './SportIcons'
import { WorkoutDetail, WorkoutSummary } from './WorkoutSummary'
import { RecordSheet, SheetOption } from './RecordChart'
import { workoutTarget } from './recordDetails'
import { sportName } from './showMachines'
import { useSportMachines } from './useSportMachines'
import { workoutColors } from './workoutColors'
import type { TrainingSettings } from './useMachineWorkout'

export default function MachineResult({ session, settings, onBack, onRecords }: {
  settings?: TrainingSettings
  session: MachineSession; onBack: () => void; onRecords: (id: string) => void
}) {
  const palette = usePalette()
  const ui = detailStylesFor(palette)
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  const [history, setHistory] = useState<MachineSession[]>([])
  const [more, setMore] = useState(false)
  useEffect(() => {
    // Elapsed times are comparable only for the same distance goal.
    if (!session.completed || session.mode !== 'distance') return
    let current = true
    void fetchSessions().then(records => {
      if (current) setHistory(comparableWorkouts(records.filter(record => !record.a1Acceptance), session))
    }).catch(() => { if (current) setHistory([]) })
    return () => { current = false }
  }, [session])
  const catalog = useSportMachines()
  const machine = t(sportName(catalog, session.machine))
  // Calorie goals are stored as free sessions. Keep the local goal and program name for this report.
  const mode = settings?.powerWatts ? t('功率训练') + ' · ' + settings.powerWatts + ' W' : settings?.program?.name
    ?? t(sportLabel(session) ?? (settings?.calories ? '热量' : session.mode === 'free' ? '快速开始' : MODE_LABELS[session.mode]))
  const target = settings?.calories ? t('目标') + ' ' + settings.calories + ' ' + t('千卡')
    : session.mode === 'free' && session.sportTypeCode !== 2 ? '' : workoutTarget(session, t)
  const delta = history.length ? history[0].durationSec - session.durationSec : 0
  const best = history.reduce((min, entry) => Math.min(min, entry.durationSec), Infinity)

  return <WorkoutDetail title={t('运动报告')} onBack={onBack} onMore={() => setMore(true)}>
    {more && <RecordSheet title={t('更多')} onClose={() => setMore(false)}>
      {close => <SheetOption label={t('查看记录')} onPress={() => close(() => onRecords(session.id))}/>}
    </RecordSheet>}
    <WorkoutSummary session={session} user={getSessionUser()} deviceAtTop />
    <View style={[ui.card, ui.row]}>
      <View style={styles.badge}><MachineIcon machine={session.machine} color="#fff" /></View>
      <View style={styles.info}>
        <Text style={styles.heading}>{machine} · {mode}</Text>
        {!!target && <Text style={ui.muted}>
          {target}{t(session.completed ? ' · 目标达成' : ' · 提前结束')}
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
    <Pressable accessibilityRole="button" style={[ui.primary, styles.done]} onPress={onBack}>
      <Text style={ui.primaryText}>{t('完成')}</Text>
    </Pressable>
  </WorkoutDetail>
}

const stylesFor = themedStyles(palette => StyleSheet.create({
  badge: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#00cdac', alignItems: 'center', justifyContent: 'center' },
  medal: { backgroundColor: '#46a6ff' },
  heading: { color: palette.text, fontWeight: '500', fontSize: 14 },
  info: { flex: 1, gap: 4 },
  done: { borderRadius: 26, backgroundColor: workoutColors.accent, marginHorizontal: 12, marginTop: 10 },
}))
