import { Capacitor, CapacitorHttp } from '@capacitor/core'
import { cacheKey, validate, type MachineNavigation } from './machineNavigationRules'
export { readMachineNavigation, isResistanceDisabled, matchBleRule, type MachineNavigation } from './machineNavigationRules'
const nativeBase = 'https://cloud.thinkfiter.com/fit-best/api/v1'

let pending: Promise<MachineNavigation> | undefined

export function fetchMachineNavigation(): Promise<MachineNavigation> {
  pending ??= load().finally(() => { pending = undefined })
  return pending
}

async function load(): Promise<MachineNavigation> {
  const native = Capacitor.isNativePlatform()
  const base = import.meta.env.VITE_API_BASE?.trim() || (native ? nativeBase : '/fit-best/api/v1')
  const url = `${base.replace(/\/$/, '')}/machine-navigation`
  let result: unknown
  if (native) {
    const response = await CapacitorHttp.get({ url, connectTimeout: 5000, readTimeout: 5000 })
    if (response.status !== 200) throw new Error(`Machine navigation HTTP ${response.status}`)
    result = typeof response.data === 'string' ? JSON.parse(response.data) : response.data
  } else {
    const response = await fetch(url, { cache: 'no-cache', signal: AbortSignal.timeout(5000) })
    if (!response.ok) throw new Error(`Machine navigation HTTP ${response.status}`)
    result = await response.json()
  }
  const config = validate(result as MachineNavigation)
  try { localStorage.setItem(cacheKey, JSON.stringify(config)) } catch { /* storage is optional */ }
  return config
}
