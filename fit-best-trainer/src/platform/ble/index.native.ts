import { ReactNativeBleTransport } from './reactNativeTransport'
import type { BleAdapter } from './types'

export const nativeBleTransport = new ReactNativeBleTransport()
export const bleAdapter: BleAdapter = {
  isSupported: () => true,
  cancelScan: () => nativeBleTransport.stopScan(),
  connect: (device, onDisconnect, isCancelled) => nativeBleTransport.connect(device, onDisconnect, isCancelled),
  async requestDevice() {
    throw new Error('请使用 FitBest 的蓝牙设备选择面板。')
  },
}

export const ble = bleAdapter
export default ble
export { toDataView, toUint8Array } from './data'
export type { BleAdapter, BleCharacteristic, BleConnection, BleDeviceRef, BleScanOptions } from './types'
