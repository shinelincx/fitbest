import { randomUUID } from 'expo-crypto'
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Alert, AppState } from 'react-native'
import i18n from '../src/i18n'
import { startCountdown } from './startCountdown'
import { calorieProgress } from './goalTarget'
import { workoutHeartRate } from './workoutHeartRate'
import { getMachineSessionOwner, saveSession } from '../src/api'
import { isCloudAuthed } from '../src/utils/auth'
import type { DeviceMetrics } from '../src/ble/ftms'
import { applyTreadmillCounterOffsets, resumeTreadmillCounters, type TreadmillCounterOffsets } from '../src/ble/treadmillCounters'
import { useDevices } from '../src/context/DeviceContext'
import type { IntervalConfig, MachineSession, MachineType, TrainMode } from '../src/types'
import { intervalProgress, trainingGoal } from '../src/utils/trainingGoals'
import { emptySamples, finishCardioWorkout, sampleCardio } from '../src/utils/cardioWorkout'

export interface TrainingSettings {
  mode: TrainMode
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
  settings: TrainingSettings
}

const emptyMetrics: DeviceMetrics = {}
const lostConnection = '器械连接已断开。请检查器械是否停止。'
const pauseFailed = '未能确认暂停，请在器械面板暂停后确认'
type Phase = {
  state: 'idle' | 'running' | 'paused'
  active?: Session
  pendingRecord?: MachineSession
}

