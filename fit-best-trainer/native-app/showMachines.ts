import type { MachineInfo, MachineType } from '../src/types'
import { MACHINES, MACHINE_MAP } from '../src/mock/data'

export function isSportMachine(type: string): type is MachineType {
  return MACHINES.some(machine => machine.type === type)
}

// 导航由 FitBest 后台决定。保留用户按类型保存的偏好，不能选中已下架的器械。
export function selectedSport(catalog: readonly MachineInfo[], choice: MachineType): MachineInfo | undefined {
  return catalog.find(item => item.type === choice) ?? catalog.find(item => item.type === 'spin') ?? catalog[0]
}

export function sportName(catalog: readonly MachineInfo[], type: MachineType) {
  return catalog.find(item => item.type === type)?.name ?? MACHINE_MAP[type]?.name ?? type
}

// 停用导航只影响新训练，仍允许查阅此前已保存的器械记录。
export function recordMachines(catalog: readonly MachineInfo[], records: readonly { machine: MachineType }[]) {
  const historical = new Set(records.map(record => record.machine))
  for (const item of catalog) historical.delete(item.type)
  return [...catalog, ...MACHINES.filter(item => historical.has(item.type))]
}
