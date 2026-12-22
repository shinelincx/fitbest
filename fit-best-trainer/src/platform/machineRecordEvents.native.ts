import { AppState } from 'react-native'

const listeners = new Set<() => void>()

export function subscribeMachineRecords(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function notifyMachineRecords() {
  for (const listener of listeners) listener()
}

export function subscribeTrainingSync(flush: () => void, _cacheKey: () => string) {
  AppState.addEventListener('change', state => {
    if (state === 'active') flush()
  })
}
