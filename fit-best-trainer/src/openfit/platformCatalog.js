import { useEffect, useState } from 'react'
import { request } from '../api/client'
import { NATIVE_FOREGROUND_EVENT } from '../platform/runtime'
import { registerPlatformExercises } from './upstream/frontend/src/lib/exercises.js'

const key = 'fitbest:platform-training-content:v1'
const empty = { plans: [], exercises: [] }
let saved = ''

function snapshot(raw) {
  if (!Array.isArray(raw?.plans) || !Array.isArray(raw?.exercises)) return null
  const usable = item => typeof item?.id === 'string' && typeof item.data?.name === 'string'
  return { plans: raw.plans.filter(item => usable(item) && Array.isArray(item.data.blocks)), exercises: raw.exercises.filter(usable) }
}

function cachedSnapshot() {
  try {
    saved = localStorage.getItem(key) || ''
    return snapshot(JSON.parse(saved)) || empty
  } catch {
    return empty
  }
}

let current = cachedSnapshot()
if (current.exercises.length) registerPlatformExercises(current.exercises)

export function usePlatformCatalog() {
  const [catalog, setCatalog] = useState(current)
  useEffect(() => {
    let pending
    const fresh = async () => {
      if (navigator.onLine === false) return
      pending?.abort()
      const controller = new AbortController()
      pending = controller
      try {
        const next = snapshot(await request('/training-content', { noRefresh: true, signal: controller.signal }))
        if (!next || controller.signal.aborted) return
        const encoded = JSON.stringify(next)
        if (encoded === saved) return
        saved = encoded
        current = next
        registerPlatformExercises(next.exercises)
        setCatalog(next)
        try { localStorage.setItem(key, encoded) } catch { /* The platform catalog still works for the current visit. */ }
      } catch { /* Cached and built-in content remain available. */ }
    }
    void fresh()
    window.addEventListener('online', fresh)
    window.addEventListener(NATIVE_FOREGROUND_EVENT, fresh)
    return () => {
      pending?.abort()
      window.removeEventListener('online', fresh)
      window.removeEventListener(NATIVE_FOREGROUND_EVENT, fresh)
    }
  }, [])
  return catalog
}
