import type { EquipmentHold } from './equipmentHold'

type Write = (value: number, canSend: () => boolean) => Promise<void>
type Target = {
  value: number
  from?: number
  write: Write
  retries: number
  checkAfter?: number
  expires: number
  hold?: EquipmentHold
}

const same = (a: number, b: number) => Math.abs(a - b) < .01

// Keep one absolute destination, even when the BLE writer is still busy.
// A timer can expire an intent but never serves as evidence for a retry.
export function createResistanceQueue(update: (value?: number) => void) {
  let latest: Target | undefined
  let writing: Target | undefined
  let dispatch: ReturnType<typeof setTimeout> | undefined
  let expiry: ReturnType<typeof setTimeout> | undefined

  function cancel() {
    clearTimeout(dispatch)
    clearTimeout(expiry)
    dispatch = undefined
    if (!latest) return
    latest = undefined
    update()
  }

  async function flush() {
    dispatch = undefined
    const target = latest
    if (writing || !target) return
    const canSend = () => latest === target && Date.now() < target.expires && target.hold?.active() !== false
    if (!canSend()) return cancel()
    writing = target
    const resume = target.hold?.waitForDevice()
    try {
      await target.write(target.value, canSend)
      // One private status poll is normally 500 ms. Ignore buffered old frames.
      target.checkAfter = Date.now() + 450
      if ((!latest || latest === target) && Date.now() < target.expires) resume?.()
    } catch {
      target.hold?.stop()
      if (latest === target) cancel()
    } finally {
      writing = undefined
      if (latest && latest !== target && !dispatch) void flush()
    }
  }

  return {
    cancel,
    target: () => latest?.value,
    request(value: number, from: number, write: Write, hold?: EquipmentHold) {
      if (hold && (writing || !hold.active())) return
      if (!Number.isFinite(value) || !Number.isFinite(from)) return
      if (latest && same(latest.value, value)) return
      latest = { value, from, write, hold, retries: 0, expires: Date.now() + 3000 }
      update(value)
      clearTimeout(expiry)
      expiry = setTimeout(cancel, 3000)
      if (hold) {
        clearTimeout(dispatch)
        void flush()
        return
      }
      // Coalesce a burst without moving the deadline every time the user taps.
      dispatch ??= setTimeout(flush, 50)
    },
    report({ value, privateCardio }: { value: number; privateCardio: boolean }) {
      const target = latest
      if (!target || !Number.isFinite(value)) return
      if (same(target.value, value)) {
        // An older write may still move the machine away from this level.
        if (writing === target || target.checkAfter !== undefined) cancel()
        return
      }
      if (!privateCardio || target.hold) return
      // A different actual level may be a manual override. Never fight it.
      if (target.from === undefined || !same(target.from, value)) {
        if (target.retries > 0) cancel()
        else target.from = undefined
        return
      }
      if (target.checkAfter === undefined || Date.now() < target.checkAfter) return
      if (target.retries >= 2) return cancel()
      target.retries++
      target.checkAfter = undefined
      void flush()
    },
  }
}
