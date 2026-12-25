export const HOLD_DELAY = 450
const STEP_INTERVAL = 200

// Pressable recognizes a hold. Each tick asks for one real step, never a
// catch-up burst. The BLE queue checks the same gesture at the point of write.
export function repeatEquipmentStep(step: (hold: EquipmentHold) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let active = true
  let waiting = false
  const hold: EquipmentHold = {
    active: () => active,
    // A slow device should not cost an extra interval after confirming its last step.
    waitForDevice() {
      waiting = true
      const due = Date.now() + STEP_INTERVAL
      return () => {
        if (!active || !waiting) return
        waiting = false
        timer = setTimeout(tick, Math.max(0, due - Date.now()))
      }
    },
    stop() {
      active = false
      clearTimeout(timer)
    },
  }
  function tick() {
    if (!active) return
    step(hold)
    if (active && !waiting) timer = setTimeout(tick, STEP_INTERVAL)
  }
  tick()
  return hold
}

export type EquipmentHold = { active: () => boolean; stop: () => void; waitForDevice: () => () => void }
