import type { Booking } from './storeReservationModel'

export function nextStorageWindow(bookings: Booking[], gymId: string, now: number) {
  const windows = bookings
    .filter(booking => booking.gym_id === gymId && booking.state === 'confirmed')
    .map(booking => ({
      opensAt: Date.parse(booking.opens_at), endsAt: Date.parse(booking.ends_at),
      timezone: booking.timezone,
    }))
    .filter(({ opensAt, endsAt }) => opensAt < endsAt && now < endsAt)
    .sort((a, b) => a.opensAt - b.opensAt)
  const [nearest, ...following] = windows
  if (!nearest) return

  let endsAt = nearest.endsAt
  for (const window of following) {
    if (window.opensAt > endsAt) break
    endsAt = Math.max(endsAt, window.endsAt)
  }
  return { ...nearest, endsAt }
}
