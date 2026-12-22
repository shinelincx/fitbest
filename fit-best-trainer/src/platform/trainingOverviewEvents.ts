export function subscribeOverview(refresh: () => void, storageChanged: (event: StorageEvent) => void) {
  const onVisible = () => { if (document.visibilityState === 'visible') refresh() }
  window.addEventListener('online', refresh)
  window.addEventListener('offline', refresh)
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('storage', storageChanged)
  return () => {
    window.removeEventListener('online', refresh)
    window.removeEventListener('offline', refresh)
    document.removeEventListener('visibilitychange', onVisible)
    window.removeEventListener('storage', storageChanged)
  }
}
