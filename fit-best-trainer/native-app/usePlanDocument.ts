import { randomUUID } from 'expo-crypto'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { request } from '../src/api/client'
import { localData } from '../src/platform/localData'
import { currentUserId, isCloudAccount, isCloudAuthed } from '../src/utils/auth'
import { loadJSON } from '../src/utils/storage'
import { stampPlan, syncPlanDocument, type PlanDocument, type Schedule } from './planModel'

const empty: PlanDocument = { rev: 0, state: {} }
export const planOwner = () => currentUserId() ?? 'guest'

export function usePlanDocument(owner: string) {
  const storageKey = 'fitbest:openfit:' + owner
  const cloud = isCloudAccount()
  const [document, setDocument] = useState(() => loadJSON<PlanDocument>(storageKey, empty))
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const activeRequest = useRef<AbortController | null>(null)
  const cached = useRef(document)

  const persist = useCallback((value: PlanDocument) => {
    if (planOwner() !== owner) throw new Error('登录账号已切换')
    const next = { ...value, id: randomUUID(), savedAt: Date.now() }
    localData.setItem(storageKey, JSON.stringify(next))
    cached.current = next
    setDocument(next)
  }, [owner, storageKey])

  const refresh = useCallback(async () => {
    if (!cloud || planOwner() !== owner) return
    if (!isCloudAuthed()) {
      setError('请重新登录以同步本机计划。')
      return
    }
    activeRequest.current?.abort()
    const controller = new AbortController()
    activeRequest.current = controller
    const { signal } = controller
    const stale = () => signal.aborted || owner !== planOwner() || !isCloudAuthed()
    setError('')
    setLoading(true)
    try {
      const synced = await syncPlanDocument(cached.current, {
        stale,
        read: () => request<PlanDocument>('/training-plan', { userId: owner, signal }),
        write: (baseRev, state) => request<PlanDocument>('/training-plan', {
          method: 'PUT', userId: owner, signal, body: { baseRev, state },
        }),
      })
      if (synced && !stale()) persist(synced)
    } catch (reason) {
      if (!signal.aborted && owner === planOwner()) {
        setError(!isCloudAuthed() ? '请重新登录以同步本机计划。'
          : reason instanceof Error ? reason.message : '同步失败，请下拉重试。')
      }
    } finally {
      if (!signal.aborted) setLoading(false)
    }
  }, [owner, cloud, persist])

  useEffect(() => {
    // Render the owner's local snapshot before starting a refresh on the JS thread.
    const frame = requestAnimationFrame(() => { void refresh() })
    const event = AppState.addEventListener('change', status => { if (status === 'active') void refresh() })
    return () => { cancelAnimationFrame(frame); activeRequest.current?.abort(); event.remove() }
  }, [refresh])

  // Write to SQLite before dismissing the editor or removing the workout draft.
  function update(change: (before: Schedule) => Schedule) {
    const current = cached.current
    const before = current.state ?? {}
    const after = change(before)
    if (after !== before) {
      persist({ ...current, state: stampPlan(before, after), dirty: true })
      void refresh()
    }
  }

  return { state: document.state ?? {}, storageKey, loading, refresh, update, error, pending: cloud && document.dirty }
}
