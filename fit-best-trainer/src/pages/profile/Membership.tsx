import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import PageHeader from '../../components/PageHeader'
import { useAuth } from '../../context/AuthContext'
import { useMessageRequest } from '../../hooks/useMessageRequest'

type Benefit = { id: string; kind: string; balance: number; held: number; available: number }
type Card = {
  id: string; name: string; gym_name: string; starts_on: string; ends_on: string | null
  state: string; pending_change: boolean; benefits: Benefit[]; current_status: string
}
type Entry = {
  id: string; card_name: string; gym_name: string; kind: string; benefit_kind: string | null
  delta: number; remaining: number; details: string; created_at: string
}
type Change = {
  id: string; card_name: string; kind: string; state: string; reason: string | null; requested_at: string
  old_ends_on: string | null; new_ends_on: string | null; approved_amount: number | null
  actual_amount: number | null; refund_receipt: string | null
}
type Section = 'cards' | 'entries' | 'changes'

const benefitNames: Record<string, string> = { term: '期限入场', visit: '入场次数', stored: '储值余额', personal: '私教课时', group: '团课课时' }
const units: Record<string, string> = { visit: '次', stored: '元', personal: '课时', group: '课时' }
const states: Record<string, string> = { active: '有效', stopped: '已停卡', refunded: '已退卡', upcoming: '待生效', expired: '已到期' }
const changes: Record<string, string> = { stop: '停卡', resume: '复卡', extend: '延期', transfer: '转出', transfer_in: '转入', refund: '退卡' }
const decisions: Record<string, string> = { pending: '待审批', approved: '已同意', rejected: '已拒绝' }
const button = 'min-h-11 rounded-lg border border-border px-4 text-sm font-medium disabled:opacity-50'
const panel = 'rounded-lg border border-border bg-surface p-4'

export default function Membership() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const { t, i18n } = useTranslation()
  const [view, setView] = useState<Section>('cards')
  const [filter, setFilter] = useState('')
  const [page, setPage] = useState(0)
  const query = view === 'entries' && filter ? '&cardId=' + encodeURIComponent(filter) : ''
  const { data, error, reload } = useMessageRequest<Card[] | Entry[] | Change[]>(
    '/me/membership/' + view + '?offset=' + page * 50 + query, user?.id, true)

  function show(section: Section, card = '') {
    setView(section)
    setFilter(card)
    setPage(0)
  }

  return <section className="mx-auto max-w-2xl space-y-4 px-5 py-5">
    <PageHeader title="我的会员卡" onBack={() => navigate('/profile')} />
    <nav className="flex flex-wrap gap-2" aria-label={t('会员卡与明细')}>
      <button className={button} aria-pressed={view === 'cards'} onClick={() => show('cards')}>{t('持有的卡')}</button>
      <button className={button} aria-pressed={view === 'entries' && !filter} onClick={() => show('entries')}>{t('全部明细')}</button>
      <button className={button} aria-pressed={view === 'changes'} onClick={() => show('changes')}>{t('卡务记录')}</button>
    </nav>
    {error && <div className={panel} role="alert">
      <p>{t('会员卡数据加载失败')}</p><button className={button + ' mt-3'} onClick={reload}>{t('重试')}</button>
    </div>}
    {!error && !data && <p role="status">{t('加载中…')}</p>}
    {data?.length === 0 && <p className={panel}>{t(view === 'cards' ? '暂无会员卡' : '暂无明细')}</p>}
    {view === 'cards' && (data as Card[] | undefined)?.map(item => <article className={panel} key={item.id}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold">{item.name}</h2>
        <span className="text-sm text-text-sub">{t(states[item.current_status] || states[item.state] || item.state)}</span>
      </div>
      <p className="mt-1 text-sm text-text-sub">{item.gym_name} · {item.starts_on} — {item.ends_on || t('长期')}</p>
      {item.pending_change && <p className="mt-2 text-sm">{t('卡务审批中')}</p>}
      <ul className="my-3 divide-y divide-border">
        {item.benefits.map(b => <li className="flex flex-wrap items-baseline justify-between gap-1 py-2 text-sm" key={b.id}>
          <span>{t(benefitNames[b.kind] || b.kind)}</span>
          <span>{b.kind === 'term' ? t('有效期内入场') : <>{t('可用')} {b.available} {t(units[b.kind])}
            {b.held > 0 && <span className="ml-2 text-text-sub">{t('已预占')} {b.held} {t(units[b.kind])}</span>}</>}</span>
        </li>)}
      </ul>
      <button className={button} onClick={() => show('entries', item.id)}>{t('查看此卡明细')}</button>
    </article>)}
    {view === 'entries' && (data as Entry[] | undefined)?.map(entry => <article className={panel} key={entry.id}>
      <h2 className="font-semibold">{entry.card_name}</h2>
      <p className="mt-1 text-xs text-text-sub">{entry.gym_name} · <time dateTime={entry.created_at}>
        {new Date(entry.created_at).toLocaleString(i18n.language)}</time></p>
      <p className="mt-3 break-words text-sm">{entry.details}</p>
      {entry.benefit_kind && units[entry.benefit_kind] && <p className="mt-2 text-sm">
        {t(benefitNames[entry.benefit_kind])} {entry.delta > 0 ? '+' : ''}{entry.delta} {t(units[entry.benefit_kind])}
        <span className="ml-3 text-text-sub">{t('变动后剩余')} {entry.remaining} {t(units[entry.benefit_kind])}</span>
      </p>}
    </article>)}
    {view === 'changes' && (data as Change[] | undefined)?.map(change => <article className={panel} key={change.id}>
      <h2 className="font-semibold">{change.card_name} · {t(changes[change.kind])}</h2>
      <p className="mt-1 text-xs text-text-sub">{t(decisions[change.state])} · {new Date(change.requested_at).toLocaleString(i18n.language)}</p>
      {change.reason && <p className="mt-2 break-words text-sm">{change.reason}</p>}
      {change.kind === 'extend' && <p className="mt-2 text-sm">{t('到期日')} {change.old_ends_on || t('长期')} → {change.new_ends_on}</p>}
      {change.approved_amount !== null && <p className="mt-2 text-sm">{t('核准退款')} {change.approved_amount} {t('元')} · {' '}
        {change.actual_amount === null ? t('待退款') : t('实退') + ' ' + change.actual_amount + ' ' + t('元')}</p>}
      {change.refund_receipt && <p className="break-words text-sm">{t('退款凭据')} {change.refund_receipt}</p>}
    </article>)}
    {(page > 0 || data?.length === 50) && <nav className="flex justify-between" aria-label={t('分页')}>
      <button disabled={!page} className={button} onClick={() => setPage(page - 1)}>{t('上一页')}</button>
      <button disabled={data?.length !== 50} className={button} onClick={() => setPage(page + 1)}>{t('下一页')}</button>
    </nav>}
  </section>
}
