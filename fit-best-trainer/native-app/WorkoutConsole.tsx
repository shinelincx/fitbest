import { useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, BackHandler, PanResponder, Platform, Pressable, ScrollView, StatusBar, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import ChevronLeft from 'lucide-react-native/icons/chevron-left'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import WorkoutControlPanel, { EndWorkoutDialog } from './WorkoutControlPanel'
import type { MachineType } from '../src/types'
import { formatTime } from '../src/utils/format'
import { canSaveCardioWorkout } from '../src/utils/trainingGoals'
import { useEquipmentAdjustment } from './useEquipmentAdjustment'
import EquipmentControls from './EquipmentControls'
import { useHasEquipmentControls } from './equipmentRanges'
import { trainingAwakeEnabled, useTrainingAwake } from './useTrainingAwake'
import type { TrainingSettings, useMachineWorkout } from './useMachineWorkout'
import { extraReadings } from './workoutTrack'
import WorkoutTrackView from './WorkoutTrackView'
import WorkoutReadings, { ReadingPicker } from './WorkoutReadings'
import WorkoutSettings from './WorkoutSettings'
import WorkoutMusic from './WorkoutMusic'

type Workout = ReturnType<typeof useMachineWorkout>
type Panel = 'settings' | 'controlSettings' | 'controls' | 'confirm' | number
type Props = {
  machine: MachineType
  name: string
  workout: Workout
  settings: TrainingSettings
  target?: string
  connected: boolean
  connecting: boolean
  reconnect: () => void
}

// There is no live opponents feed. This rail shows only the connected machine's own readings.
function LivePanel({ machine, workout, name }: Pick<Props, 'machine' | 'workout' | 'name'>) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(false)
  const { metrics } = workout
  const values = extraReadings(machine, metrics)
  const Arrow = expanded ? ChevronRight : ChevronLeft
  return <View style={[styles.rail, expanded && styles.wideRail]}>
    <Pressable style={styles.railToggle} accessibilityRole="button" accessibilityState={{ expanded }}
      accessibilityLabel={t('运动数据')} onPress={() => setExpanded(!expanded)}>
      <View style={styles.handle}><Arrow size={14} color="#d6d8dd"/></View>
      <View style={styles.railHeader}>
        <Text style={styles.railTitle} numberOfLines={1} adjustsFontSizeToFit>{t('正在运动')}</Text>
        {!expanded && <>
          <Text style={styles.railNumber} numberOfLines={1} adjustsFontSizeToFit>{metrics.calories ?? '—'}</Text>
          <Text style={styles.unit}>{t('千卡')}</Text>
        </>}
        {expanded && <Text numberOfLines={1} style={styles.unit}>{name}</Text>}
      </View>
    </Pressable>
    {expanded && <ScrollView style={styles.details}>
      {[{ label: '热量', value: metrics.calories ?? '—', unit: t('千卡') }, ...values].map(({ label, value, unit }) =>
        <View key={label} style={styles.detail}>
          <Text style={styles.detailLabel} numberOfLines={1} adjustsFontSizeToFit>{t(label)}</Text>
          <Text style={styles.detailValue} numberOfLines={1} adjustsFontSizeToFit>{value} {unit}</Text>
        </View>)}
    </ScrollView>}
  </View>
}

