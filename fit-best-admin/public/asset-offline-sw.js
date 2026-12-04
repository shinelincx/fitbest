const cacheName = 'fitbest-asset-page-v1'
const root = new URL('./', self.location.href)
const page = new URL('equipment-assets', root).href
function staticFile(value) {
  const url = new URL(value, root)
  return (
    url.origin === root.origin &&
    url.pathname.startsWith(root.pathname + 'assets/') &&
    /\.(js|css|woff2)$/.test(url.pathname)
  )
}
self.addEventListener('install', (e) => e.waitUntil(self.skipWaiting()))
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('message', (e) => {
  if (e.data?.type !== 'save-asset-page' || !Array.isArray(e.data.files)) return
  e.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName)
      await cache.addAll(e.data.files.filter(staticFile))
      const shell = await fetch(page, { cache: 'reload' })
      if (shell.ok && shell.headers.get('content-type')?.includes('text/html')) await cache.put(page, shell)
    })()
  )
})
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return
  const path = new URL(e.request.url).pathname
  const assetRoot = new URL(page).pathname
  if (e.request.mode === 'navigate' && (path === assetRoot || path.startsWith(assetRoot + '/'))) {
    e.respondWith(fetch(e.request).catch(async () => (await caches.match(page)) || Response.error()))
  } else if (staticFile(e.request.url)) {
    e.respondWith(
      (async () => {
        const cache = await caches.open(cacheName)
        const hit = await cache.match(e.request)
        if (hit) return hit
        const response = await fetch(e.request)
        if (response.ok) await cache.put(e.request, response.clone())
        return response
      })()
    )
  }
})
