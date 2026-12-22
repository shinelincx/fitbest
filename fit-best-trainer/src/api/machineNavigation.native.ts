import { apiBase, fetchApi } from './clientPlatform.native'
import { validate, type MachineNavigation } from './machineNavigationRules'
export { isResistanceDisabled, matchBleRule, type MachineNavigation } from './machineNavigationRules'

let cached: MachineNavigation | null = null
let pending: Promise<MachineNavigation> | undefined

export function readMachineNavigation() {
  return cached
}

export function fetchMachineNavigation() {
  pending ??= load().finally(() => { pending = undefined })
  return pending
}

async function load() {
  const controller = new AbortController()
  const deadline = setTimeout(() => controller.abort(), 5000)
  try {
    const response = await fetchApi(`${apiBase}/machine-navigation`, { signal: controller.signal })
    if (!response.ok) throw new Error(`Machine navigation HTTP ${response.status}`)
    cached = validate(await response.json() as MachineNavigation)
    return cached
  } finally {
    clearTimeout(deadline)
  }
}
