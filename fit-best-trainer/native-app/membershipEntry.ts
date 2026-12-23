import { entryNames, units, type Entry } from '../src/api/membershipModel'

export function membershipEntry(entry: Pick<Entry, 'kind' | 'benefit_kind' | 'details' | 'delta' | 'remaining'>) {
  const issue = entry.kind.startsWith('issue_')
  const title = issue ? '发卡' : Object.hasOwn(entryNames, entry.kind) ? entryNames[entry.kind] : '会员卡变动'
  const text = entry.details?.trim() ?? ''
  const note = issue ? text.replace(/^发卡[：:]\s*/, '') : text
  const benefit = entry.benefit_kind
  const unit = benefit && Object.hasOwn(units, benefit) ? units[benefit] : undefined
  // A term membership is date-based. Its ledger may contain zero placeholders.
  const amount = unit && Number.isFinite(entry.delta) && Number.isFinite(entry.remaining) ? {
    delta: (entry.delta > 0 ? '+' : '') + entry.delta,
    balance: entry.remaining,
    label: benefit === 'stored' ? '变动后余额' : '变动后剩余',
    unit,
  } : undefined
  return { title, note: note === title ? '' : note, amount }
}
