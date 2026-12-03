import type { MachineType } from '../types'

type BleRule = {
  machineType: MachineType
  match: 'exact' | 'prefix' | 'contains'
  patterns: string[]
  preferredProtocol: 'FTMS' | 'PRIVATE'
  priority: number
}

export interface MachineNavigation {
  machineTypes: { code: MachineType; names: Record<string, string>; sortOrder: number }[]
  bleRules: BleRule[]
  resistanceDisabledPatterns: string[]
  configuredOrder?: boolean
}

export const cacheKey = 'fitbest:machine-navigation'
const normalize = (value: string) => value.trim().toLowerCase()
const supportedTypes = new Set<string>(['treadmill', 'rower', 'ski', 'bike', 'spin', 'elliptical', 'upright', 'stair'])

export function isResistanceDisabled(config: MachineNavigation | null, name: string): boolean {
  const deviceName = normalize(name)
  return config?.resistanceDisabledPatterns.some((pattern) => {
    const value = normalize(pattern)
    return value.length > 0 && deviceName.includes(value)
  }) ?? false
}

export function matchBleRule(config: MachineNavigation | null, name: string, type?: string): BleRule | undefined {
  const deviceName = normalize(name)
  return config?.bleRules.slice().sort((a, b) => a.priority - b.priority).find((rule) =>
    supportedTypes.has(rule.machineType) && (!type || rule.machineType === type) && rule.patterns.some((value) => {
      const pattern = normalize(value)
      if (!pattern) return false
      if (rule.match === 'exact') return deviceName === pattern
      if (rule.match === 'prefix') return deviceName.startsWith(pattern)
      return rule.match === 'contains' && deviceName.includes(pattern)
    }),
  )
}

export function validate(data: MachineNavigation): MachineNavigation {
  if (!Array.isArray(data?.machineTypes) || !Array.isArray(data.bleRules) || !Array.isArray(data.resistanceDisabledPatterns) ||
    !data.resistanceDisabledPatterns.every((value) => typeof value === 'string') ||
    !data.machineTypes.every((item) => item?.names && typeof item.names === 'object' &&
      Object.values(item.names).every((name) => typeof name === 'string')) ||
    !data.bleRules.every((rule) => Number.isFinite(rule?.priority) && Array.isArray(rule.patterns) &&
      rule.patterns.every((value) => typeof value === 'string'))) {
    throw new Error('Invalid machine navigation configuration')
  }
  return data
}

export function readMachineNavigation(): MachineNavigation | null {
  try { return validate(JSON.parse(localStorage.getItem(cacheKey) ?? 'null')) } catch { return null }
}

