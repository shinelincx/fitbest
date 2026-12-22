import { AppState } from 'react-native'

export const hasFitBestDevicePicker = true

export function subscribeDeviceForeground(listener: () => void) {
  const subscription = AppState.addEventListener('change', state => {
    if (state === 'active') listener()
  })
  return () => subscription.remove()
}
