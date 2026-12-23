import { states, type Availability, type Booking, type Slot } from '../src/api/storeReservationModel'

export function sameReservation(booking: Booking, gymId: string, slot: Slot) {
  return booking.gym_id === gymId && (booking.state === 'confirmed' || booking.state === 'cancel_pending')
    && Date.parse(booking.starts_at) === Date.parse(slot.startsAt) && Date.parse(booking.ends_at) === Date.parse(slot.endsAt)
}

export function slotStatus(slot: Slot, eligibility: Availability['eligibility'] | undefined, now: number, booking?: Booking) {
  if (booking?.state === 'cancel_pending') return 'pending'
  if (booking?.state === 'confirmed') {
    if (now >= Date.parse(booking.ends_at)) return 'closed'
    return now >= Date.parse(booking.starts_at) ? 'active' : 'booked'
  }
  if (!(Date.parse(slot.cutoffAt) > now && slot.remaining > 0) || !eligibility || eligibility === 'member_disabled') return 'closed'
  if (eligibility !== 'ready' || !slot.cards.length) return 'restricted'
  return slot.bookable ? 'available' : 'closed'
}

export function reservationLabel(booking: Booking, now: number) {
  if (booking.state === 'cancel_pending') return '取消待确认'
  if (booking.state === 'confirmed' && now >= Date.parse(booking.ends_at)) return states.finished
  return states[booking.state] ?? '待核对'
}

export function admissionMethods(booking: Booking, now: number) {
  const methods: string[] = []
  if (booking.state !== 'confirmed' || booking.member_disabled || !(now < Date.parse(booking.ends_at))) return methods
  if (booking.door_state !== 'active' && booking.door_state !== 'partial') return methods
  if (booking.face_state === 'active') methods.push('刷脸')
  if (booking.card_state === 'active') methods.push('刷卡')
  return methods
}

const billingLabels: Record<string, string> = { held: '已预占', settled: '已结算', released: '已释放', unverified: '待人工核对' }

export function reservationPayment(booking: Booking) {
  if (!booking.membership_name) return undefined
  const unit = booking.benefit_kind === 'visit' ? '次' : booking.benefit_kind === 'stored' ? '元' : undefined
  return {
    name: booking.membership_name,
    label: billingLabels[booking.billing_state ?? ''] ?? '待核对',
    amount: unit && booking.booked_amount != null ? { value: booking.booked_amount, unit } : undefined,
  }
}
