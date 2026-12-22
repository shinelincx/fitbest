const SESSION_SYNC_EVENT = 'fitbest:machine-sessions-changed'

export function subscribeMachineRecords(listener: () => void) {
  window.addEventListener(SESSION_SYNC_EVENT, listener)
  return () => window.removeEventListener(SESSION_SYNC_EVENT, listener)
}

export function notifyMachineRecords() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(SESSION_SYNC_EVENT))
}

export function subscribeTrainingSync(flush: () => void, cacheKey: () => string) {
  if (typeof window === 'undefined') return
  window.addEventListener('online', flush)
  window.addEventListener('storage', (event) => {
    if (event.key === 'fitbest:access' || event.key === 'fitbest:session') flush()
    if (event.key === cacheKey()) notifyMachineRecords()
  })
}
