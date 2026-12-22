import { getItem, setItem } from 'expo-secure-store'

export const apiBase = 'https://cloud.thinkfiter.com/fit-best/api/v1'

export function apiLocation() {
  return apiBase
}

export function fetchApi(url: string, options: RequestInit) {
  return fetch(url, options)
}

function storageKey(key: string) {
  if (key === 'fitbest:access') return 'fitbest.access'
  if (key === 'fitbest:refresh') return 'fitbest.refresh'
  throw new Error('Unknown session token key')
}

export const sessionTokens = {
  get: (key: string) => getItem(storageKey(key)) || null,
  set: (key: string, value: string) => setItem(storageKey(key), value),
  // Write a synchronous tombstone so logout cannot race with a replacement login.
  remove: (key: string) => setItem(storageKey(key), ''),
}

const listeners = new Set<() => void>()

export function subscribeToSessionCleared(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function notifySessionCleared(_event: string) {
  for (const listener of listeners) listener()
}
