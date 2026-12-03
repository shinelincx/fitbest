import { App } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { create } from 'zustand'
import { request } from '../api/client'
import { isNative } from './runtime'

export type AppUpdate = {
  versionName: string
  buildNumber: number
  notes: Record<string, string>
  downloadUrl: string
}

const platform = Capacitor.getPlatform()
const nativePlatform = isNative && (platform === 'ios' || platform === 'android') ? platform : undefined
const sessionDismissals = new Set<number>()

export const useAppUpdates = create<{ installedVersion?: string; automaticUpdate?: AppUpdate }>(() => ({}))
let pendingCheck: Promise<AppUpdate | undefined> | undefined

function dismissalKey(buildNumber: number) {
  return `fitbest:app-update:dismissed:${nativePlatform}:${buildNumber}`
}

function isDismissed(buildNumber: number) {
  if (sessionDismissals.has(buildNumber)) return true
  try {
    return localStorage.getItem(dismissalKey(buildNumber)) === '1'
  } catch {
    return false
  }
}

export function dismissAppUpdate(update: AppUpdate, remember: boolean) {
  sessionDismissals.add(update.buildNumber)
  if (remember) {
    try {
      localStorage.setItem(dismissalKey(update.buildNumber), '1')
    } catch {
      // If local storage is unavailable, the dismissal still applies during this session.
    }
  }
  if (useAppUpdates.getState().automaticUpdate?.buildNumber === update.buildNumber) {
    useAppUpdates.setState({ automaticUpdate: undefined })
  }
}

export function checkForAppUpdate(): Promise<AppUpdate | undefined> {
  if (!nativePlatform) return Promise.resolve(undefined)
  pendingCheck ??= (async () => {
    const info = await App.getInfo()
    useAppUpdates.setState({ installedVersion: info.version })
    const installed = Number(info.build)
    if (!/^\d+$/.test(info.build) || !Number.isSafeInteger(installed) || installed < 1) {
      throw new Error('Invalid native build number')
    }
    const latest = await request<AppUpdate | undefined>(`/app-releases/latest?platform=${nativePlatform}`, { noRefresh: true })
    if (latest && (!Number.isSafeInteger(latest.buildNumber) || new URL(latest.downloadUrl).protocol !== 'https:')) {
      throw new Error('Invalid app update')
    }
    const update = latest && latest.buildNumber > installed ? latest : undefined
    useAppUpdates.setState({ automaticUpdate: update && !isDismissed(update.buildNumber) ? update : undefined })
    return update
  })().catch(error => {
    useAppUpdates.setState({ automaticUpdate: undefined })
    throw error
  }).finally(() => { pendingCheck = undefined })
  return pendingCheck
}
