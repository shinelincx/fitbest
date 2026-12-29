import { useCallback, useEffect, useEffectEvent, useMemo, useState } from 'react'
import { ActivityIndicator, BackHandler, Image, Modal, PanResponder, Pressable, ScrollView, StatusBar, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import ChevronLeft from 'lucide-react-native/icons/chevron-left'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import CourseRide from './CourseRide'
import { courseArt } from './courseArt'
import ScenicRide from './ScenicRide'
import WorkoutControlPanel, { EndWorkoutDialog, ScreenLock, ShortWorkoutDialog } from './WorkoutControlPanel'
import type { MachineType } from '../src/types'
import { formatTime } from '../src/utils/format'
import { canSaveCardioWorkout, nativeCardioMinimum } from '../src/utils/trainingGoals'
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
import { workoutColors } from './workoutColors'
import WorkoutNumber from './WorkoutNumber'
import { readReadingSelection, saveReadingSelection } from './readingSelection'
import { readCompact, readImperial } from './workoutPreferences'
import WorkoutTheme from './WorkoutTheme'
import { shortWorkoutMessage, workoutPanel, type WorkoutPanel } from './workoutPanel'

type Workout = ReturnType<typeof useMachineWorkout>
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
function LivePanel({ machine, workout, name, settings }: Pick<Props, 'machine' | 'workout' | 'name' | 'settings'>) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(false)
  const { metrics } = workout
  const values = extraReadings(machine, metrics)
  const Arrow = expanded ? ChevronRight : ChevronLeft
  return <View style={[styles.rail, expanded && styles.wideRail]}>
    <Pressable style={styles.railToggle} accessibilityRole="button" accessibilityState={{ expanded }}
      accessibilityLabel={t('运动数据')} onPress={() => setExpanded(!expanded)}>
      <View style={styles.handle}><Arrow size={14} color="#d6d8dd"/></View>
      <View style={[styles.railHeader, !!settings.scenicUrl && !expanded && styles.glass]}>
        <Text style={styles.railTitle} numberOfLines={1} adjustsFontSizeToFit>{t('正在运动')}</Text>
        {!expanded && <>
          <WorkoutNumber style={styles.railNumber} numberOfLines={1} adjustsFontSizeToFit>{metrics.calories ?? '—'}</WorkoutNumber>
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

// Keep the Android system bar entry stable during high-frequency telemetry updates.
const workoutStatusBar = <StatusBar hidden barStyle="light-content"/>

export default function WorkoutConsole(props: Props) {
  const { t } = useTranslation()
  const { machine, workout, connected, connecting, reconnect, settings, target } = props
  const { busy, countdown, waitingForStart, state, retrySave, error, active } = workout
  const { width, height } = useWindowDimensions()
  const short = Math.min(width, height)
  const paused = state === 'paused' || !connected || retrySave
  const starting = countdown > 0 || waitingForStart
  const phase = starting ? 'starting' : workout.ending ?? (retrySave ? 'retry' : !connected ? 'offline' : paused ? 'paused' : 'running')
  const [previousPhase, setPreviousPhase] = useState(phase)
  const [panel, setPanel] = useState<WorkoutPanel>(paused && !workout.ending ? 'controls' : undefined)
  const [music, setMusic] = useState(false)
  const [imperial, setImperial] = useState(readImperial)
  const [compact, setCompact] = useState(readCompact)
  const [selection, setSelection] = useState(() => readReadingSelection(machine))
  const [awake, setAwake] = useState(trainingAwakeEnabled)
  const hasControls = useHasEquipmentControls(machine) && connected
  const canAdjust = hasControls && state === 'running' && !workout.preparing && !busy && !paused && phase === 'running'
  const adjustment = useEquipmentAdjustment(machine, !canAdjust, panel === 'controls',
    settings.course?.autoResistance ? workout.course : undefined)
  useTrainingAwake((active || starting) && awake)
  const send = useCallback((action: Parameters<typeof workoutPanel>[1]) =>
    setPanel(current => workoutPanel(current, action)), [])
  const openReadings = useCallback(() => send('readings'), [send])
  const openControls = useCallback(() => send('controls'), [send])
  const close = () => send('close')
  const locked = panel === 'locked'
  const confirming = panel === 'confirm' && state === 'paused' && !retrySave
  const settingsOpen = panel === 'settings' || panel === 'controlSettings'
  const controlPanel = panel === 'controls' || confirming || panel === 'controlSettings'
  const blocked = !!panel || !!workout.ending || starting
  const hidden = { pointerEvents: blocked ? 'none' as const : 'auto' as const,
    importantForAccessibility: blocked ? 'no-hide-descendants' as const : 'auto' as const, accessibilityElementsHidden: blocked }

  // Only a real phase change (including a disconnect) can override a locked screen.
  if (phase !== previousPhase) {
    setPreviousPhase(phase)
    setMusic(false)
    setPanel(!starting && !workout.ending && paused ? 'controls' : undefined)
  }

  const swipe = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, { dx, dy }) => Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx),
    onPanResponderRelease: (_, { dy }) => {
      if (dy > 36) send('settings')
      if (dy < -36) send('controls')
    },
  }), [send])

  const handleBack = useEffectEvent(() => {
    if (countdown && !waitingForStart) workout.cancelStart()
    else if (workout.ending === 'short') workout.acknowledgeShort()
    else if (music) setMusic(false)
    else if (!busy && !starting && !workout.ending) send('back')
    return true
  })
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => handleBack())
    return () => listener.remove()
  }, [])

  function end() {
    if (confirming && !busy && !connecting) void workout.finish(false)
  }

  const readings = { machine, workout, target, imperial, selection }
  return <View style={styles.screen} accessibilityViewIsModal>
    {workoutStatusBar}
    {active && <View style={styles.fill}>
      {settings.scenicUrl ? <ScenicRide uri={settings.scenicUrl} paused={paused || workout.preparing || !!workout.ending}/>
        : settings.course && <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Image source={courseArt[settings.course.kind]} style={styles.cover} resizeMode="cover"/>
          <View style={styles.tint}/>
        </View>}
      <SafeAreaView style={styles.fill} {...hidden}>
        {compact && !settings.scenicUrl && !settings.course ? <WorkoutTheme {...readings} settings={settings} onControl={openControls} onPick={openReadings}/> : <>
          <View style={[styles.top, { height: Math.max(66, Math.min(112, short * (settings.course || settings.scenicUrl ? .22 : .27))) },
            !!settings.scenicUrl && styles.glass]}>
            <WorkoutReadings {...readings} onPick={openReadings}/>
          </View>
          <View style={styles.fill}>
            <View style={styles.fill} {...swipe.panHandlers}>
              <Pressable style={styles.fill} accessibilityRole="button" disabled={busy}
                accessibilityLabel={t(hasControls ? '器械调节' : paused ? '已暂停' : '暂停')} onPress={openControls}>
                {settings.course ? workout.course && !workout.preparing
                  ? <CourseRide course={settings.course} progress={workout.course} metrics={workout.metrics} machine={machine} imperial={imperial}/>
                  : <ActivityIndicator style={styles.fill} color="white"/>
                  : !settings.scenicUrl && <WorkoutTrackView {...readings} settings={settings}/>}

              </Pressable>
            </View>
            {!settings.course && !target && !workout.preparing && width > height && <LivePanel {...props}/>}
          </View>
        </>}
      </SafeAreaView>
      {controlPanel && <View style={styles.veil} pointerEvents={confirming || settingsOpen ? 'none' : 'auto'}
        importantForAccessibility={confirming || settingsOpen ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={confirming || settingsOpen}>
        <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={close}/>
        <WorkoutControlPanel paused={paused} busy={busy} connected={connected} connecting={connecting}
          retrySave={retrySave} onClose={close} onLock={() => { adjustment.cancelPending(); send('lock') }}
          onSettings={() => send('settings')}
          onPause={() => { adjustment.cancelPending(); void workout.pause() }}
          onResume={() => connected ? void workout.begin(true) : reconnect()}
          onEnd={() => { if (state === 'paused' && !busy && !connecting) send('confirm') }}
          onRetry={() => void workout.finish(false)}>
          {hasControls && !retrySave ? <EquipmentControls machine={machine} adjustment={adjustment}
            pausedMetrics={paused ? workout.metrics : undefined} imperial={imperial}/> :
            <View style={styles.centered}>
              <Text style={styles.status}>{t(retrySave ? '重新保存本次训练'
                : !connected ? connecting ? '连接中…' : '重新连接原器械'
                  : paused ? '已暂停' : '正在运动')}</Text>
              <WorkoutNumber style={styles.elapsed}>{formatTime(workout.elapsed)}</WorkoutNumber>
            </View>}
        </WorkoutControlPanel>
      </View>}
      {settingsOpen && <View style={styles.veil}>
        <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={close}/>
        <WorkoutSettings awake={awake} onAwake={setAwake} imperial={imperial} compact={compact} onCompact={setCompact}
          onUnits={setImperial} onMusic={() => setMusic(true)} onClose={close}/>
      </View>}
      {panel === 'readings' && <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
        <ReadingPicker {...readings} onClose={close} onChoose={keys => {
          setSelection(keys)
          saveReadingSelection(machine, keys)
          close()
        }}/>
      </View>}
      {music && <WorkoutMusic visible onClose={() => setMusic(false)}/>}
    </View>}
    {starting && <View style={[StyleSheet.absoluteFill, styles.centered, active && styles.resuming]} accessibilityViewIsModal>
      {countdown > 0 ? <WorkoutNumber accessibilityLiveRegion="polite" numberOfLines={1} adjustsFontSizeToFit
        style={[styles.countdown, { fontSize: Math.min(265, short * .45) }]}>{countdown}</WorkoutNumber>
        : <ActivityIndicator size="large" color={workoutColors.accent}/>}
      {!waitingForStart && <Pressable accessibilityRole="button" style={styles.cancel} onPress={workout.cancelStart}>
        <Text style={styles.actionLabel}>{t('取消开始')}</Text>
      </Pressable>}
    </View>}
    {busy && !starting && !workout.ending && <ActivityIndicator style={styles.spinner} color="#fff" pointerEvents="none"/>}
    {!!error && !starting && !confirming && !locked && <View style={styles.notice}>
      <Text style={styles.error} accessibilityLiveRegion="polite">{t(error)}</Text>
      {workout.confirmPanelPause && <Pressable accessibilityRole="button" disabled={busy}
        style={styles.confirmPause} onPress={workout.confirmPanelPause}>
        <Text style={styles.actionLabel}>{t('已在器械面板暂停')}</Text>
      </Pressable>}
    </View>}
    {locked && <ScreenLock onUnlock={() => send('unlock')}/>}
    {confirming && <EndWorkoutDialog onCancel={close} onEnd={end} disabled={busy || connecting}
      canSave={canSaveCardioWorkout(machine, workout.elapsed, workout.metrics.distance ?? 0, workout.metrics, nativeCardioMinimum)}/>}
    {workout.powerDue && <Modal transparent visible supportedOrientations={['landscape', 'landscape-left', 'landscape-right']}
      onRequestClose={workout.continuePower}>
      <EndWorkoutDialog power onCancel={workout.continuePower} onEnd={workout.endPower} disabled={busy}
        canSave={canSaveCardioWorkout(machine, workout.elapsed, workout.metrics.distance ?? 0, workout.metrics, nativeCardioMinimum)}/>
    </Modal>}
    {workout.ending === 'stopping' && <View style={[StyleSheet.absoluteFill, styles.centered]} accessibilityViewIsModal>
      <View style={styles.stopping}>
        <ActivityIndicator color="#fff" size="large"/>
        <Text style={styles.actionLabel}>{t('停止中')}</Text>
      </View>
    </View>}
    {workout.ending === 'short' && <ShortWorkoutDialog onClose={workout.acknowledgeShort}
      message={shortWorkoutMessage(machine, workout.metrics.distance ?? 0)}/>}
  </View>
}

