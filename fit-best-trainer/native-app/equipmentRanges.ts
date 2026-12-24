import { useDevices } from '../src/context/DeviceContext'
import { isResistanceDisabled } from '../src/api/machineNavigation'
import type { TreadmillLimits, TreadmillRange } from '../src/ble/privateTreadmill'
import type { MachineType } from '../src/types'

export function controlRanges(machine: MachineType, { devices, machineNavigation }: ReturnType<typeof useDevices>):
  TreadmillLimits & { resistance?: TreadmillRange } {
  const device = devices[machine]
  if (!device.connected) return {}
  if (machine === 'treadmill') return device.treadmillLimits ?? {}
  if (!device.resistanceRange || isResistanceDisabled(machineNavigation, device.name)) return {}
  return { resistance: device.resistanceRange }
}

export function useHasEquipmentControls(machine: MachineType) {
  const { speed, incline, resistance } = controlRanges(machine, useDevices())
  return Boolean(speed || incline || resistance)
}
