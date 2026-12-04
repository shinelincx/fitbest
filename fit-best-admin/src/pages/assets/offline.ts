import { api, msg } from './data'

export interface Evidence {
  file: File
  key: string
}
export interface Check {
  result: string
  photos: Evidence[]
}
export interface OfflineVisit {
  id: string
  actor: string
  sn: string
  work: string
  answers: Record<string, Check>
  created: string
  runs?: string
  minutes?: string
  error?: string
  conflict?: boolean
  conflictKey?: string
  forwarded?: boolean
  editing?: boolean
}
let database: Promise<IDBDatabase> | undefined
function open() {
  return (database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('fitbest-asset-visits', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('visits', { keyPath: 'id' })
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  }))
}
async function write(op: (s: IDBObjectStore) => void) {
  const db = await open()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('visits', 'readwrite')
    op(tx.objectStore('visits'))
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
    tx.onerror = () => reject(tx.error)
  })
}
export const saveVisit = (v: OfflineVisit) => write((s) => s.put(v))
export async function openDraft(actor: string, work: string) {
  return (await visits(actor)).find((v) => v.work === work && !v.forwarded)
}
export async function visits(actor: string) {
  const db = await open()
  const all = await new Promise<OfflineVisit[]>((resolve, reject) => {
    const r = db.transaction('visits').objectStore('visits').getAll()
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
  return all.filter((v) => v.actor === actor)
}
const pendingSync = new Map<string, Promise<void>>()

export function syncVisits(actor: string) {
  const existing = pendingSync.get(actor)
  if (existing) return existing
  const running = syncActorVisits(actor).finally(() => pendingSync.delete(actor))
  pendingSync.set(actor, running)
  return running
}

async function syncActorVisits(actor: string) {
  for (const v of await visits(actor)) {
    if (v.editing || v.forwarded || !navigator.onLine) continue
    try {
      const answers: Record<string, { result: string; media: string[] }> = {}
      for (const [name, check] of Object.entries(v.answers)) {
        const ids = []
        for (const photo of check.photos) ids.push(await api.upload(photo.file, photo.key, { sn: v.sn }))
        answers[name] = { result: check.result, media: ids }
      }
      const body = {
        work: v.work,
        sn: v.sn,
        answers,
        finishedAt: v.created,
        runs: v.runs,
        minutes: v.minutes,
      }
      if (!v.conflict) {
        try {
          await api.action('complete', v.id, body)
          await write((s) => s.delete(v.id))
          continue
        } catch (e) {
          if ((e as { response?: { status?: number } }).response?.status !== 409) throw e
          v.conflict = true
          v.error = msg(e)
        }
      }
      v.conflictKey ??= crypto.randomUUID()
      await saveVisit(v)
      await api.action('visitConflict', v.conflictKey, body)
      await saveVisit({ ...v, forwarded: true })
    } catch (e) {
      await saveVisit({ ...v, error: msg(e) })
    }
  }
}