export default function WorkoutConsole(props: Props) {
  const { t } = useTranslation()
  const { machine, workout, connected, connecting, reconnect, settings, target } = props
  const { busy, countdown, waitingForStart, state, retrySave, error, active } = workout
  const { width, height } = useWindowDimensions()
  const short = Math.min(width, height)
  const paused = state === 'paused' || !connected || retrySave
  const starting = countdown > 0 || waitingForStart
  const phase = starting ? 'starting' : retrySave ? 'retry' : paused ? 'paused' : 'running'
  const [previousPhase, setPreviousPhase] = useState(phase)
  const [panel, setPanel] = useState<Panel | undefined>(paused ? 'controls' : undefined)
  const [locked, setLocked] = useState(false)
  const [music, setMusic] = useState(false)
  const [imperial, setImperial] = useState(false)
  const [selection, setSelection] = useState<string[]>([])
  const [awake, setAwake] = useState(trainingAwakeEnabled)
  const hasControls = useHasEquipmentControls(machine) && connected
  const canAdjust = hasControls && state === 'running' && !workout.preparing && !busy && !locked && !paused
  const adjustment = useEquipmentAdjustment(machine, !canAdjust, panel === 'controls')
  useTrainingAwake((active || waitingForStart) && awake)
  const shown = starting ? undefined : panel
  const confirming = shown === 'confirm' && state === 'paused' && !retrySave
  const settingsOpen = shown === 'settings' || shown === 'controlSettings'
  const controlPanel = shown === 'controls' || confirming
  const close = () => setPanel(shown === 'controlSettings' || confirming ? 'controls' : undefined)

  // A disconnect or save failure also opens the controls, without replacing the workout.
  if (phase !== previousPhase) {
    setPreviousPhase(phase)
    setMusic(false)
    setLocked(false)
    setPanel(!starting && (paused || previousPhase === 'paused') ? 'controls' : undefined)
  }

  const swipe = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, { dx, dy }) => Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx),
    onPanResponderRelease: (_, { dy }) => {
      if (dy > 36) setPanel('settings')
      if (dy < -36) setPanel('controls')
    },
  }), [])

  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (countdown && !waitingForStart) workout.cancelStart()
      else if (music) setMusic(false)
      else if (shown !== undefined) close()
      else if (!busy) setPanel('controls')
      return true
    })
    return () => listener.remove()
  })

  function end() {
    if (!confirming || busy || connecting) return
    setPanel('controls')
    void workout.finish(false)
  }

  const readings = { machine, workout, target, imperial }
  return <View style={[styles.screen, controlPanel && styles.backdrop]} accessibilityViewIsModal>
    <StatusBar hidden barStyle="light-content"/>
    {countdown > 0 || waitingForStart ? <View style={styles.centered}>
      {countdown > 0 ? <Text accessibilityLiveRegion="polite" numberOfLines={1} adjustsFontSizeToFit
        style={[styles.countdown, { fontSize: Math.min(216, short * .49) }]}>{countdown}</Text>
        : <ActivityIndicator size="large" color="#ff4241"/>}
      {!waitingForStart && <Pressable accessibilityRole="button" style={styles.cancel} onPress={workout.cancelStart}>
        <Text style={styles.actionLabel}>{t('取消开始')}</Text>
      </Pressable>}
    </View> : state === 'idle' ? <View style={styles.centered}>
      <ActivityIndicator color="#ff4241"/>
    </View> : typeof shown === 'number' ? <ReadingPicker {...readings} onClose={close} onChoose={key => {
      setSelection(previous => {
        const copy = [...previous]
        copy[shown] = key
        return copy
      })
      close()
    }}/> : <>
      <SafeAreaView style={styles.fill} importantForAccessibility={shown ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={!!shown}>
        <View style={[styles.top, { height: Math.max(66, Math.min(112, short * .27)) }]}>
          <WorkoutReadings {...readings} selection={selection} onPick={setPanel}/>
        </View>
        <View style={[styles.fill, controlPanel && styles.covered]}>
          <View style={styles.fill} {...swipe.panHandlers}>
            <Pressable style={styles.fill} accessibilityRole="button" disabled={busy}
              accessibilityLabel={t(hasControls ? '器械调节' : paused ? '已暂停' : '暂停')} onPress={() => setPanel('controls')}>
              <WorkoutTrackView {...readings} settings={settings}/>
            </Pressable>
          </View>
          {!target && !workout.preparing && width > height && <LivePanel {...props}/>}
        </View>
      </SafeAreaView>
      {shown && <View style={styles.veil} pointerEvents={confirming ? 'none' : 'auto'}
        importantForAccessibility={confirming ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={confirming}>
        <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={close}/>
        {settingsOpen ? <WorkoutSettings awake={awake} onAwake={setAwake} imperial={imperial}
          onUnits={setImperial} onMusic={() => setMusic(true)} onClose={close}/>
          : <WorkoutControlPanel paused={paused} busy={busy} connected={connected} connecting={connecting}
              locked={locked} retrySave={retrySave} onClose={close}
              onLock={() => { adjustment.cancelPending(); setLocked(!locked) }}
              onSettings={() => setPanel('controlSettings')}
              onPause={() => { adjustment.cancelPending(); void workout.pause() }}
              onResume={() => connected ? void workout.begin(true) : reconnect()}
              onEnd={() => { if (state === 'paused' && !busy && !connecting) setPanel('confirm') }}
              onRetry={() => void workout.finish(false)}>
              {hasControls && !retrySave ? <EquipmentControls machine={machine} adjustment={adjustment}
                pausedMetrics={paused ? workout.metrics : undefined} imperial={imperial}/> :
                <View style={styles.centered}>
                  <Text style={styles.status}>{t(retrySave ? '重新保存本次训练'
                    : !connected ? connecting ? '连接中…' : '重新连接原器械'
                      : paused ? '已暂停' : '正在运动')}</Text>
                  <Text style={styles.elapsed}>{formatTime(workout.elapsed)}</Text>
                </View>}
            </WorkoutControlPanel>}
      </View>}
      {music && <WorkoutMusic visible onClose={() => setMusic(false)}/>}
    </>}
    {busy && !countdown && !waitingForStart && state !== 'idle' && <ActivityIndicator style={styles.spinner} color="#fff" pointerEvents="none"/>}
    {!!error && !countdown && !confirming && <View style={styles.notice}>
      <Text style={styles.error} accessibilityLiveRegion="polite">{t(error)}</Text>
      {workout.confirmPanelPause && <Pressable accessibilityRole="button" disabled={busy}
        style={styles.confirmPause} onPress={workout.confirmPanelPause}>
        <Text style={styles.actionLabel}>{t('已在器械面板暂停')}</Text>
      </Pressable>}
    </View>}
    {confirming && <EndWorkoutDialog onCancel={close} onEnd={end} disabled={busy || connecting}
      canSave={canSaveCardioWorkout(machine, workout.elapsed, workout.metrics.distance ?? 0, workout.metrics)}/>}
  </View>
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#1a1a1a' },
  backdrop: { backgroundColor: '#485461' },
  covered: { opacity: 0 },
  fill: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'stretch', paddingTop: 6, paddingHorizontal: 8 },
  centered: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 14 },
  countdown: { color: '#ff403c', fontFamily: Platform.OS === 'android' ? 'sans-serif-condensed' : undefined,
    fontWeight: '900', transform: [{ scaleX: .78 }], includeFontPadding: false, fontVariant: ['tabular-nums'] },
  cancel: { position: 'absolute', bottom: 5, minHeight: 44, justifyContent: 'center', paddingHorizontal: 24 },
  spinner: { position: 'absolute', top: 12, left: 12 },
  status: { fontSize: 18, color: '#d9dadd', fontWeight: '500', textAlign: 'center' },
  elapsed: { fontSize: 34, fontWeight: '700', color: '#fff', fontVariant: ['tabular-nums'] },
  notice: { position: 'absolute', top: 4, alignSelf: 'center', maxWidth: '70%', borderRadius: 10,
    backgroundColor: '#282b31', flexDirection: 'row', alignItems: 'center' },
  error: { flexShrink: 1, fontSize: 14, color: '#ff9a9a', textAlign: 'center', paddingVertical: 6, paddingHorizontal: 15 },
  confirmPause: { maxWidth: '46%', justifyContent: 'center', minHeight: 44, paddingHorizontal: 12 },
  rail: { position: 'absolute', top: '5%', right: 0, width: '12%', maxWidth: 105, minWidth: 76, maxHeight: '72%', alignItems: 'stretch' },
  wideRail: { width: '25%', minWidth: 142, maxWidth: 230 },
  railToggle: { flexDirection: 'row', alignItems: 'center' },
  handle: { width: 16, height: 26, backgroundColor: '#30353c', borderTopLeftRadius: 5, borderBottomLeftRadius: 5,
    alignItems: 'center', justifyContent: 'center' },
  railHeader: { backgroundColor: '#30353c', flex: 1, borderTopLeftRadius: 10, borderBottomLeftRadius: 10,
    paddingVertical: 8, paddingHorizontal: 5, alignItems: 'center', gap: 2, minHeight: 44 },
  railTitle: { color: '#fff', fontSize: 12, maxWidth: '100%' },
  railNumber: { fontSize: 29, color: '#fff', fontWeight: '700', fontFamily: Platform.OS === 'android' ? 'sans-serif-condensed' : undefined },
  unit: { fontSize: 11, color: '#c1c6cc', maxWidth: '100%' },
  details: { borderBottomLeftRadius: 10, backgroundColor: '#30353c', marginLeft: 16, paddingHorizontal: 10 },
  detail: { minHeight: 31, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 },
  detailLabel: { fontSize: 12, color: '#c1c6cc', flexShrink: 1 },
  detailValue: { fontSize: 14, fontWeight: '600', color: '#fff', maxWidth: '65%' },
  veil: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,.5)', alignItems: 'center', justifyContent: 'flex-end' },
  actionLabel: { color: '#eee', textAlign: 'center', fontSize: 13 },
})
