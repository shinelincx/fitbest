import { useEffect, useState } from 'react'
import { AppState } from 'react-native'

export function useCodeCooldown(target: string) {
  const [deadlines, setDeadlines] = useState<Map<string, number>>(() => new Map())
  const [now, setNow] = useState(Date.now)
  const deadline = deadlines.get(target) ?? 0
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000))
  const active = seconds > 0
  useEffect(() => {
    if (!active) return
    const refresh = () => setNow(Date.now())
    refresh()
    const timer = setInterval(refresh, 1000)
    const listener = AppState.addEventListener('change', refresh)
    return () => { clearInterval(timer); listener.remove() }
  }, [active, deadline])

  function start(duration = 60) {
    const sent = Date.now()
    setNow(sent)
    setDeadlines(previous => {
      const next = new Map([...previous].filter(([, expires]) => expires > sent))
      next.set(target, sent + duration * 1000)
      return next
    })
  }
  return { seconds, start }
}
