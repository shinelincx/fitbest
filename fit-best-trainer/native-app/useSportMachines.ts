import { useTranslation } from 'react-i18next'
import { useDevices } from '../src/context/DeviceContext'
import { machineCatalog } from '../src/utils/machineCatalog'

export function useSportMachines() {
  const { i18n } = useTranslation()
  const { machineNavigation } = useDevices()
  return machineCatalog(machineNavigation, i18n.resolvedLanguage ?? i18n.language).map(machine =>
    machine.type === 'spin' && machine.name === '动感单车' ? { ...machine, name: '室内单车' } : machine)
}
