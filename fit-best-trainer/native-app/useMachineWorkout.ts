import { courseProgress, initialStage, type Course } from './course'
import { classify } from './sportType'
import { randomUUID } from 'expo-crypto'
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Alert, AppState } from 'react-native'
import i18n from '../src/i18n'
import type { CustomProgram } from './customProgram'
import { startCountdown } from './startCountdown'
import { calorieProgress } from './goalTarget'
import { workoutHeartRate } from './workoutHeartRate'
import { getMachineSessionOwner, saveSession } from '../src/api'
import { isCloudAuthed } from '../src/utils/auth'
import type { DeviceMetrics } from '../src/ble/ftms'
import { applyTreadmillCounterOffsets, resumeTreadmillCounters, type TreadmillCounterOffsets } from '../src/ble/treadmillCounters'
import { useDevices } from '../src/context/DeviceContext'
import type { IntervalConfig, MachineSession, MachineType, TrainMode } from '../src/types'
import { intervalProgress, nativeCardioMinimum, trainingGoal } from '../src/utils/trainingGoals'
import { emptySamples, finishCardioWorkout, sampleCardio } from '../src/utils/cardioWorkout'

export interface TrainingSettings {
  course?: Course
  scenicUrl?: string
  scenicSegments?: import('./exploreCatalog').Segment[]
  powerWatts?: number
  mode: TrainMode
  /** Guidance targets only. Program steps do not send commands to the machine. */
  program?: CustomProgram
  /** Optional local stop goal for free training. The API has no calorie mode. */
  calories?: number
  distance: number
  seconds: number
  interval: IntervalConfig
}

type Session = {
  id: string
  startedAt: string
  owner: ReturnType<typeof getMachineSessionOwner>
  machine: MachineType
  deviceId: string
  bluetoothName?: string
  settings: TrainingSettings
  classification: ReturnType<typeof classify>
}

const emptyMetrics: DeviceMetrics = {}
const lostConnection = '器械连接已断开。请检查器械是否停止。'
const pauseFailed = '未能确认暂停，请在器械面板暂停后确认'
type Phase = {
  state: 'idle' | 'running' | 'paused'
  active?: Session
  pendingRecord?: MachineSession
  ending?: 'stopping' | 'short' | 'done'
  hardwarePause?: boolean
}

function progressFor(settings: TrainingSettings, metrics: DeviceMetrics, elapsed: number, total: number) {
  return settings.mode === 'free' && settings.calories
    ? calorieProgress(settings.calories, metrics.calories)
    : trainingGoal(settings.mode, elapsed, metrics.distance ?? 0, settings.seconds, settings.distance, total)
}

// A console can reset its cumulative data one notification before reporting STOP.
function countersReset(previous: DeviceMetrics, next: DeviceMetrics) {
  return (next.elapsedTime === 0 && (previous.elapsedTime ?? 0) > 0)
    || (next.distance === 0 && (previous.distance ?? 0) > 0)
}

