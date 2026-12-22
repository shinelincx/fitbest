import type { MachineSession } from '../types'
import type { TFunction } from 'i18next'
import { formatTreadmillPace } from '../ble/treadmillCounters'
import { cadenceDisplay } from './cadence'
import { formatTime } from './format'

export function machineSessionMetrics(session: MachineSession, t: TFunction, result = false) {
  const cadence = cadenceDisplay(session.machine)
  return [
    [t('平均功率'), session.power ? `${session.power} W` : '—'],
    ...(!result || session.mode === 'distance' ? [[t('总用时'), formatTime(session.durationSec)]] : []),
    ...(!result || session.mode !== 'distance' ? [[t('距离'), `${(session.distanceM / 1000).toFixed(2)} km`]] : []),
    [t('消耗'), `${session.calories} kcal`],
    [t('平均心率'), session.avgHr ? `${session.avgHr} bpm` : '—'],
    [t('平均速度'), session.avgSpeed ? `${session.avgSpeed} km/h` : '—'],
    [t('平均{{label}}', { label: t(cadence.label) }), session.cadence ? `${session.cadence} ${cadence.unit}` : '—'],
    ...(session.machine === 'treadmill' ? [[t('平均配速'), session.distanceM > 0 && session.durationSec > 0
      ? `${formatTreadmillPace(session.durationSec * 1000 / session.distanceM)} /km` : '—']] : []),
  ].map(([label, value]) => ({ label, value }))
}
