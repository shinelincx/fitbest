import { describe, expect, it } from 'vitest'
import { pendingReleaseId } from '../native-app/lockerRelease'
import { admissionMethods, reservationLabel, reservationPayment, sameReservation, slotStatus } from '../native-app/reservationStatus'
import type { Booking, Slot } from '../src/api/storeReservationModel'

const box = { useId: 'current', lockTelemetry: false, lastKind: 'pickup', lastResult: 'opened' }

describe('储物柜取物后只重试核对箱格', () => {
  it.each(['opened', 'acknowledged'])('重新进页从 %s 恢复本次使用记录', lastResult => {
    expect(pendingReleaseId({ ...box, lastResult })).toBe('current')
  })
  it('本地待核对状态只对同一次使用有效', () => {
    const stale = { ...box, lastKind: 'deposit' }
    expect(pendingReleaseId(stale, 'current')).toBe('current')
    expect(pendingReleaseId(stale, 'previous')).toBeUndefined()
  })
  it('未确认开柜、补放、带门锁遥测或无使用记录，均不推断为可核对', () => {
    for (const state of [{ lastResult: 'pending' }, { lastResult: 'unknown' }, { lastResult: 'not_opened' },
      { lastKind: 'add' }, { lockTelemetry: true }, { lockTelemetry: undefined }, { useId: null }]) {
      expect(pendingReleaseId({ ...box, ...state })).toBeUndefined()
    }
    expect(pendingReleaseId(undefined)).toBeUndefined()
  })
})

const slot: Slot = {
  startsAt: '2026-12-23T09:00:00+08:00', endsAt: '2026-12-23T10:00:00+08:00',
  opensAt: '2026-12-23T08:40:00+08:00', cutoffAt: '2026-12-23T08:45:00+08:00',
  bookable: true, remaining: 1, cards: [{ benefitId: 'benefit', name: '次卡', kind: 'visit', amount: 1, available: 10 }],
}
const now = Date.parse(slot.opensAt)
const booking: Booking = {
  id: 'booking', gym_id: 'gym', gym_name: '门店', entrance_name: '正门', timezone: 'Asia/Shanghai',
  starts_at: '2026-12-23T01:00:00Z', ends_at: '2026-12-23T02:00:00Z', opens_at: slot.opensAt,
  state: 'confirmed', door_state: 'partial', face_state: 'active', card_state: 'syncing', entered_at: null,
  cancel_reason: null, benefit_id: 'benefit', booked_amount: 1, membership_name: '次卡',
  benefit_kind: 'visit', billing_state: 'held', review_state: null, evidence_time: null,
}

describe('门店预约时段和详情', () => {
  it('名额、截止时间、服务端允许、资格和可用卡全部满足才可预约', () => {
    expect(slotStatus(slot, 'ready', now)).toBe('available')
    for (const eligibility of ['phone_required', 'credential_required', 'pending'] as const) {
      expect(slotStatus(slot, eligibility, now)).toBe('restricted')
    }
    expect(slotStatus({ ...slot, cards: [], bookable: false }, 'ready', now)).toBe('restricted')
    expect(slotStatus({ ...slot, bookable: false }, 'ready', now)).toBe('closed')
    expect(slotStatus({ ...slot, remaining: 0 }, 'pending', now)).toBe('closed')
    expect(slotStatus(slot, 'member_disabled', now)).toBe('closed')
    expect(slotStatus(slot, undefined, now)).toBe('closed')
    expect(slotStatus(slot, 'ready', Date.parse(slot.cutoffAt))).toBe('closed')
  })
  it('相同时间的不同偏移量仍识别已有预约，取消待确认不会显示进行中', () => {
    expect(sameReservation(booking, 'gym', slot)).toBe(true)
    expect(sameReservation(booking, 'other', slot)).toBe(false)
    expect(sameReservation({ ...booking, state: 'cancelled' }, 'gym', slot)).toBe(false)
    expect(slotStatus(slot, 'ready', now, booking)).toBe('booked')
    expect(slotStatus(slot, 'ready', Date.parse(slot.startsAt), booking)).toBe('active')
    const pending = { ...booking, state: 'cancel_pending' }
    expect(slotStatus(slot, 'ready', Date.parse(slot.startsAt), pending)).toBe('pending')
    expect(reservationLabel(pending, now)).toBe('取消待确认')
    expect(reservationLabel(booking, Date.parse(slot.endsAt))).toBe('已结束')
  })
  it('通行方式仅展示有效的刷脸、刷卡标志', () => {
    expect(admissionMethods(booking, now)).toEqual(['刷脸'])
    expect(admissionMethods({ ...booking, card_state: 'active', door_state: 'active' }, now)).toEqual(['刷脸', '刷卡'])
    for (const state of [{ state: 'cancel_pending' }, { state: 'cancelled' }, { member_disabled: true },
      { door_state: 'revoking' }, { face_state: 'failed' }]) {
      expect(admissionMethods({ ...booking, ...state }, now)).toEqual([])
    }
    expect(admissionMethods(booking, Date.parse(slot.endsAt))).toEqual([])
  })
  it('仅按已知卡种显示预约金额或次数，期限卡不展示金额', () => {
    expect(reservationPayment(booking)).toEqual({ name: '次卡', label: '已预占', amount: { value: 1, unit: '次' } })
    expect(reservationPayment({ ...booking, benefit_kind: 'stored', booked_amount: 0 })?.amount).toEqual({ value: 0, unit: '元' })
    expect(reservationPayment({ ...booking, benefit_kind: 'term' })?.amount).toBeUndefined()
    expect(reservationPayment({ ...booking, booked_amount: null })?.amount).toBeUndefined()
    expect(reservationPayment({ ...booking, membership_name: null })).toBeUndefined()
  })
})