export function useMachineWorkout(machine: MachineType | undefined, settings: TrainingSettings, sessionExpired = false) {
  const { devices, startDevice, stopDevice } = useDevices()
  const [phase, setPhase] = useState<Phase>({ state: 'idle' })
  const { state, active, pendingRecord } = phase
  // Invalidate callbacks from the previous pause immediately, even before React renders.
  const latestPhase = useRef(phase)
  const transition = useCallback((next: Phase) => {
    latestPhase.current = next
    setPhase(next)
  }, [])
  const [stopConfirmed, setStopConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [countdown, setCountdown] = useState(0)
  const [waitingForStart, setWaitingForStart] = useState(false)
  const [localElapsed, setLocalElapsed] = useState(0)
  const [snapshot, setSnapshot] = useState<DeviceMetrics>({})
  const [offsets, setOffsets] = useState<TreadmillCounterOffsets>({})
  const lastLive = useRef<DeviceMetrics>({})
  const [baseline, setBaseline] = useState<{
    previous: DeviceMetrics; counters?: object; totals: DeviceMetrics
  }>()
  const lastStatus = useRef<object | undefined>(undefined)
  const suppressPauseUntil = useRef(0)
  const [error, setError] = useState('')
  const [result, setResult] = useState<MachineSession>()
  const command = useRef(false)
  const starting = useRef<AbortController | undefined>(undefined)
  const autoFinishAttempted = useRef(false)
  const [extended, setExtended] = useState(false)
  const samples = useRef(emptySamples())
  const device = machine ? devices[machine] : undefined
  const liveHeartRate = workoutHeartRate(devices.heartRate, device)
  const current = useRef({ machine, devices, liveHeartRate })
  useLayoutEffect(() => { current.current = { machine, devices, liveHeartRate } }, [machine, devices, liveHeartRate])
  useLayoutEffect(() => {
    if (sessionExpired || !device?.connected) starting.current?.abort()
  }, [sessionExpired, device?.connected])
  const live = device?.metrics ?? emptyMetrics
  const telemetry = useMemo(() => applyTreadmillCounterOffsets(live, offsets), [live, offsets])
  const metrics = state === 'paused' || baseline ? snapshot : telemetry
  const elapsed = metrics.elapsedTime ?? (machine === 'treadmill' ? 0 : localElapsed)
  const config = active?.settings ?? settings
  const interval = intervalProgress(elapsed, config.interval)
  const [cursor, setCursor] = useState(initialStage)
  const course = config.course && active && !baseline
    ? courseProgress(config.course, cursor, elapsed, metrics.distance ?? 0) : undefined
  const nextCursor = course?.cursor
  useLayoutEffect(() => {
    if (!active) setCursor(initialStage)
    else if (state === 'running' && nextCursor && nextCursor.index !== cursor.index) setCursor(nextCursor)
  }, [active, state, nextCursor, cursor.index])
  const goal = course ?? progressFor(config, metrics, elapsed, interval.total)

  useEffect(() => {
    const listener = AppState.addEventListener('change', state => {
      if (state !== 'active') starting.current?.abort()
    })
    return () => { listener.remove(); starting.current?.abort() }
  }, [])

  useEffect(() => {
    if (state !== 'running' || !machine || phase !== latestPhase.current) return
    if (!device?.connected || device.deviceId !== active?.deviceId) {
      setBaseline(undefined)
      setSnapshot(lastLive.current)
      transition({ state: 'paused', active })
      setError(lostConnection)
      return
    }
    if (!baseline) {
      // Freeze only at a boundary. Don't commit a second render for every BLE packet.
      if ((device.statusSample?.state !== 'stopped' || device.statusSample === lastStatus.current)
        && !countersReset(lastLive.current, telemetry)) {
        lastLive.current = telemetry
      }
      return
    }
    // A resistance packet carries the old merged counters until the next 0x43.
    const counters = device.privateCardio ? device.counterSample : undefined
    if (device.privateCardio && (!counters || counters === baseline.counters)) return
    if (live === baseline.previous || (machine === 'treadmill' ? !live.speed || live.privateTreadmillActive === false
      : !Object.keys(live).length)) return
    setOffsets(previous => resumeTreadmillCounters(baseline.totals, counters?.metrics ?? live, previous))
    setBaseline(undefined)
    // A resumed treadmill owns its startup speed. Only a new user action can raise it.
  }, [phase, state, machine, live, device?.connected, device?.deviceId, device?.privateCardio, device?.counterSample,
    device?.statusSample, active, telemetry, baseline, transition])

  useEffect(() => {
    if (state !== 'running' || !machine || baseline) return
    const started = Date.now()
    let lastSample = 0
    const timer = setInterval(() => {
      const seconds = Math.floor((Date.now() - started) / 1000)
      if (seconds <= lastSample) return
      const increment = seconds - lastSample
      lastSample = seconds
      const source = current.current.devices[machine]
      if (source.connected && source.deviceId === active?.deviceId) {
        if (source.metrics.elapsedTime === undefined && machine !== 'treadmill') {
          setLocalElapsed(previous => previous + increment)
        }
        sampleCardio(samples.current, { ...source.metrics, heartRate: current.current.liveHeartRate })
      }
    }, 250)
    return () => clearInterval(timer)
  }, [state, machine, baseline, active?.deviceId])

  async function begin(resume: boolean) {
    if (phase !== latestPhase.current || state !== (resume ? 'paused' : 'idle')) return
    if (sessionExpired || !isCloudAuthed() || !machine || command.current || !devices[machine].connected || AppState.currentState !== 'active') return
    const owner = getMachineSessionOwner()
    if (resume && active?.owner.userId !== owner.userId) return
    const deviceId = devices[machine].deviceId
    if (!deviceId || (resume && (active?.deviceId !== deviceId || pendingRecord || phase.ending))) return
    const protocol = machine === 'treadmill' ? devices[machine].treadmillProtocol : undefined
    const controller = new AbortController()
    starting.current = controller
    command.current = true
    setBusy(true)
    setError('')
    try {
      // Leave the last countdown frame in place until the START wait takes over.
      if ((protocol === 'ftms' || (!resume && machine !== 'treadmill')) && !await startCountdown(controller.signal, seconds => {
        if (seconds > 0) setCountdown(seconds)
      })) return
      if (controller.signal.aborted || AppState.currentState !== 'active') return
      // The session may have been cleared before React received the expiry event.
      if (!isCloudAuthed() || getMachineSessionOwner().userId !== owner.userId) return
      if (current.current.machine !== machine || !current.current.devices[machine].connected
        || current.current.devices[machine].deviceId !== deviceId) throw new Error('器械连接已断开。')
      const before = current.current.devices[machine].metrics
      const bluetoothName = current.current.devices[machine].bluetoothName
      const counters = current.current.devices[machine].counterSample
      lastStatus.current = current.current.devices[machine].statusSample
      // Only the local FTMS countdown can be cancelled. Once START has been sent,
      // keep tracking the real machine through backgrounding or session expiry.
      starting.current = undefined
      setWaitingForStart(true)
      setCountdown(0)
      await startDevice(machine, !resume, setCountdown)
      suppressPauseUntil.current = resume ? Date.now() + 3000 : 0
      if (!resume) {
        setStopConfirmed(false)
        setResult(undefined)
        autoFinishAttempted.current = false
        setExtended(false)
        setLocalElapsed(0)
        setSnapshot({})
        lastLive.current = {}
        setOffsets({})
        samples.current = emptySamples()
      }
      setBaseline({ previous: before, counters, totals: resume ? snapshot : {} })
      transition({ state: 'running', active: resume ? active
        : { id: randomUUID(), startedAt: new Date().toISOString(), owner, machine, deviceId, bluetoothName, settings, classification: classify(settings) } })
    } catch {
      // Stay on the start or paused screen when the device did not confirm START.
      const source = current.current.devices[machine]
      if (!source.connected || source.deviceId !== deviceId) setError(lostConnection)
    } finally {
      starting.current = undefined
      setWaitingForStart(false)
      setCountdown(0)
      command.current = false
      setBusy(false)
    }
  }

  function confirmPause() {
    if (!active || state !== 'running' || phase !== latestPhase.current) return
    const source = current.current.devices[active.machine]
    if (!source.connected || source.deviceId !== active.deviceId) return
    setBaseline(undefined)
    const frozen = countersReset(lastLive.current, metrics) ? lastLive.current : metrics
    setSnapshot(frozen)
    lastLive.current = frozen
    setError('')
    transition({ state: 'paused', active })
  }

  async function pause() {
    if (!machine || !active || command.current || state !== 'running' || phase !== latestPhase.current) return
    command.current = true
    setBusy(true)
    setError('')
    try {
      await stopDevice(machine, true, active.deviceId)
      confirmPause()
    } catch {
      if (phase === latestPhase.current) setError(pauseFailed)
    } finally {
      command.current = false
      setBusy(false)
    }
  }

  async function finish(reason: 'manual' | 'goal' | 'device') {
    if (!active || command.current || phase !== latestPhase.current || phase.ending) return
    if (reason === 'goal' && (state !== 'running' || !goal.reached)) return
    if (reason === 'manual' && state !== 'paused') return
    const finalMetrics = reason === 'device' ? lastLive.current : metrics
    const finalElapsed = finalMetrics.elapsedTime ?? elapsed
    const finalGoal = config.course
      ? courseProgress(config.course, cursor, finalElapsed, finalMetrics.distance ?? 0)
      : progressFor(config, finalMetrics, finalElapsed, interval.total)
    command.current = true
    setBusy(true)
    setError('')
    try {
      setBaseline(undefined)
      transition({ state: 'paused', active, pendingRecord, ending: 'stopping' })
      setSnapshot(finalMetrics)
      const { record: finished, stopUnconfirmed } = await finishCardioWorkout({
        workout: active, machine: active.machine, mode: config.mode, elapsed: finalElapsed, metrics: finalMetrics,
        samples: samples.current, target: finalGoal.target, rounds: config.interval.rounds,
        reached: finalGoal.reached, pendingRecord,
        stoppedByDevice: reason === 'device', minimum: nativeCardioMinimum,
        device: current.current.devices[active.machine], stopDevice,
      })
      const record = pendingRecord ?? (finished && {
        ...finished, ...active.classification,
        completed: config.course ? finalGoal.reached : finished.completed,
      })
      if (!pendingRecord && !stopUnconfirmed) setStopConfirmed(true)
      if (stopUnconfirmed) Alert.alert(i18n.t('未能确认器械停止，请使用器械面板停止'))
      if (!record) {
        transition({ state: 'paused', active, ending: 'short' })
        return
      }
      transition({ state: 'paused', active, pendingRecord: record, ending: 'stopping' })
      const saved = await saveSession(record, active.owner)
      if (active.owner.userId === getMachineSessionOwner().userId) setResult(saved)
      transition({ state: 'idle', ending: 'done' })
    } catch {
      transition({ state: 'paused', active, pendingRecord: latestPhase.current.pendingRecord })
      setError('保存失败，请重试')
    } finally {
      command.current = false
      setBusy(false)
    }
  }

  function acknowledgeShort() {
    if (phase === latestPhase.current && phase.ending === 'short' && !command.current) {
      transition({ state: 'idle', ending: 'done' })
    }
  }

  // Consume only fresh status reports from this session. STOP can precede
  // the first data packet. Never echo panel actions back over BLE.
  const finishFromPanel = useEffectEvent(() => finish('device'))
  useEffect(() => {
    const sample = device?.statusSample
    if (!sample || sample === lastStatus.current || !active || busy || command.current || phase !== latestPhase.current
      || !device?.connected || device.deviceId !== active.deviceId || phase.ending || pendingRecord) return
    if (baseline && sample.state !== 'stopped') return
    lastStatus.current = sample
    if (sample.state === 'stopped') {
      if (state === 'running' || phase.hardwarePause || machine === 'treadmill') void finishFromPanel()
    } else if (machine === 'treadmill' && sample.state === 'paused' && state === 'running'
      && Date.now() >= suppressPauseUntil.current) {
      setSnapshot(lastLive.current)
      setError('')
      transition({ state: 'paused', active, hardwarePause: true })
    } else if (sample.state === 'running' && phase.hardwarePause && live.speed && !sessionExpired) {
      setOffsets(previous => resumeTreadmillCounters(snapshot, live, previous))
      transition({ state: 'running', active })
    }
  }, [phase, active, device?.statusSample, device?.connected, device?.deviceId, machine, baseline,
    live, pendingRecord, sessionExpired, snapshot, state, transition, busy])

  const askAtGoal = active?.classification.sportTypeCode === 2 || !!config.powerWatts
  const finishGoal = useEffectEvent(() => finish('goal'))
  useEffect(() => {
    if (!askAtGoal && phase === latestPhase.current && !sessionExpired && active && state === 'running' && !baseline && goal.reached
      && !command.current && !autoFinishAttempted.current && isCloudAuthed()) {
      autoFinishAttempted.current = true
      void finishGoal()
    }
  }, [phase, active, state, goal.reached, baseline, busy, sessionExpired, askAtGoal])

  return {
    voiceState: sessionExpired ? 'idle' : stopConfirmed ? 'end'
      : phase.ending || pendingRecord || error === lostConnection ? 'waiting' : state,
    goalDue: askAtGoal && !!active && !sessionExpired && !extended && state === 'running'
      && !baseline && goal.reached && !busy,
    continueGoal: () => setExtended(true),
    endGoal: () => finish('goal'),
    active: Boolean(active), deviceId: active?.deviceId, state, busy, preparing: Boolean(baseline),
    ending: phase.ending, acknowledgeShort,
    countdown, waitingForStart, cancelStart: () => starting.current?.abort(), retrySave: Boolean(pendingRecord),
    elapsed, metrics, liveHeartRate, goal, course, interval, error, result, clearResult: () => setResult(undefined), begin, pause,
    confirmPanelPause: state === 'running' && error === pauseFailed && !busy
      ? () => { if (!command.current) confirmPause() } : undefined,
    finish: (_manual: false) => finish('manual'),
  }
}
