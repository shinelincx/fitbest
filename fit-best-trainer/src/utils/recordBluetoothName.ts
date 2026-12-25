// Store a display name only. Never substitute a connection identifier or
// the translated category used by the device picker for unnamed peripherals.
export function recordBluetoothName(value: unknown, deviceId?: string): string | undefined {
  if (typeof value !== 'string') return
  const name = value.replace(/[\s\p{Cc}]+/gu, ' ').trim()
  if (!name || name === deviceId || /^(?:[\da-f]{2}[:-]){5}[\da-f]{2}$/i.test(name)
    || /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(name)) return
  return Array.from(name).slice(0, 248).join('')
}
