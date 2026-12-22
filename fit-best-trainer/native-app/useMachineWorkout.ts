import { randomUUID } from 'expo-crypto'
import { useEffect, useRef, useState } from 'react'
import { getMachineSessionOwner, saveSession } from '../src/api'
import type { DeviceMetrics } from '../src/ble/ftms'
import { applyTreadmillCounterOffsets, resumeTreadmillCounters, type TreadmillCounterOffsets } from '../src/ble/treadmillCounters'
import { useDevices } from '../src/context/DeviceContext'
import type { IntervalConfig, MachineSession, MachineType, TrainMode } from '../src/types'
import { canSaveCardioWorkout, intervalProgress, trainingGoal } from '../src/utils/trainingGoals'

export interface TrainingSettings {
  mode: TrainMode
  distance: number
  seconds: number
  interval: IntervalConfig
}

type Session = {
  id: string
  startedAt: string
  owner: ReturnType<typeof getMachineSessionOwner>
  machine: MachineType
  settings: TrainingSettings
}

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
  const savedResult = useRef<MachineSession | undefined>(undefined)
  const samples = useRef(emptySamples())
  const current = useRef({ machine, devices })
  current.current = { machine, devices }
  const live = machine ? devices[machine].metrics : {}
  const telemetry = applyTreadmillCounterOffsets(live, offsets)
  const metrics = state === 'paused' || baseline ? snapshot : telemetry
  const distance = metrics.distance ?? 0
  const elapsed = metrics.elapsedTime ?? (machine === 'treadmill' ? 0 : localElapsed)
  const config = active?.settings ?? settings
  const interval = intervalProgress(elapsed, config.interval)
  const goal = trainingGoal(config.mode, elapsed, distance, config.seconds, config.distance, interval.total)

  useEffect(() => {
    if (state !== 'running' || !machine) return
    if (!devices[machine].connected) {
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
      && live.speed !== previousSpeed && live.incline !== undefined && !command.current) {
      command.current = true
      setBusy(true)
      void setTreadmillTargets(previousSpeed, live.incline).catch(() => {
        setError('未能恢复暂停前的速度，请使用器械面板调节')
      }).finally(() => { command.current = false; setBusy(false) })
    }
  }, [state, machine, live, machine ? devices[machine].connected : false, offsets, baseline, setTreadmillTargets])

  useEffect(() => {
    if (state !== 'running' || !machine || baseline) return
    const started = Date.now()
    const initial = localElapsed
    let lastSample = 0
    const timer = setInterval(() => {
      const seconds = Math.floor((Date.now() - started) / 1000)
      setLocalElapsed(initial + seconds)
      if (seconds <= lastSample) return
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
  }, [state, machine, Boolean(baseline)])

  useEffect(() => {
    if (!baseline) return
    const timer = setTimeout(() => setError('还未收到器械运动数据。请检查器械状态，必要时可结束训练。'), 8000)
    return () => clearTimeout(timer)
  }, [baseline])

  async function waitForStart() {
    for (let remaining = 3; remaining > 0; remaining--) {
      setCountdown(remaining)
      await new Promise(resolve => setTimeout(resolve, 1000))
    }
    setCountdown(0)
  }

  async function begin(resume: boolean) {
    if (!machine || command.current || !devices[machine].connected) return
    command.current = true
    setBusy(true)
    setError('')
    try {
      await waitForStart()
      if (current.current.machine !== machine || !current.current.devices[machine].connected) throw new Error('器械连接已断开。')
      if (!resume) {
        setActive({ id: randomUUID(), startedAt: new Date().toISOString(), owner: getMachineSessionOwner(), machine, settings })
        setResult(undefined)
        setLocalElapsed(0)
        setSnapshot({})
        setOffsets({})
        savedResult.current = undefined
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
      if (devices[active.machine].connected) await stopDevice(active.machine)
      setBaseline(undefined)
      setState('paused')
      setSnapshot(metrics)
      if (!savedResult.current && !canSaveCardioWorkout(active.machine, elapsed, distance, metrics)) {
        setError('未达到最低记录条件，本次训练未保存')
        setActive(undefined)
        setState('idle')
        return
      }
      const averages = samples.current
      const avg = (key: keyof typeof averages) => averages[key].count ? averages[key].sum / averages[key].count : 0
      const record = savedResult.current ?? {
        id: active.id, date: active.startedAt, endedAt: new Date().toISOString(), machine: active.machine,
        mode: config.mode, durationSec: Math.round(elapsed), distanceM: Math.round(distance),
        avgSpeed: elapsed > 0 && distance > 0 ? distance * 3.6 / elapsed : avg('speed'),
        cadence: Math.round(avg('cadence')), power: Math.round(avg('power')),
        calories: Math.round(metrics.calories ?? 0), avgHr: Math.round(avg('heartRate')),
        target: config.mode === 'interval' ? config.interval.rounds : goal.target || undefined,
        completed: completed || config.mode === 'free',
      }
      savedResult.current = record
      setResult(await saveSession(record, active.owner))
      setActive(undefined)
      setState('idle')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '训练结束失败，请重试。')
    } finally {
      command.current = false
      setBusy(false)
    }
  }

  useEffect(() => {
    if (active && state === 'running' && !baseline && goal.reached && !command.current) void finish(true)
  }, [active, state, goal.reached, baseline, busy])

  return { active: Boolean(active), state, busy, preparing: Boolean(baseline), countdown, elapsed, metrics, goal, interval, error, result, clearResult: () => setResult(undefined), begin, pause, finish }
}
