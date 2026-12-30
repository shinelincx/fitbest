import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { useDevices } from '../src/context/DeviceContext'
import type { MachineType } from '../src/types'
import { trackAdjustment, type AdjustmentTarget } from './equipmentAdjustment'
import { createResistanceQueue } from './resistanceQueue'
import type { EquipmentHold } from './equipmentHold'

import { controlRanges } from './equipmentRanges'
import type { courseProgress } from './course'

type Segment = Pick<ReturnType<typeof courseProgress>, 'cursor' | 'stage'>

export function useEquipmentAdjustment(machine: MachineType, disabled: boolean, panelOpen: boolean, segment?: Segment) {
  const context = useDevices()
  const { devices, setResistanceTarget, setTreadmillTargets, setFtmsTreadmillTarget } = context
  const { connected, deviceId, metrics, treadmillProtocol, resistanceSample, running } = devices[machine]
  const [pending, setPending] = useState<AdjustmentTarget>()
  const [tracker] = useState(() => trackAdjustment(setPending))
  const [resistance] = useState(() => createResistanceQueue(value =>
    setPending(value === undefined ? undefined : { field: 'resistance', value })))
  const blocked = (!panelOpen && !segment) || disabled || !connected || !running || !deviceId || metrics.privateTreadmillActive === false
  const index = segment?.cursor.index
  const intensity = segment?.stage?.intensity
  const applied = useRef<number | undefined>(undefined)
  const boundDevice = useRef<string | undefined>(undefined)
  const range = segment && machine !== 'treadmill' ? controlRanges(machine, context).resistance : undefined
  const speedRange = segment && machine === 'treadmill' ? controlRanges(machine, context).speed : undefined
  const live = useRef(metrics)
  const sendTreadmill = useCallback((field: 'speed' | 'incline', value: number, hold?: EquipmentHold) => {
    void tracker.apply({ field, value }, async current => {
      // A preceding step may have just been confirmed. Pair the new target
      // with the actual other reading, never a value captured on an old tap.
      const { speed, incline } = live.current
      const paired = treadmillProtocol === 'private'
      const allowed = () => current() && AppState.currentState === 'active' &&
        live.current.speed === speed && (!paired || live.current.incline === incline)
      if (!speed || !allowed()) throw new Error('Inactive treadmill')
      if (paired) {
        if (incline === undefined) throw new Error('Missing treadmill incline')
        await setTreadmillTargets(field === 'speed' ? value : speed, field === 'incline' ? value : incline, allowed)
      } else {
        await setFtmsTreadmillTarget(field, value, allowed)
      }
    }, hold)
  }, [tracker, treadmillProtocol, setTreadmillTargets, setFtmsTreadmillTarget])
  useLayoutEffect(() => tracker.cancel, [tracker, blocked, machine, deviceId, index])
  useLayoutEffect(() => {
    live.current = metrics
    tracker.report(metrics)
  }, [tracker, metrics])
  const manualPanel = panelOpen && !segment
  useLayoutEffect(() => {
    function suspend() {
      tracker.suspend()
      resistance.cancel()
    }
    const listener = AppState.addEventListener('change', state => {
      if (state !== 'active') suspend()
    })
    return () => {
      listener.remove()
      suspend()
    }
  }, [resistance, tracker, blocked, machine, deviceId, index, manualPanel])
  useLayoutEffect(() => {
    if (resistanceSample) resistance.report(resistanceSample)
  }, [resistance, resistanceSample])

  useLayoutEffect(() => {
    if (index === undefined) {
      applied.current = undefined
      boundDevice.current = undefined
      return
    }
    if (blocked || !deviceId || AppState.currentState !== 'active') return
    boundDevice.current ??= deviceId
    if (boundDevice.current !== deviceId || applied.current === index) return
    if (machine === 'treadmill') {
      const speed = metrics.speed
      if (!speedRange || !treadmillProtocol || !speed || speed <= 0 || !Number.isFinite(speed)
        || intensity?.metric !== 'speed_kmh' || intensity.min !== intensity.max) return
      if (treadmillProtocol === 'private' && (!metrics.privateTreadmillActive || !Number.isInteger(metrics.incline))) return
      const value = intensity.min
      const step = speedRange.step ?? .1
      const steps = (value - speedRange.min) / step
      if (!Number.isFinite(steps) || !Number.isFinite(speedRange.max) || step <= 0 || value <= 0 ||
        value < speedRange.min || value > speedRange.max || Math.abs(steps - Math.round(steps)) > 1e-6) return
      applied.current = index
      if (Math.abs(speed - value) > .005) sendTreadmill('speed', value)
      return
    }
    if (intensity?.metric !== 'level' || !range) return
    const from = metrics.resistance
    const { min, max } = intensity
    const step = range.step ?? 1
    if (from === undefined || ![from, min, max, range.min, range.max, step].every(Number.isFinite)
      || min > max || step <= 0 || from < range.min || from > range.max) return
    // Select the nearest supported step inside the prescribed interval, once per absolute stage.
    const low = Math.max(0, Math.ceil((min - range.min) / step - 1e-6))
    const high = Math.floor((Math.min(max, range.max) - range.min) / step + 1e-6)
    if (low > high) return
    applied.current = index
    if (from >= min && from <= max) return
    const value = Number((range.min + (from < min ? low : high) * step).toFixed(2))
    resistance.request(value, from, (target, current) =>
      setResistanceTarget(machine, target, () => current() && AppState.currentState === 'active'))
  }, [index, intensity, range, blocked, deviceId, machine, metrics, resistance, setResistanceTarget,
    speedRange, treadmillProtocol, sendTreadmill])

  function commit(field: AdjustmentTarget['field'], value: number, hold?: EquipmentHold) {
    if (blocked || !panelOpen || AppState.currentState !== 'active') return
    if (field === 'resistance') {
      if (machine === 'treadmill' || metrics.resistance === undefined) return
      resistance.request(value, metrics.resistance, (target, current) =>
        setResistanceTarget(machine, target, () => current() && AppState.currentState === 'active'), hold)
    } else if (machine === 'treadmill' && metrics.speed) {
      sendTreadmill(field, value, hold)
    }
  }
  return {
    disabled: blocked, pending, commit,
    target: () => machine === 'treadmill' ? tracker.target()?.value : resistance.target(),
    cancelPending: () => { tracker.cancel(); resistance.cancel() },
  }
}
