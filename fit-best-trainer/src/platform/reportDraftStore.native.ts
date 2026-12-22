import { randomUUID } from 'expo-crypto'
import { deleteItemAsync, getItemAsync, setItemAsync, WHEN_UNLOCKED_THIS_DEVICE_ONLY } from 'expo-secure-store'

export const useSecureDraftStore = () => true
export const reportDraftStore = {
  async get(key: string): Promise<unknown> {
    const value = await getItemAsync(key)
    return value === null ? null : JSON.parse(value)
  },
  set: (key: string, value: unknown) => setItemAsync(key, JSON.stringify(value), {
    keychainAccessible: WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  }),
  remove: (key: string) => deleteItemAsync(key),
  uuid: randomUUID,
}
