import { useEffect, useState } from 'react'
import { fetchSessions, fetchStrengthSessions, subscribeToMachineSessions } from '../api'
import type { MachineSession, StrengthSession } from '../types'
import { ACTIVITY_KEY, fetchActivity, type ActivityEntry } from '../utils/activity'
import { isCloudAccount } from '../utils/auth'
import { summarizeTraining } from '../utils/trainingOverview'
import { subscribeOverview } from '../platform/trainingOverviewEvents'

type Snapshot = {
  owner: string | null
  retry: number
  sessions: MachineSession[]
  strength: StrengthSession[]
  activity: ActivityEntry[]
  failed: boolean
}

export function useTrainingOverview(owner: string | null, sessionExpired = false, enabled = true) {
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [time, setTime] = useState(() => new Date())
  const [online, setOnline] = useState(() => globalThis.navigator?.onLine !== false)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    if (!enabled) return
    let generation = 0
    let active = true
    let controller: AbortController | undefined
    async function refresh() {
      const request = ++generation
      controller?.abort()
      controller = new AbortController()
      setTime(new Date())
      setOnline(globalThis.navigator?.onLine !== false)
      let failed = false
      const [cardio, weights, race] = await Promise.allSettled([
        fetchSessions({ onCloudError: () => { failed = true } }),
        fetchStrengthSessions(owner),
        fetchActivity(owner ?? 'guest', isCloudAccount(), controller.signal),
      ])
      if (!active || request !== generation) return
      setSnapshot({
        owner,
        retry,
        sessions: cardio.status === 'fulfilled' ? cardio.value : [],
        strength: weights.status === 'fulfilled' ? weights.value : [],
        activity: race.status === 'fulfilled' ? race.value.items : [],
        failed: failed || cardio.status === 'rejected' || weights.status === 'rejected' || race.status === 'rejected' || race.value.failed,
      })
      setTime(new Date())
    }

    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === ACTIVITY_KEY || /^(fitbest:(sessions|strength)|(hyrox|btwe):(sessions|record-outbox|record-deletions)):/.test(event.key)) void refresh()
    }
    const unsubscribe = subscribeToMachineSessions(() => void refresh())
    const unsubscribeOverview = subscribeOverview(() => void refresh(), onStorage)
    const timer = setInterval(() => setTime(new Date()), 15_000)
    void refresh()
    return () => {
      active = false
      controller?.abort()
      unsubscribe()
      unsubscribeOverview()
      clearInterval(timer)
    }
  }, [owner, retry, sessionExpired, enabled])

  const current = snapshot?.owner === owner ? snapshot : undefined
  const sessions = current?.sessions ?? []
  const strength = current?.strength ?? []
  return {
    sessions, strength, time,
    ...summarizeTraining(sessions, strength, current?.activity ?? [], time),
    loading: current === undefined,
    refreshing: current !== undefined && current.retry !== retry,
    failed: current?.failed ?? false,
    online,
    retry: () => setRetry((value) => value + 1),
  }
}
