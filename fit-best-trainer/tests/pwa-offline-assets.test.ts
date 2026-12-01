import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { expect, it, vi } from 'vitest'

const worker = readFileSync(new URL('../public/sw-navigation-upgrade.js', import.meta.url), 'utf8')

it('serves immutable same-site assets offline when module requests carry an Origin header', async () => {
  const scope = 'https://fitbest.test/fitbest/'
  const url = new URL('assets/index-DR1PgeKk.js', scope)
  const precacheRequest = new Request(url)
  const precacheResponse = new Response('export {}', { headers: { Vary: 'Origin' } })
  const match = vi.fn(async (request: Request, options: CacheQueryOptions) => {
    const varyHeader = precacheResponse.headers.get('Vary')!
    if (request.url === precacheRequest.url &&
        (options.ignoreVary || request.headers.get(varyHeader) === precacheRequest.headers.get(varyHeader))) {
      return precacheResponse
    }
  })
  const fetch = vi.fn(async () => { throw new TypeError('Offline') })
  const listeners = new Map()
  runInNewContext(worker, {
    self: {
      registration: { scope },
      addEventListener: (type: string, listener: unknown) => listeners.set(type, listener),
    },
    URL,
    caches: { match },
    fetch,
  })
  const respondWith = vi.fn()
  listeners.get('fetch')({
    request: new Request(url, { headers: { Origin: url.origin } }),
    respondWith,
  })
  expect(respondWith).toHaveBeenCalledOnce()
  await expect(respondWith.mock.calls[0][0]).resolves.toBe(precacheResponse)
  expect(fetch).not.toHaveBeenCalled()
})
