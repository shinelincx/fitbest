import type { BleConnection } from '../platform/ble/types'
import { normalizeUuid } from '../platform/ble/uuid'
import { parseHeartRateData } from './ftms'

export const HEART_RATE_SERVICE = '180d'
const MEASUREMENT = '2a37'
const maxSilenceMs = 10_000

// FTMS notifications may omit heart rate while continuing to send other metrics.
export function heartRateExpiry(expire: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  return {
    update(bpm?: number) {
      if (bpm === undefined) return
      clearTimeout(timer)
      if (bpm > 0) timer = setTimeout(expire, maxSilenceMs)
    },
    stop: () => clearTimeout(timer),
  }
}

export function advertisesHeartRate(services: string[]) {
  return services.some(uuid => normalizeUuid(uuid) === normalizeUuid(HEART_RATE_SERVICE))
}

// HRS 1.0 §3.1.1.1. A notification may change value width or include optional RR data.
export async function subscribeHeartRate(connection: BleConnection, publish: (bpm?: number) => void, failed: () => void) {
  if (!connection.hasService(HEART_RATE_SERVICE)) throw new Error('Heart Rate Service unavailable')
  const fields = await connection.listCharacteristics(HEART_RATE_SERVICE)
  const measurement = fields.find(field => normalizeUuid(field.uuid) === normalizeUuid(MEASUREMENT))
  if (!measurement?.properties.notify) throw new Error('Heart Rate Measurement notifications unavailable')

  const characteristic = await connection.getCharacteristic(HEART_RATE_SERVICE, MEASUREMENT)
  let active = true
  const expiry = heartRateExpiry(() => { if (active) publish(undefined) })
  const stop = await characteristic.startNotifications(bytes => {
    if (!active) return
    const { heartRate } = parseHeartRateData(bytes)
    if (heartRate === undefined) return
    // Bit 1 is meaningful only if the sensor reports contact support (bit 2).
    const value = (bytes[0] & 6) === 4 ? 0 : heartRate
    expiry.update(value)
    publish(value || undefined)
  }, () => {
    if (!active) return
    active = false
    expiry.stop()
    failed()
  })
  return () => {
    active = false
    expiry.stop()
    stop()
  }
}
