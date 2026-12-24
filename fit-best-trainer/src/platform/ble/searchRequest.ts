import type { BleDeviceRef } from './types'

export interface BluetoothSearchRequest {
  heartRate?: boolean
  quickStart?: boolean
  allowUnfiltered?: boolean
  autoSelect?: boolean
  isInUse?: (device: BleDeviceRef) => boolean
  deviceTypeLabel?: (device: BleDeviceRef) => string | undefined
  matches: (device: BleDeviceRef, services: string[]) => boolean
  finish: (device: BleDeviceRef | null, error?: unknown) => void
}
