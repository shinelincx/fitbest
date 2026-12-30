export const states: Record<string, string> = {
  confirmed: '已确认', cancelled: '已取消', cancel_pending: '入场状态待确认，预约暂未取消', finished: '已结束',
  queued: '门禁准备中', syncing: '门禁准备中', failed: '门禁暂未就绪', revoking: '撤权待确认', revoked: '已撤权',
}
export type Gym = { id: string; name: string; address: string | null; timezone: string; org_name: string }
export type AdmissionOption = { benefitId: string; name: string; kind: 'term' | 'visit' | 'stored'; amount: number; available: number }
export type Slot = { startsAt: string; endsAt: string; opensAt: string; cutoffAt: string; bookable: boolean; remaining: number; cards: AdmissionOption[]; cardIssue?: string }
export function optionLabel(option: AdmissionOption) {
  if (option.kind === 'term') return option.name + ' · 期限内入场'
  const unit = option.kind === 'visit' ? '次' : '元'
  return `${option.name} · 本次 ${option.amount} ${unit}（可用 ${option.available} ${unit}）`
}
export const requirements = {
  credential_required: {
    title: '预约前请先开通门禁',
    description: '请联系门店管理员开通门禁后再预约。',
  },
  phone_required: {
    title: '开通门禁前请先验证手机号',
    description: '请联系门店管理员核对手机号并协助开通门禁。',
  },
  pending: {
    title: '门禁凭证正在审核',
    description: '请等待审核通过后再预约。如需了解进度，请联系门店管理员。',
  },
}
export const memberDisabledMessage = '会员已禁用，请联系门店'
export type Requirement = { title: string; description: string }
export type Availability = { eligibility: 'ready' | 'member_disabled' | keyof typeof requirements; slots: Slot[] }
export type Booking = {
  id: string; gym_id: string; gym_name: string; entrance_name: string; timezone: string
  starts_at: string; ends_at: string; opens_at: string; state: string; door_state: string
  face_state: string | null; card_state: string | null; entered_at: string | null; cancel_reason: string | null
  benefit_id: string | null; booked_amount: number | null; membership_name: string | null
  benefit_kind: string | null; billing_state: string | null; review_state: string | null
  evidence_time: string | null; member_disabled?: boolean
}
export function canCancel(booking: Booking, now: number) {
  return !booking.member_disabled && ['confirmed', 'cancel_pending'].includes(booking.state)
    && !booking.entered_at && now < Date.parse(booking.starts_at)
}

export function time(value: string, timezone: string, hourCycle?: 'h12' | 'h23') {
  return new Intl.DateTimeFormat(undefined, {
    timeZone: timezone, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle,
  }).format(new Date(value))
}

export const membershipRequirement: Requirement = {
  title: '预约需要可用会员卡',
  description: '请联系门店管理员核对会员卡的入场权益。',


}

export function cardRequirement(reason?: string): Requirement {
  if (reason === '请先办理并关联会员卡') return {
    ...membershipRequirement,
    title: '预约前请先关联会员卡',
    description: '请联系门店管理员办理会员卡，或将已有会员卡关联到当前账号。',
  }
  return reason ? { ...membershipRequirement, description: reason + '。' + membershipRequirement.description } : membershipRequirement
}
