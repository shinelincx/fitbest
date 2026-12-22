import { Capacitor } from '@capacitor/core'
import { NATIVE_FOREGROUND_EVENT } from './runtime'

export const hasFitBestDevicePicker = Capacitor.isNativePlatform()

export function subscribeDeviceForeground(listener: () => void) {
  window.addEventListener(NATIVE_FOREGROUND_EVENT, listener)
  return () => window.removeEventListener(NATIVE_FOREGROUND_EVENT, listener)
}
