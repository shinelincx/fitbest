import { useLayoutEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { useDevices } from '../src/context/DeviceContext'
import type { MachineType } from '../src/types'
import { trackAdjustment, type AdjustmentTarget } from './equipmentAdjustment'
import { createResistanceQueue } from './resistanceQueue'
import type { EquipmentHold } from './equipmentHold'

export function useEquipmentAdjustment(machine: MachineType, disabled: boolean, panelOpen: boolean) {
  const { devices, setResistanceTarget, setTreadmillTargets, setFtmsTreadmillTarget } = useDevices()
  const { connected, deviceId, metrics, treadmillProtocol, resistanceSample, running } = devices[machine]
  const [pending, setPending] = useState<AdjustmentTarget>()
  const [tracker] = useState(() => trackAdjustment(setPending))
  const [resistance] = useState(() => createResistanceQueue(value =>
    setPending(value === undefined ? undefined : { field: 'resistance', value })))
  const blocked = disabled || !connected || !running || !deviceId || metrics.privateTreadmillActive === false
  const live = useRef(metrics)
  useLayoutEffect(() => tracker.cancel, [tracker, blocked, machine, deviceId])
  useLayoutEffect(() => {
    live.current = metrics
    tracker.report(metrics)
  }, [tracker, metrics])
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
  }, [resistance, tracker, blocked, machine, deviceId, panelOpen])
  useLayoutEffect(() => {
    if (resistanceSample) resistance.report(resistanceSample)
  }, [resistance, resistanceSample])

  function commit(field: AdjustmentTarget['field'], value: number, hold?: EquipmentHold) {
    if (blocked || !panelOpen || AppState.currentState !== 'active') return
    if (field === 'resistance') {
      if (machine === 'treadmill' || metrics.resistance === undefined) return
      resistance.request(value, metrics.resistance, (target, current) =>
        setResistanceTarget(machine, target, () => current() && AppState.currentState === 'active'), hold)
    } else if (machine === 'treadmill' && metrics.speed) {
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
    }
  }
  return {
    disabled: blocked, pending, commit,
    target: () => machine === 'treadmill' ? tracker.target()?.value : resistance.target(),
    cancelPending: () => { tracker.cancel(); resistance.cancel() },
  }
}
