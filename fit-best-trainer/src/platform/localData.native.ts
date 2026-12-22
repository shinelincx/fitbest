import Storage from 'expo-sqlite/kv-store'

export const localData = {
  getItem: (key: string) => Storage.getItemSync(key),
  setItem: (key: string, value: string) => Storage.setItemSync(key, value),
  removeItem: (key: string) => Storage.removeItemSync(key),
}
