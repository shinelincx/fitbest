import { useEffect, useState } from 'react'
import { ApiError, request } from '../api/client'
import { NATIVE_FOREGROUND_EVENT } from '../platform/runtime'

export const messageEndpoint = '/me/notifications'
export const messageReadEvent = 'fitbest:message-read'

export function useMessageRequest<T>(path: string, userId: string | undefined, refreshOnForeground = false) {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<{ path: string; userId: string; data?: T; error?: 'missing' | 'failed' }>()

  useEffect(() => {
    if (!userId) return
    let controller: AbortController | undefined
    function refresh() {
      if (!userId) return
      controller?.abort()
      const requestController = new AbortController()
      controller = requestController
      request<T>(path, { userId, signal: requestController.signal }).then(data => {
        if (!requestController.signal.aborted) setState({ path, userId, data })
      }).catch((error: unknown) => {
        if (!requestController.signal.aborted) {
          setState({ path, userId, error: error instanceof ApiError && error.code === 404 ? 'missing' : 'failed' })
        }
      })
    }
    function whenVisible() {
      if (document.visibilityState === 'visible') refresh()
    }
    refresh()
    if (refreshOnForeground) {
      window.addEventListener('online', refresh)
      window.addEventListener(messageReadEvent, refresh)
      window.addEventListener(NATIVE_FOREGROUND_EVENT, refresh)
      document.addEventListener('visibilitychange', whenVisible)
    }
    return () => {
      controller?.abort()
      window.removeEventListener('online', refresh)
      window.removeEventListener(messageReadEvent, refresh)
      window.removeEventListener(NATIVE_FOREGROUND_EVENT, refresh)
      document.removeEventListener('visibilitychange', whenVisible)
    }
  }, [path, userId, attempt, refreshOnForeground])

  return {
    ...(state?.path === path && state.userId === userId ? state : {}),
    reload: () => {
      setState(undefined)
      setAttempt(value => value + 1)
    },
  }
}
