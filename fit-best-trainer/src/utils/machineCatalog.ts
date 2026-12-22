import type { MachineNavigation } from '../api/machineNavigationRules'
import { MACHINES } from '../mock/data'
import type { MachineType } from '../types'

const legacyOrder: MachineType[] = ['treadmill', 'spin', 'rower', 'elliptical', 'stair', 'ski']

function order(type: MachineType) {
  const index = legacyOrder.indexOf(type)
  return index < 0 ? legacyOrder.length : index
}

export function machineCatalog(navigation: MachineNavigation | null, language: string) {
  const items = navigation ? navigation.machineTypes.flatMap(({ code, names }) => {
    const machine = MACHINES.find(item => item.type === code)
    return machine ? [{ ...machine, name: names[language] || names[language.split('-')[0]] || names['zh-CN'] || machine.name }] : []
  }) : MACHINES.slice()
  if (navigation?.configuredOrder !== true) items.sort((a, b) => order(a.type) - order(b.type))
  return items
}
