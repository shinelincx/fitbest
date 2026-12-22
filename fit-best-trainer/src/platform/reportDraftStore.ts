import { KeychainAccess, SecureStorage } from '@aparajita/capacitor-secure-storage'
import { Capacitor } from '@capacitor/core'

export function useSecureDraftStore() {
  const platform = Capacitor.getPlatform()
  if (platform !== 'android' && platform !== 'ios' && platform !== 'web') throw new Error('当前设备不支持安全暂存')
  return platform !== 'web'
}

export const reportDraftStore = {
  get: (key: string) => SecureStorage.get(key, false, false),
  set: (key: string, value: Parameters<typeof SecureStorage.set>[1]) =>
    SecureStorage.set(key, value, false, false, KeychainAccess.whenUnlockedThisDeviceOnly),
  remove: (key: string) => SecureStorage.remove(key, false),
  uuid: () => crypto.randomUUID(),
}
