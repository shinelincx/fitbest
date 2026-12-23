type PickupState = {
  lockTelemetry?: boolean
  useId: string | null
  lastKind: string | null
  lastResult: string | null
}

export function pickupAccepted(result: string | null) {
  return result === 'opened' || result === 'acknowledged'
}

// Without lock telemetry a successful pickup only needs /finish, even after remount.
export function pendingReleaseId(own: PickupState | undefined, pending?: string) {
  if (own?.lockTelemetry !== false || !own.useId) return undefined
  return pending === own.useId || (own.lastKind === 'pickup' && pickupAccepted(own.lastResult))
    ? own.useId : undefined
}
