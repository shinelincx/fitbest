
import { create } from 'zustand'
import { getAccessUserId, request } from '../../../../../api/client'
import { owner, stateKey, guestKey } from '../../../../owner.js'
import { readDeviceState, writeDeviceState } from '../../../../device-state.js'
import { DEF, draftOf } from './default-state.js'
import { uid } from '../lib/format.js'
import { registerCustom, healCustomEx } from '../lib/exercises.js'
import { registerExerciseAliases } from '../lib/exercise-aliases.js'
import { sanitizeAccent } from '../lib/accent.js'
import { syncGymInventory } from '../lib/gym-inventory.js'
import { refillIfComplete } from '../lib/rotation.js'
import { inUnitOf, localExtras, mergeStates, stampChange } from '../lib/sync-merge.js'
import { saveWorkoutEdit, deleteEditedWorkout } from '../lib/session-edit.js'
import { MOBILE } from '../lib/mobile.js'
import { stateMediaRefs } from '../lib/media-refs.js'
import { getMediaStore } from '../lib/media-store.js'

export { DEF, draftOf }

const endpoint = '/training-plan'
const read = key => {
  try { return JSON.parse(localStorage.getItem(key)) } catch { return null }
}
const fresh = data => sanitizeAccent({
  ...structuredClone(DEF),
  lang: 'zh',
  gifSize: 'mini',
  weighIn: false,
  ...data,
})
export const freshState = () => fresh()
export const restartedState = current => fresh({ lang: current?.lang || 'zh' })
export const hasData = state => !!(state?.active || state?.favEx?.length
  || Object.values(localExtras(state, null)).some(Boolean))
const cloud = (path, options = {}) => request(endpoint + path, {
  ...options, userId: owner.cloudId, signal: AbortSignal.timeout?.(20_000),
})
const canSync = () => !!owner.cloudId && getAccessUserId() === owner.cloudId
const portable = ({ active, ...state }) => state
const copyActive = (current, target) => {
  target.active = current.active ? inUnitOf({ unit: current.unit, active: current.active }, target).active : null
  return target
}
const publishedChange = (before, after) => Object.keys(after)
  .filter(key => !['active', '_ts', '_rev', 'edited', 'deleted'].includes(key))
  .some(key => before[key] !== after[key] && JSON.stringify(before[key]) !== JSON.stringify(after[key]))

let saved = read(stateKey)
let revision = saved?.rev || 0
let dirty = !!saved?.dirty
let currentVersion = 0
let timer
let flight
let mirror = Promise.resolve()

const register = state => {
  const next = { ...state, customEx: healCustomEx(state.customEx) }
  registerCustom(next.customEx)
  registerExerciseAliases(next.exAliases)
  return next
}
const current = () => useStore.getState().S
function persist(state) {
  saved = { state, rev: revision, dirty, id: crypto.randomUUID?.() || uid(), savedAt: Date.now() }
  const document = saved
  try {
    localStorage.setItem(stateKey, JSON.stringify(document))
  } catch {
    if (!MOBILE) useStore.setState({ localError: true })
  }
  if (MOBILE) {
    mirror = mirror.then(() => writeDeviceState(owner.id, document)).catch(() => {
      useStore.setState({ localError: true })
    })
  }
}
function replace(state, keep = true) {
  const next = register(state)
  useStore.setState({ S: next })
  if (keep) persist(next)
}
function refreshLocal() {
  const latest = read(stateKey)
  if (!latest || latest.id === saved?.id) return
  saved = latest
  revision = latest.rev
  dirty = latest.dirty
  currentVersion++
  replace(fresh(latest.state), false)
}
function restoreRemote(state, rev) {
  const local = current()
  const next = dirty ? fresh(mergeStates(local, state)) : fresh(state)
  if (dirty && refillIfComplete(next)) next._ts = stampChange(local, next, Date.now())
  revision = rev
  replace(copyActive(local, next))
}
function syncStatus(status, more = {}) {
  useStore.setState({ sync: { status, pending: dirty, lastSynced: useStore.getState().sync.lastSynced || 0, ...more } })
}
function scheduleSync() {
  if (!owner.cloudId) return
  clearTimeout(timer)
  timer = setTimeout(() => void sync(), 800)
}
function sync() {
  if (!canSync()) {
    if (owner.cloudId) syncStatus('auth', { auth: true })
    return Promise.resolve()
  }
  if (flight) return flight
  flight = (async () => {
    refreshLocal()
    try {
      const head = await cloud('/revision')
      if (head.rev !== revision) {
        const remote = await cloud('')
        refreshLocal()
        if (remote.state) restoreRemote(remote.state, remote.rev)
        else { revision = 0; dirty = hasData(current()); persist(current()) }
      }
      for (let attempt = 0; dirty && attempt < 3; attempt++) {
        const snapshot = currentVersion
        try {
          const result = await cloud('', { method: 'PUT', body: { baseRev: revision, state: portable(current()) } })
          refreshLocal()
          revision = result.rev
          if (snapshot === currentVersion) dirty = false
          persist(current())
        } catch (error) {
          if (error.code !== 409) throw error
          const remote = await cloud('')
          refreshLocal()
          if (remote.state) restoreRemote(remote.state, remote.rev)
          else { revision = 0; persist(current()) }
        }
      }
      syncStatus(dirty ? 'pending' : 'ok', { lastSynced: Date.now() })
      if (dirty) scheduleSync()
    } catch (error) {
      const auth = error.code === 401
      const offline = !auth && (!navigator.onLine || !error.code)
      syncStatus(auth ? 'auth' : offline ? 'offline' : 'error', { auth, offline, lastError: error.message })
    }
  })().finally(() => { flight = null })
  return flight
}

