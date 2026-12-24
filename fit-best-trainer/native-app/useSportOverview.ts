import { useTrainingOverview } from '../src/hooks/useTrainingOverview'
import type { MachineSession } from '../src/types'
import { isSportMachine } from './showMachines'

export const sportSession = (session: MachineSession) => !session.a1Acceptance && isSportMachine(session.machine)

// 运动秀的器械记录、每日统计和账号汇总使用同一口径。排除验收记录，不请求其他业务。
export function useSportOverview(owner: string | null, sessionExpired = false, enabled = true) {
  const overview = useTrainingOverview(owner, sessionExpired, enabled, sportSession)
  const counted = overview.counted.filter(item => item.app === 'cardio')
  return {
    ...overview,
    all: counted,
    counted,
    sessions: counted,
    week: overview.week.filter(item => item.app === 'cardio'),
  }
}
