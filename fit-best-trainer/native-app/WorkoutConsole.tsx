import { readRange, heartDirection, readHeartAlert, setHeartAlert } from './displayPrefs'
import { getSessionUser } from '../src/utils/auth'
import { useCallback, useEffect, useEffectEvent, useMemo, useState } from 'react'
import { ActivityIndicator, Animated, BackHandler, Image, Modal, PanResponder, Pressable, ScrollView, StatusBar, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import ChevronLeft from 'lucide-react-native/icons/chevron-left'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import CourseRide from './CourseRide'
import { localRideCourse, localRideProgress } from './localRide'
import { courseArt } from './courseArt'
import { scenicStage } from './scenicPlan'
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
      <View style={[styles.handle, !!settings.scenicUrl && !expanded && styles.glass]}><Arrow size={14} color="#d6d8dd"/></View>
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
  const localInterval = settings.mode === 'interval' ? settings.interval : undefined
  const program = settings.mode === 'time' ? settings.program : undefined
  const localCourse = useMemo(() => settings.course || settings.scenicUrl
    ? undefined : localRideCourse(program, localInterval), [settings.course, settings.scenicUrl, program, localInterval])
  const ride = settings.course ?? localCourse
  const rideProgress = useMemo(() => localCourse && !workout.preparing
    ? localRideProgress(localCourse, workout.elapsed) : workout.course, [localCourse, workout.preparing, workout.elapsed, workout.course])
  const topHeight = Math.max(66, Math.min(112, short * (ride || settings.scenicUrl ? .22 : .27)))
  const insets = useSafeAreaInsets()
  const landscapeVideo = !!settings.scenicUrl && width > height
  const side = Math.max(insets.left, insets.right)
  const [showStage, setShowStage] = useState(true)
  const stageWidth = Math.max(112, Math.min(150, width * .17))
  const [slide] = useState(() => new Animated.Value(1))
  function revealStage(open: boolean) {
    setShowStage(open)
    Animated.timing(slide, { toValue: open ? 1 : 0, duration: open ? 210 : 165, useNativeDriver: true }).start()
  }
  const StageArrow = showStage ? ChevronLeft : ChevronRight
  const paused = state === 'paused' || !connected || retrySave
  const starting = countdown > 0 || waitingForStart
  const phase = starting ? 'starting' : workout.ending ?? (retrySave ? 'retry' : !connected ? 'offline' : paused ? 'paused' : 'running')
  const [owner] = useState(() => getSessionUser()?.id ?? 'guest')
  const [range] = useState(() => readRange(owner))
  const [alerts, setAlerts] = useState(() => readHeartAlert(owner))
  const direction = heartDirection(alerts ? range : undefined, workout.liveHeartRate)
  const [previousPhase, setPreviousPhase] = useState(phase)
  const [panel, setPanel] = useState<WorkoutPanel>(paused && !workout.ending ? 'controls' : undefined)
  const [music, setMusic] = useState(false)
  const [imperial, setImperial] = useState(readImperial)
  const [compact, setCompact] = useState(readCompact)
  const [selection, setSelection] = useState(() => readReadingSelection(machine))
  const [awake, setAwake] = useState(trainingAwakeEnabled)
  const hasControls = useHasEquipmentControls(machine) && connected
  const canAdjust = hasControls && state === 'running' && !workout.preparing && !busy && !paused && phase === 'running'
  const scenic = settings.scenicUrl && active && !workout.preparing && workout.elapsed < settings.seconds
    ? scenicStage(machine, settings.scenicSegments, workout.elapsed) : undefined
  const adjustment = useEquipmentAdjustment(machine, !canAdjust, panel === 'controls',
    scenic?.stage.intensity ? scenic : machine !== 'treadmill' && workout.course?.stage?.intensity?.metric === 'level' ? workout.course : undefined)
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
        : ride && <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Image source={courseArt[ride.kind]} style={styles.cover} resizeMode="cover"/>
          <View style={styles.tint}/>
        </View>}
      <SafeAreaView style={[styles.fill, landscapeVideo && {
        paddingLeft: side - insets.left, paddingRight: side - insets.right,
      }]} {...hidden}>
        {compact && !settings.scenicUrl && !ride ? <WorkoutTheme {...readings} settings={settings} onControl={openControls} onPick={openReadings}/> : <>
          <View style={[styles.top, { height: topHeight },
            !!settings.scenicUrl && styles.scenicTop]}>
            <WorkoutReadings scenic={!!settings.scenicUrl} {...readings} onPick={openReadings}/>
          </View>
          <View style={styles.fill}>
            <View style={styles.fill} {...swipe.panHandlers}>
              <Pressable style={styles.fill} accessibilityRole="button" disabled={busy}
                accessibilityLabel={t(hasControls ? '器械调节' : paused ? '已暂停' : '暂停')} onPress={openControls}>
                {ride ? rideProgress && !workout.preparing
                  ? <CourseRide course={ride} progress={rideProgress} metrics={workout.metrics} machine={machine} imperial={imperial}
                      program={localCourse ? program : undefined} localInterval={localCourse?.kind === 'interval'}/>
                  : <ActivityIndicator style={styles.fill} color="white"/>
                  : !settings.scenicUrl && <WorkoutTrackView {...readings} settings={settings}/>}

              </Pressable>
            </View>
            {!ride && !target && !workout.preparing && width > height && <LivePanel {...props}/>}
          </View>
        </>}
      </SafeAreaView>
      {scenic && landscapeVideo && !blocked && !busy && !paused && <Animated.View pointerEvents="box-none"
        style={[styles.stageRail, { left: insets.left + 8, bottom: Math.max(height * .07 + 16, insets.bottom),
          transform: [{ translateX: slide.interpolate({ inputRange: [0, 1], outputRange: [-stageWidth - 4, 0] }) }] }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('训练分段')}
          accessibilityState={{ expanded: showStage }} onPress={() => revealStage(!showStage)}
          style={styles.stageToggle}>
          <View style={styles.stageHandle}><StageArrow size={18} color="#fff"/></View>
        </Pressable>
        <Animated.View style={{ opacity: slide, width: stageWidth }} pointerEvents={showStage ? 'auto' : 'none'}
          accessibilityElementsHidden={!showStage} importantForAccessibility={showStage ? 'auto' : 'no-hide-descendants'}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('关闭')} disabled={!showStage}
            onPress={() => revealStage(false)} style={styles.stageCard}>
            <View style={styles.stageHeading}>
              <Text numberOfLines={1} style={styles.stageName}>{scenic.title}</Text>
              <Text style={styles.stageIndex}>{scenic.cursor.index + 1}/{settings.scenicSegments?.length}</Text>
            </View>
            {scenic.stage.intensity && <>

              <View style={styles.stageCell}>
                <Text numberOfLines={1} adjustsFontSizeToFit style={styles.stageLabel}>{t(machine === 'treadmill' ? '目标速度' : '阻力档位')}</Text>
                <View style={styles.stageValue}>
                  <WorkoutNumber numberOfLines={1} adjustsFontSizeToFit style={[styles.stageTime, styles.stageGoal]}>
                    {machine === 'treadmill' && imperial ? (scenic.stage.intensity.min / 1.609344).toFixed(1) : scenic.stage.intensity.min}
                  </WorkoutNumber>
                  <Text style={styles.stageUnit}>{machine === 'treadmill' ? imperial ? 'mph' : 'km/h' : 'Lv'}</Text>
                </View>
              </View>
            </>}

            <View style={styles.stageCell}>
              <Text numberOfLines={1} adjustsFontSizeToFit style={styles.stageLabel}>{t('剩余时间')}</Text>
              <WorkoutNumber numberOfLines={1} adjustsFontSizeToFit style={styles.stageTime}>{formatTime(scenic.remaining)}</WorkoutNumber>
            </View>
            <View style={styles.stageTrack}>
              <View style={[styles.stageFill, { width: `${100 * (1 - scenic.remaining / scenic.stage.target)}%` }]}/>
            </View>
          </Pressable>
        </Animated.View>
      </Animated.View>}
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
          range={range} alerts={alerts} onAlerts={next => { setHeartAlert(owner, next); setAlerts(next) }}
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
        style={[styles.countdown, { fontSize: Math.min(265, short * (settings.scenicUrl ? .39 : .45)) }]}>{countdown}</WorkoutNumber>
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
    {workout.goalDue && <Modal transparent visible supportedOrientations={['landscape', 'landscape-left', 'landscape-right']}
      onRequestClose={workout.continueGoal}>
      <EndWorkoutDialog goalTitle={settings.powerWatts ? '训练时间到' : '目标达成'} onCancel={workout.continueGoal} onEnd={workout.endGoal} disabled={busy}
        canSave={canSaveCardioWorkout(machine, workout.elapsed, workout.metrics.distance ?? 0, workout.metrics, nativeCardioMinimum)}/>
    </Modal>}
    {!!direction && (!blocked || locked) && phase === 'running' && !workout.preparing &&
      <View pointerEvents="none" testID="heart-range-alert" style={[styles.range, { top: insets.top + topHeight }]}>
        <Text style={{ color: direction === '↑' ? '#ff8078' : '#ffca65', fontWeight: '700' }}>♥ {workout.liveHeartRate} {direction} · {range?.low}–{range?.high} bpm</Text>
      </View>}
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
  range: { position: 'absolute', alignSelf: 'center', backgroundColor: '#15171cea', paddingHorizontal: 12, paddingVertical: 5, borderRadius: 14 },
  cover: { width: '100%', height: '100%' },
  tint: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(8,16,42,.62)' },
  stageRail: { position: 'absolute', top: '23%', flexDirection: 'row-reverse', alignItems: 'center' },
  stageToggle: { width: 44, height: 58, justifyContent: 'center', paddingLeft: 4 },
  stageHandle: { width: 29, height: 42, borderRadius: 15, justifyContent: 'center', alignItems: 'center',
    backgroundColor: 'rgba(14,31,45,.42)', borderWidth: StyleSheet.hairlineWidth, borderColor: '#ffffff40' },
  stageCard: { backgroundColor: 'rgba(10,27,41,.54)', borderRadius: 18, borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#ffffff38', paddingVertical: 12, paddingHorizontal: 13, gap: 9 },
  stageHeading: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  stageName: { flex: 1, color: '#fff', fontSize: 14, fontWeight: '600' },
  stageIndex: { fontSize: 11, color: '#ddfaff', fontVariant: ['tabular-nums'] },
  stageCell: { alignItems: 'flex-start', gap: 1 },
  stageLabel: { fontSize: 11, lineHeight: 15, color: '#e1ebf3' },
  stageValue: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  stageTime: { fontSize: 20, lineHeight: 23, fontWeight: '700', color: '#fff', includeFontPadding: false },
  stageGoal: { fontSize: 26, lineHeight: 29, color: '#fff', flexShrink: 1 },
  stageUnit: { color: '#d3edf4', fontSize: 12 },
  stageTrack: { height: 3, backgroundColor: '#ffffff3a', borderRadius: 2, overflow: 'hidden' },
  stageFill: { height: 3, backgroundColor: '#6de9d3', borderRadius: 2 },
  scenicTop: { paddingHorizontal: 0, paddingTop: 0 },
  glass: { backgroundColor: 'rgba(25,51,76,.29)' },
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
