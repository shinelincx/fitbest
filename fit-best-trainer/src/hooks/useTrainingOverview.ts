import { useEffect, useState } from 'react'
import { fetchSessions, fetchStrengthSessions, subscribeToMachineSessions } from '../api'
import type { MachineSession, StrengthSession } from '../types'
import { ACTIVITY_KEY, fetchActivity, type ActivityEntry } from '../utils/activity'
import { isCloudAccount } from '../utils/auth'
import { summarizeTraining } from '../utils/trainingOverview'
import { subscribeOverview } from '../platform/trainingOverviewEvents'

type Snapshot = {
  owner: string | null
  scope: 'all' | ((session: MachineSession) => boolean)
  retry: number
  sessions: MachineSession[]
  strength: StrengthSession[]
  activity: ActivityEntry[]
  failed: boolean
}

// 原生运动页可以只读取对应器械。Web 等原有调用保留全部来源。
export async function loadTrainingRecords(owner: string | null, signal: AbortSignal, scope: Snapshot['scope'] = 'all') {
  let failed = false
  const [cardio, weights, race] = await Promise.allSettled([
    fetchSessions({ onCloudError: () => { failed = true } }),
    scope === 'all' ? fetchStrengthSessions(owner) : [],
    scope === 'all' ? fetchActivity(owner ?? 'guest', isCloudAccount(), signal) : { items: [], failed: false },
  ])
  const sessions = cardio.status === 'fulfilled' ? cardio.value : []
  return {
    sessions: scope === 'all' ? sessions : sessions.filter(scope),
    strength: weights.status === 'fulfilled' ? weights.value : [],
    activity: race.status === 'fulfilled' ? race.value.items : [],
    failed: failed || cardio.status === 'rejected' || weights.status === 'rejected' || race.status === 'rejected' || race.value.failed,
  }
}

export function useTrainingOverview(owner: string | null, sessionExpired = false, enabled = true, scope: Snapshot['scope'] = 'all') {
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
      const records = await loadTrainingRecords(owner, controller.signal, scope)
      if (!active || request !== generation) return
      setSnapshot({ owner, scope, retry, ...records })
      setTime(new Date())
    }

    const onStorage = (event: StorageEvent) => {
      if (scope !== 'all' && event.key !== null && !event.key.startsWith('fitbest:sessions:')) return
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
  }, [owner, retry, sessionExpired, enabled, scope])

  const current = snapshot?.owner === owner && snapshot.scope === scope ? snapshot : undefined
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