export const useStore = create((set, get) => ({
  S: register(fresh(saved?.state)),
  user: owner.cloudId ? { id: owner.cloudId, name: owner.name } : null,
  ready: false,
  config: { allow_guest: true, coach: null, media: { sets: true } },
  sync: { status: owner.cloudId ? 'pending' : 'local', pending: dirty },
  isGuest: () => !owner.cloudId,
  syncNow: sync,
  pushState: sync,
  pullState: sync,
  loadConfig: async () => get().config,
  autoBackupNow: () => mirror,
  saveNow: () => mirror,
  update(mut, push = true) {
    refreshLocal()
    const before = current()
    const draft = draftOf(before)
    mut(draft.S)
    const after = draft.done()
    for (const key of ['deleted', 'edited']) if (after[key] === before[key]) after[key] = structuredClone(after[key])
    syncGymInventory(after, before)
    after._ts = stampChange(before, after, Date.now())
    if (push && owner.cloudId && publishedChange(before, after)) {
      currentVersion++
      dirty = true
      scheduleSync()
    }
    replace(after)
  },
  replaceState(state, push) {
    if (push && owner.cloudId) {
      currentVersion++
      dirty = true
      scheduleSync()
    }
    replace(fresh(state))
  },
  saveHistoryEdit() {
    let result
    get().update(state => { result = saveWorkoutEdit(state) })
    return result
  },
  discardHistoryEdit() { get().update(state => { state.active = null }) },
  deleteHistoryEdit() {
    let result
    get().update(state => { result = deleteEditedWorkout(state) })
    return result
  },
  async boot() {
    if (MOBILE) {
      const deviceCopy = await readDeviceState(owner.id)
      if (deviceCopy?.state && deviceCopy.savedAt > (saved?.savedAt || 0)) {
        saved = deviceCopy
        revision = saved.rev
        dirty = saved.dirty
        replace(fresh(saved.state))
      }
    }
    set({ ready: true })
    void sync()
  },
}))

export async function guestPreview() {
  if (!owner.cloudId) return null
  const local = read(guestKey)
  const mirror = MOBILE ? await readDeviceState('guest') : null
  const guest = mirror?.savedAt > (local?.savedAt || 0) ? mirror : local
  if (!guest?.state || !hasData(guest.state)
    || read(stateKey + ':guest-reviewed') === guest.id) return null
  return { ...guest, counts: localExtras(guest.state, current()) }
}

export async function adoptGuest(guest, accepted) {
  if (!owner.cloudId || !guest?.id) return
  if (accepted) {
    await sync()
    refreshLocal()
    const state = current()
    const merged = !revision && !hasData(state) ? fresh(guest.state)
      : fresh(mergeStates(state, guest.state, { prefer: 'a' }))
    for (const field of ['week', 'dayPlan']) merged[field] = { ...guest.state[field], ...merged[field] }
    merged.favEx = [...new Set([...(merged.favEx || []), ...(guest.state.favEx || [])])]
    copyActive(state.active ? state : guest.state, merged)
    if (stateMediaRefs(guest.state).length) {
      const { guestMediaStore } = await import('../lib/media-store.js')
      const source = guestMediaStore()
      const target = getMediaStore()
      for (const asset of stateMediaRefs(guest.state)) {
        for (const ref of [asset, asset.poster].filter(Boolean)) {
          const file = await source.get(ref.hash)
          if (file) await target.put(ref.hash, file.blob, { mime: file.mime })
        }
      }
    }
    const latest = current()
    const result = latest === state ? merged : fresh(mergeStates(latest, merged))
    copyActive(latest.active ? latest : merged, result)
    useStore.getState().replaceState(result, true)
  }
  localStorage.setItem(stateKey + ':guest-reviewed', JSON.stringify(guest.id))
}

window.addEventListener('storage', event => {
  if (event.key === stateKey) refreshLocal()
})
window.addEventListener('online', () => void sync())
window.addEventListener('focus', () => void sync())
window.addEventListener('pageshow', event => { if (event.persisted) void sync() })
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' || dirty) void sync()
})
setInterval(() => { if (document.visibilityState === 'visible') void sync() }, 30_000)
