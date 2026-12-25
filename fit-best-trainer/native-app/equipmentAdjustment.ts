import type { DeviceMetrics } from '../src/ble/ftms'
import type { EquipmentHold } from './equipmentHold'

export type AdjustmentTarget = { field: 'speed' | 'incline' | 'resistance'; value: number }
type Write = (canSend: () => boolean) => Promise<void>
type Intent = { target: AdjustmentTarget; write: Write; expires: number; hold?: EquipmentHold }

// The private treadmill writes both fields in one command. Track one in-flight
// change, and at most one newer, explicit user selection on the same field.
export function trackAdjustment(
  update: (target?: AdjustmentTarget) => void,
  warn?: (reason: 'timeout' | 'failed') => void,
) {
  let current: { target: AdjustmentTarget; written: boolean; confirmed: boolean; timedOut: boolean; suspended: boolean
    resumeHold?: () => void } | undefined
  let queued: Intent | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let expiry: ReturnType<typeof setTimeout> | undefined

  function cancel() {
    clearTimeout(timer)
    clearTimeout(expiry)
    queued = undefined
    if (!current) return
    current = undefined
    update()
  }

  function discardQueued() {
    clearTimeout(expiry)
    if (!queued) return
    queued = undefined
    update(current?.target)
  }

  function confirmed() {
    if (!current?.written || !current.confirmed) return
    const next = queued
    if (!next || next.expires <= Date.now()) {
      const resume = !current.suspended && !current.timedOut ? current.resumeHold : undefined
      cancel()
      resume?.()
      return
    }
    clearTimeout(timer)
    clearTimeout(expiry)
    queued = undefined
    void send(next)
  }

  async function send({ target, write, expires, hold }: Intent) {
    const operation = { target, written: false, confirmed: false, timedOut: false, suspended: false,
      resumeHold: hold?.waitForDevice() }
    current = operation
    update(target)
    timer = setTimeout(() => {
      if (current !== operation) return
      operation.timedOut = true
      hold?.stop()
      discardQueued()
      warn?.('timeout')
      // A delayed write must not overlap the next command.
      if (operation.written) cancel()
    }, 5000)
    try {
      await write(() => current === operation && !operation.suspended && Date.now() < expires && hold?.active() !== false)
      if (current !== operation) return
      operation.written = true
      if (operation.timedOut) cancel()
      else confirmed()
    } catch {
      hold?.stop()
      if (current !== operation) return
      cancel()
      if (!operation.timedOut && !operation.suspended) warn?.('failed')
    }
  }

  return {
    cancel,
    suspend() {
      discardQueued()
      if (current) current.suspended = true
    },
    target: () => queued?.target ?? current?.target,
    report(metrics: DeviceMetrics) {
      if (!current) return
      const actual = metrics[current.target.field]
      if (actual === undefined) return
      // FTMS speed can advance by one hundredth. An adjacent step is not an acknowledgement.
      current.confirmed = Math.abs(actual - current.target.value) < 0.005
      confirmed()
    },
    async apply(target: AdjustmentTarget, write: Write, hold?: EquipmentHold) {
      // A held key takes one confirmed step at a time. Skipped ticks are lost.
      if (hold && (!hold.active() || current)) return
      const intent = { target, write, hold, expires: Date.now() + 1200 }
      if (!current) return send(intent)
      if (current.timedOut || current.suspended || target.field !== current.target.field) return
      if (target.value === current.target.value) return discardQueued()
      queued = intent
      update(target)
      clearTimeout(expiry)
      expiry = setTimeout(discardQueued, 1200)
    },
  }
}
