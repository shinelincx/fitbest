import { localData } from '../platform/localData'

export function loadJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localData.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

export function saveJSON<T>(key: string, value: T) {
  try {
    localData.setItem(key, JSON.stringify(value))
  } catch {
    // 忽略配额/隐私模式异常
  }
}

export function removeKey(key: string) {
  try {
    localData.removeItem(key)
  } catch {
    // ignore
  }
}
