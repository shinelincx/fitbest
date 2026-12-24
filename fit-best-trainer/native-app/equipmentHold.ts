export const HOLD_DELAY = 600

// Pressable recognizes a hold. Each tick asks for one real step, never a
// catch-up burst. The BLE queue checks the same gesture at the point of write.
export function repeatEquipmentStep(step: (hold: EquipmentHold) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let active = true
  const hold: EquipmentHold = {
    active: () => active,
    stop() {
      active = false
      clearTimeout(timer)
    },
  }
  function tick() {
    if (!active) return
    step(hold)
    if (active) timer = setTimeout(tick, 250)
  }
  tick()
  return hold
}

export type EquipmentHold = { active: () => boolean; stop: () => void }
