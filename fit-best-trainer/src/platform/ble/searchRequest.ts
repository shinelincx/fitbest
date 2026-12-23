import type { BleDeviceRef } from './types'

export interface BluetoothSearchRequest {
  quickStart?: boolean
  allowUnfiltered?: boolean
  autoSelect?: boolean
  deviceTypeLabel?: (device: BleDeviceRef) => string | undefined
  matches: (device: BleDeviceRef, services: string[]) => boolean
  finish: (device: BleDeviceRef | null, error?: unknown) => void
}
