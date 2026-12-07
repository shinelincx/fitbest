export const benefits = { term: '期限入场', visit: '次卡', stored: '储值', personal: '私教课', group: '团课' }
export type BenefitKind = keyof typeof benefits
export const operations = { stop: '停卡', resume: '复卡', extend: '延期', transfer: '转让', refund: '退卡' }
export type ChangeKind = keyof typeof operations
export type Gym = { id: string; name: string; org_id: string }
export type Product = {
  id: string
  name: string
  price: number
  duration_months: number | null
  gym_ids: string[]
  benefits: { kind: BenefitKind; amount: number }[]
}
export type Card = {
  id: string
  name: string
  member_id: string
  member_name: string
  member_enabled?: boolean
  starts_on: string
  ends_on: string | null
  gym_id: string
  gym_ids: string[]
  gym_name: string
  pending_change: boolean
  state: 'active' | 'stopped' | 'refunded'
  current_status: 'upcoming' | 'expired' | 'active' | 'stopped' | 'refunded'
  benefits: { id: string; kind: BenefitKind; balance: number; held: number; available: number }[]
}
export type Change = {
  id: string
  card_id: string
  kind: ChangeKind
  card_name: string
  member_name: string
  reason: string
  target_name?: string
  state: 'approved' | 'rejected' | 'pending'
  old_ends_on?: string
  new_ends_on?: string
  requested_by: string
  requester: string
  requested_at: string
  reviewer?: string
  reviewed_at?: string
  approved_amount: number | null
  actual_amount: number | null
  refund_receipt: string | null
}
export type Contact = {
  id: string
  name: string
  member_name: string
  contact_phone: string | null
  ends_on: string
  node_days: number
}
export type Entry = {
  id: string
  card_name: string
  member_name: string
  gym_name: string
  kind: string
  benefit_kind: BenefitKind | null
  delta: number
  remaining: number
  details: string
  created_at: string
}
export type Review = {
  booking_id: string
  starts_at: string
  ends_at: string
  member_name: string
  card_name: string
  benefit_kind: BenefitKind
  amount: number
  review_state: string
  evidence: string | null
  occurred_at: string | null
}
export type Dialog =
  | { type: 'product'; item?: Product }
  | { type: 'issue' }
  | { type: 'price'; price: number | null }
  | { type: 'recharge' | 'lesson' | 'change'; card: Card }
  | { type: 'review' | 'receipt'; change: Change }
  | { type: 'evidence' | 'lateReview' | 'noEntry'; booking: Review }

export const cardStates = {
  upcoming: '未生效',
  expired: '已到期',
  active: '可用',
  stopped: '已停卡',
  refunded: '已退卡',
}
export const changeStates = { pending: '待审批', approved: '已批准', rejected: '已驳回' }
export const reviewStates: Record<string, string> = {
  awaiting_verification: '已结束，等待入场核验',
  unverified: '待门店核对',
  submitted: '待组织复核',
  approved: '待会员确认',
  declined: '复核未通过',
  settled: '已补扣',
  difference: '待处理差异',
}
export const entryKinds: Record<string, string> = {
  issue_term: '发卡',
  issue_visit: '发卡',
  issue_stored: '发卡',
  issue_personal: '发卡',
  issue_group: '发卡',
  recharge: '充值',
  lesson: '课时核销',
  admission: '预约入场',
}
export function dateTime(value?: string | null) {
  return value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '—'
}
export function benefitText(kind: BenefitKind, amount: number) {
  if (kind === 'term') return '期限内入场'
  const unit = kind === 'stored' ? '元' : kind === 'visit' ? '次' : '课时'
  return benefits[kind] + ' ' + amount + ' ' + unit
}
