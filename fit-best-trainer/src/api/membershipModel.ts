export type Benefit = { id: string; kind: string; balance: number; held: number; available: number }
export type Card = {
  id: string; name: string; gym_name: string; starts_on: string; ends_on: string | null
  state: string; pending_change: boolean; benefits: Benefit[]; current_status: string
}
export type Entry = {
  id: string; card_name: string; gym_name: string; kind: string; benefit_kind: string | null
  delta: number; remaining: number; details: string; created_at: string
}
export type Change = {
  id: string; card_name: string; kind: string; state: string; reason: string | null; requested_at: string
  old_ends_on: string | null; new_ends_on: string | null; approved_amount: number | null
  actual_amount: number | null; refund_receipt: string | null
}

export const benefitNames: Record<string, string> = { term: '期限入场', visit: '入场次数', stored: '储值余额', personal: '私教课时', group: '团课课时' }
export const units: Record<string, string> = { visit: '次', stored: '元', personal: '课时', group: '课时' }
export const entryNames: Record<string, string> = { recharge: '储值充值', lesson: '课时扣减', admission: '预约入场' }
export const states: Record<string, string> = { active: '有效', stopped: '已停卡', refunded: '已退卡', upcoming: '待生效', expired: '已到期' }
export const changes: Record<string, string> = { stop: '停卡', resume: '复卡', extend: '延期', transfer: '转出', transfer_in: '转入', refund: '退卡' }
export const decisions: Record<string, string> = { pending: '待审批', approved: '已同意', rejected: '已拒绝' }
