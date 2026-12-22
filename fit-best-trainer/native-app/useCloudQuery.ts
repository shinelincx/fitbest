import { useCallback, useEffect, useState } from 'react'
import { request } from '../src/api/client'

export function useCloudQuery<T>(path: string | undefined, userId: string | null) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ key: string; data?: T; error?: string }>()
  const key = JSON.stringify([userId, path, attempt])

  useEffect(() => {
    if (!path || !userId) return
    const controller = new AbortController()
    void request<T>(path, { userId, signal: controller.signal })
      .then(data => {
        if (!controller.signal.aborted) setResult({ key, data })
      })
      .catch(error => {
        if (!controller.signal.aborted) setResult({ key, error: error instanceof Error ? error.message : '请求失败，请重试。' })
      })
    return () => controller.abort()
  }, [key, path, userId])

  return {
    data: result?.key === key ? result.data : undefined,
    error: result?.key === key ? result.error : undefined,
    loading: Boolean(path && userId && result?.key !== key),
    refresh: useCallback(() => setAttempt(value => value + 1), []),
  }
}