export function useMachineWorkout(machine: MachineType | undefined, settings: TrainingSettings, sessionExpired = false) {
  const { devices, startDevice, stopDevice, setTreadmillTargets } = useDevices()
  const [phase, setPhase] = useState<Phase>({ state: 'idle' })
  const { state, active, pendingRecord } = phase
  // Invalidate callbacks from the previous pause immediately, even before React renders.
  const latestPhase = useRef(phase)
  const transition = useCallback((next: Phase) => {
    latestPhase.current = next
    setPhase(next)
  }, [])
  const [busy, setBusy] = useState(false)
  const [countdown, setCountdown] = useState(0)
  const [waitingForStart, setWaitingForStart] = useState(false)
  const [localElapsed, setLocalElapsed] = useState(0)
  const [snapshot, setSnapshot] = useState<DeviceMetrics>({})
  const [offsets, setOffsets] = useState<TreadmillCounterOffsets>({})
  const [baseline, setBaseline] = useState<{ previous: DeviceMetrics; totals: DeviceMetrics; resumed: boolean }>()
  const [error, setError] = useState('')
  const [result, setResult] = useState<MachineSession>()
  const command = useRef(false)
  const starting = useRef<AbortController | undefined>(undefined)
  const autoFinishAttempted = useRef(false)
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
  const distance = metrics.distance ?? 0
  const elapsed = metrics.elapsedTime ?? (machine === 'treadmill' ? 0 : localElapsed)
  const config = active?.settings ?? settings
  const interval = intervalProgress(elapsed, config.interval)
  const goal = config.mode === 'free' && config.calories
    ? calorieProgress(config.calories, metrics.calories)
    : trainingGoal(config.mode, elapsed, distance, config.seconds, config.distance, interval.total)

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
      transition({ state: 'paused', active })
      setError(lostConnection)
      return
    }
    if (!baseline) {
      setSnapshot(telemetry)
      return
    }
    if (live === baseline.previous || (machine === 'treadmill' ? !live.speed || live.privateTreadmillActive === false
      : !Object.keys(live).length)) return
    setOffsets(previous => resumeTreadmillCounters(baseline.totals, live, previous))
    setBaseline(undefined)
    const previousSpeed = baseline.totals.speed
    if (!sessionExpired && baseline.resumed && machine === 'treadmill' && live.privateTreadmillActive && previousSpeed
      && isCloudAuthed()
      && live.speed !== previousSpeed && live.incline !== undefined && !command.current && AppState.currentState === 'active') {
      command.current = true
      setBusy(true)
      void setTreadmillTargets(previousSpeed, live.incline).catch(() => undefined)
        .finally(() => { command.current = false; setBusy(false) })
    }
  }, [phase, state, machine, live, device?.connected, device?.deviceId, active, telemetry, baseline, setTreadmillTargets, sessionExpired, transition])

  useEffect(() => {
    if (state !== 'running' || !machine || baseline) return
    const started = Date.now()
    let lastSample = 0
    const timer = setInterval(() => {
      const seconds = Math.floor((Date.now() - started) / 1000)
      if (seconds <= lastSample) return
      const increment = seconds - lastSample
      setLocalElapsed(previous => previous + increment)
      lastSample = seconds
      const source = current.current.devices[machine]
      if (source.connected && source.deviceId === active?.deviceId) {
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
    if (!deviceId || (resume && (active?.deviceId !== deviceId || pendingRecord))) return
    const protocol = machine === 'treadmill' ? devices[machine].treadmillProtocol : undefined
    const controller = new AbortController()
    starting.current = controller
    command.current = true
    setBusy(true)
    setError('')
    try {
      // Leave the last countdown frame in place until the START wait takes over.
      if (protocol === 'ftms' && !await startCountdown(controller.signal, seconds => {
        if (seconds > 0) setCountdown(seconds)
      })) return
      if (controller.signal.aborted || AppState.currentState !== 'active') return
      // The session may have been cleared before React received the expiry event.
      if (!isCloudAuthed() || getMachineSessionOwner().userId !== owner.userId) return
      if (current.current.machine !== machine || !current.current.devices[machine].connected
        || current.current.devices[machine].deviceId !== deviceId) throw new Error('器械连接已断开。')
      const before = current.current.devices[machine].metrics
      // Only the local FTMS countdown can be cancelled. Once START has been sent,
      // keep tracking the real machine through backgrounding or session expiry.
      starting.current = undefined
      setWaitingForStart(true)
      setCountdown(0)
      await startDevice(machine, !resume, setCountdown)
      if (!resume) {
        setResult(undefined)
        autoFinishAttempted.current = false
        setLocalElapsed(0)
        setSnapshot({})
        setOffsets({})
        samples.current = emptySamples()
      }
      setBaseline({ previous: before, totals: resume ? snapshot : {}, resumed: resume })
      transition({ state: 'running', active: resume ? active
        : { id: randomUUID(), startedAt: new Date().toISOString(), owner, machine, deviceId, settings } })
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
    setSnapshot(metrics)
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

  async function finish(automatic: boolean) {
    if (!active || command.current || phase !== latestPhase.current) return
    if (automatic ? state !== 'running' || !goal.reached : state !== 'paused') return
    command.current = true
    setBusy(true)
    setError('')
    try {
      setBaseline(undefined)
      transition({ state: 'paused', active, pendingRecord })
      setSnapshot(metrics)
      const { record, stopUnconfirmed } = await finishCardioWorkout({
        workout: active, machine: active.machine, mode: config.mode, elapsed, metrics,
        samples: samples.current, target: goal.target, rounds: config.interval.rounds,
        reached: goal.reached, pendingRecord,
        device: current.current.devices[active.machine], stopDevice,
      })
      if (stopUnconfirmed) Alert.alert(i18n.t('未能确认器械停止，请使用器械面板停止'))
      if (!record) {
        setError('未达到最低记录条件，本次训练未保存')
        transition({ state: 'idle' })
        return
      }
      transition({ state: 'paused', active, pendingRecord: record })
      setResult(await saveSession(record, active.owner))
      transition({ state: 'idle' })
    } catch {
      setError('保存失败，请重试')
    } finally {
      command.current = false
      setBusy(false)
    }
  }

  const finishGoal = useEffectEvent(() => finish(true))
  useEffect(() => {
    if (!sessionExpired && active && state === 'running' && !baseline && goal.reached
      && !command.current && !autoFinishAttempted.current && isCloudAuthed()) {
      autoFinishAttempted.current = true
      void finishGoal()
    }
  }, [active, state, goal.reached, baseline, busy, sessionExpired])

  return {
    active: Boolean(active), deviceId: active?.deviceId, state, busy, preparing: Boolean(baseline),
    countdown, waitingForStart, cancelStart: () => starting.current?.abort(), retrySave: Boolean(pendingRecord),
    elapsed, metrics, liveHeartRate, goal, interval, error, result, clearResult: () => setResult(undefined), begin, pause,
    confirmPanelPause: state === 'running' && error === pauseFailed && !busy
      ? () => { if (!command.current) confirmPause() } : undefined,
    finish: (_manual: false) => finish(false),
  }
}
