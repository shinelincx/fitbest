import { randomUUID } from 'expo-crypto'
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { startCountdown } from './startCountdown'
import { calorieProgress } from './goalTarget'
import { getMachineSessionOwner, saveSession } from '../src/api'
import type { DeviceMetrics } from '../src/ble/ftms'
import { applyTreadmillCounterOffsets, resumeTreadmillCounters, type TreadmillCounterOffsets } from '../src/ble/treadmillCounters'
import { useDevices } from '../src/context/DeviceContext'
import type { IntervalConfig, MachineSession, MachineType, TrainMode } from '../src/types'
import { canSaveCardioWorkout, intervalProgress, trainingGoal } from '../src/utils/trainingGoals'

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

function emptySamples() {
  return {
    speed: { sum: 0, count: 0 }, cadence: { sum: 0, count: 0 },
    power: { sum: 0, count: 0 }, heartRate: { sum: 0, count: 0 },
  }
}

export function useMachineWorkout(machine: MachineType | undefined, settings: TrainingSettings) {
  const { devices, startDevice, stopDevice, setTreadmillTargets } = useDevices()
  const [state, setState] = useState<'idle' | 'running' | 'paused'>('idle')
  const [active, setActive] = useState<Session>()
  const [busy, setBusy] = useState(false)
  const [countdown, setCountdown] = useState(0)
  const [localElapsed, setLocalElapsed] = useState(0)
  const [snapshot, setSnapshot] = useState<DeviceMetrics>({})
  const [offsets, setOffsets] = useState<TreadmillCounterOffsets>({})
  const [baseline, setBaseline] = useState<{ previous: DeviceMetrics; totals: DeviceMetrics; resumed: boolean }>()
  const [error, setError] = useState('')
  const [result, setResult] = useState<MachineSession>()
  const command = useRef(false)
  const starting = useRef<AbortController | undefined>(undefined)
  const autoFinishAttempted = useRef(false)
  const [pendingRecord, setPendingRecord] = useState<MachineSession>()
  const samples = useRef(emptySamples())
  const current = useRef({ machine, devices })
  useLayoutEffect(() => { current.current = { machine, devices } }, [machine, devices])
  const device = machine ? devices[machine] : undefined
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
    if (state !== 'running' || !machine) return
    if (!device?.connected || device.deviceId !== active?.deviceId) {
      setBaseline(undefined)
      setState('paused')
      setError('器械连接已断开。请检查器械是否停止。')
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
    if (baseline.resumed && machine === 'treadmill' && live.privateTreadmillActive && previousSpeed
      && live.speed !== previousSpeed && live.incline !== undefined && !command.current && AppState.currentState === 'active') {
      command.current = true
      setBusy(true)
      void setTreadmillTargets(previousSpeed, live.incline).catch(() => {
        setError('未能恢复暂停前的速度，请使用器械面板调节')
      }).finally(() => { command.current = false; setBusy(false) })
    }
  }, [state, machine, live, device?.connected, device?.deviceId, active?.deviceId, telemetry, baseline, setTreadmillTargets])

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
      const currentMetrics = current.current.devices[machine].metrics
      const heartRate = current.current.devices.heartRate.metrics.heartRate ?? currentMetrics.heartRate
      for (const key of ['speed', 'cadence', 'power', 'heartRate'] as const) {
        const value = key === 'heartRate' ? heartRate : currentMetrics[key]
        if (value === undefined || !Number.isFinite(value) || value < 0 || (key === 'heartRate' && value === 0)) continue
        const field = samples.current[key]
        field.sum += value
        field.count += 1
      }
    }, 250)
    return () => clearInterval(timer)
  }, [state, machine, baseline])

  useEffect(() => {
    if (!baseline) return
    const timer = setTimeout(() => setError('还未收到器械运动数据。请检查器械状态，必要时可结束训练。'), 8000)
    return () => clearTimeout(timer)
  }, [baseline])

  async function begin(resume: boolean) {
    if (!machine || command.current || !devices[machine].connected || AppState.currentState !== 'active') return
    const deviceId = devices[machine].deviceId
    if (!deviceId || (resume && (active?.deviceId !== deviceId || pendingRecord))) return
    const controller = new AbortController()
    starting.current = controller
    command.current = true
    setBusy(true)
    setError('')
    try {
      if (!await startCountdown(controller.signal, setCountdown) || controller.signal.aborted || AppState.currentState !== 'active') return
      if (current.current.machine !== machine || !current.current.devices[machine].connected
        || current.current.devices[machine].deviceId !== deviceId) throw new Error('器械连接已断开。')
      if (!resume) {
        setActive({ id: randomUUID(), startedAt: new Date().toISOString(), owner: getMachineSessionOwner(), machine, deviceId, settings })
        setResult(undefined)
        autoFinishAttempted.current = false
        setLocalElapsed(0)
        setSnapshot({})
        setOffsets({})
        setPendingRecord(undefined)
        samples.current = emptySamples()
      }
      const before = current.current.devices[machine].metrics
      await startDevice(machine, !resume)
      setBaseline({ previous: before, totals: resume ? snapshot : {}, resumed: resume })
      setState('running')
    } catch (reason) {
      if (!resume) setActive(undefined)
      setError(reason instanceof Error ? reason.message : '器械未响应，请重试。')
    } finally {
      starting.current = undefined
      command.current = false
      setBusy(false)
    }
  }

  async function pause() {
    if (!machine || !active || command.current || state !== 'running') return
    command.current = true
    setBusy(true)
    setError('')
    try {
      await stopDevice(machine, true)
      setBaseline(undefined)
      setSnapshot(metrics)
      setState('paused')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '未能暂停器械，请重试。')
    } finally {
      command.current = false
      setBusy(false)
    }
  }

  async function finish(completed: boolean) {
    if (!active || command.current) return
    command.current = true
    setBusy(true)
    setError('')
    try {
      if (!pendingRecord && devices[active.machine].connected && devices[active.machine].deviceId === active.deviceId) {
        await stopDevice(active.machine)
      }
      setBaseline(undefined)
      setState('paused')
      setSnapshot(metrics)
      if (!pendingRecord && !canSaveCardioWorkout(active.machine, elapsed, distance, metrics)) {
        setError('未达到最低记录条件，本次训练未保存')
        setActive(undefined)
        setState('idle')
        return
      }
      const averages = samples.current
      const avg = (key: keyof typeof averages) => averages[key].count ? averages[key].sum / averages[key].count : 0
      const record = pendingRecord ?? {
        id: active.id, date: active.startedAt, endedAt: new Date().toISOString(), machine: active.machine,
        mode: config.mode, durationSec: Math.round(elapsed), distanceM: Math.round(distance),
        avgSpeed: elapsed > 0 && distance > 0 ? distance * 3.6 / elapsed : avg('speed'),
        cadence: Math.round(avg('cadence')), power: Math.round(avg('power')),
        calories: Math.round(metrics.calories ?? 0), avgHr: Math.round(avg('heartRate')),
        target: config.mode === 'free' ? undefined : config.mode === 'interval' ? config.interval.rounds : goal.target || undefined,
        completed: completed || (config.mode === 'free' && !config.calories),
      }
      setPendingRecord(record)
      setResult(await saveSession(record, active.owner))
      setPendingRecord(undefined)
      setActive(undefined)
      setState('idle')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '训练结束失败，请重试。')
    } finally {
      command.current = false
      setBusy(false)
    }
  }

  const finishGoal = useEffectEvent(() => finish(true))
  useEffect(() => {
    if (active && state === 'running' && !baseline && goal.reached && !command.current && !autoFinishAttempted.current) {
      autoFinishAttempted.current = true
      void finishGoal()
    }
  }, [active, state, goal.reached, baseline, busy])

  return {
    active: Boolean(active), deviceId: active?.deviceId, state, busy, preparing: Boolean(baseline),
    countdown, cancelStart: () => starting.current?.abort(), retrySave: Boolean(pendingRecord),
    elapsed, metrics, goal, interval, error, result, clearResult: () => setResult(undefined), begin, pause, finish,
  }
}
