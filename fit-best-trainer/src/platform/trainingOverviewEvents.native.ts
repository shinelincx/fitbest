import { subscribeDeviceForeground } from './deviceRuntime'

export function subscribeOverview(refresh: () => void, _storageChanged: (event: StorageEvent) => void) {
  return subscribeDeviceForeground(refresh)
}