const styles = StyleSheet.create({
  cover: { width: '100%', height: '100%' },
  tint: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(8,16,42,.62)' },
  glass: { backgroundColor: 'rgba(6,13,28,.43)' },
  screen: { flex: 1, backgroundColor: workoutColors.screen },
  resuming: { backgroundColor: 'rgba(0,0,0,.5)' },
  stopping: { alignItems: 'center', gap: 10, padding: 22, borderRadius: 10, backgroundColor: 'rgba(66,66,66,.95)' },
  fill: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'stretch', paddingTop: 6, paddingHorizontal: 8 },
  centered: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 14 },
  countdown: { color: '#fff',
    fontWeight: '900', includeFontPadding: false, fontVariant: ['tabular-nums'] },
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
  handle: { width: 16, height: 26, backgroundColor: workoutColors.card, borderTopLeftRadius: 5, borderBottomLeftRadius: 5,
    alignItems: 'center', justifyContent: 'center' },
  railHeader: { backgroundColor: workoutColors.card, flex: 1, borderTopLeftRadius: 10, borderBottomLeftRadius: 10,
    paddingVertical: 8, paddingHorizontal: 5, alignItems: 'center', gap: 2, minHeight: 44 },
  railTitle: { color: '#fff', fontSize: 12, maxWidth: '100%' },
  railNumber: { fontSize: 29, color: '#fff', fontWeight: '700' },
  unit: { fontSize: 11, color: '#c1c6cc', maxWidth: '100%' },
  details: { borderBottomLeftRadius: 10, backgroundColor: workoutColors.card, marginLeft: 16, paddingHorizontal: 10 },
  detail: { minHeight: 31, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 },
  detailLabel: { fontSize: 12, color: '#c1c6cc', flexShrink: 1 },
  detailValue: { fontSize: 14, fontWeight: '600', color: '#fff', maxWidth: '65%' },
  veil: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,.5)', alignItems: 'center', justifyContent: 'flex-end' },
  actionLabel: { color: '#eee', textAlign: 'center', fontSize: 13 },
})
