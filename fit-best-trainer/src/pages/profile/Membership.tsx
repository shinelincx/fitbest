import { CalendarDays, ChevronRight, CreditCard, History, ReceiptText, Store } from 'lucide-react'
import AppLoading from '../../components/AppLoading'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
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

const benefitNames: Record<string, string> = { term: '期限入场', visit: '入场次数', stored: '储值余额', personal: '私教课时', group: '团课课时' }
const units: Record<string, string> = { visit: '次', stored: '元', personal: '课时', group: '课时' }
const entryNames: Record<string, string> = { recharge: '储值充值', lesson: '课时扣减', admission: '预约入场' }
const states: Record<string, string> = { active: '有效', stopped: '已停卡', refunded: '已退卡', upcoming: '待生效', expired: '已到期' }
const changes: Record<string, string> = { stop: '停卡', resume: '复卡', extend: '延期', transfer: '转出', transfer_in: '转入', refund: '退卡' }
const decisions: Record<string, string> = { pending: '待审批', approved: '已同意', rejected: '已拒绝' }
const button = 'min-h-11 rounded-lg border border-border px-4 text-sm font-medium disabled:opacity-50'
const panel = 'rounded-xl border border-border bg-surface p-4'

export default function Membership() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const { state } = useLocation()
  const { t, i18n } = useTranslation()
  const [params, setParams] = useSearchParams()
  const view = params.get('view') === 'changes' ? 'changes' : 'cards'
  const [detail, setDetail] = useState<{ id: string; title: string }>()
  const [page, setPage] = useState(0)
  const { data, error, reload } = useMessageRequest<Card[] | Change[]>(
    '/me/membership/' + view + '?offset=' + page * 50, user?.id, true)

  return <section className="mx-auto max-w-2xl space-y-4 px-5 py-5">
    <PageHeader title={view === 'changes' ? '卡务记录' : '我的会员卡'}
      onBack={() => view === 'changes' ? (setPage(0), setParams({}, { replace: true })) : state?.fromReservation ? navigate(-1) : navigate('/profile')}
      action={view === 'cards' && <button className={button + ' inline-flex items-center gap-1.5 bg-surface'} onClick={() => { setPage(0); setParams({ view: 'changes' }, { replace: true }) }}>
        <History size={16} />{t('卡务记录')}
      </button>} />
    {error && <div className={panel} role="alert">
      <p>{t('会员卡数据加载失败')}</p><button className={button + ' mt-3'} onClick={reload}>{t('重试')}</button>
    </div>}
    {!error && !data && <AppLoading />}
    {data?.length === 0 && <div className={panel + ' flex min-h-44 flex-col items-center justify-center gap-3 text-sm text-text-sub'}>
      <span className="grid size-12 place-items-center rounded-full bg-primary/10 text-primary-dark">
        {view === 'cards' ? <CreditCard /> : <History />}
      </span>
      {t(view === 'cards' ? '暂无会员卡' : '暂无记录')}
    </div>}
    {view === 'cards' && (data as Card[] | undefined)?.map(item => <article className="space-y-2" key={item.id}>
      <div className={`relative isolate flex min-h-48 flex-col justify-between gap-4 overflow-hidden rounded-2xl bg-linear-to-br p-5 text-white shadow-sm ${
        item.benefits.some(b => b.kind === 'stored') && !item.benefits.some(b => b.kind === 'term')
          ? 'bg-[#10282e] from-[#184652] to-[#101f30] [--card-accent:#a9ede5] [--card-ring:#78d7d2]'
          : 'bg-[#252421] from-[#383732] to-[#191a1a] [--card-accent:#edcf9e] [--card-ring:#cfab72]'
      }`}>
        <span aria-hidden="true" className="pointer-events-none absolute -right-14 -top-16 -z-10 size-64 rounded-full border-[20px] border-[color:var(--card-ring)]/15" />
        <span aria-hidden="true" className="pointer-events-none absolute -right-9 -top-11 -z-10 size-52 rounded-full border border-[color:var(--card-ring)]/40" />
        <div className="flex items-center justify-between gap-3">
          <span className="font-display text-sm font-bold tracking-[0.18em] text-[color:var(--card-accent)]">FITBEST</span>
          <span className="text-xs text-[color:var(--card-accent)]">{t(states[item.current_status] || states[item.state] || item.state)}</span>
        </div>
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <h2 className="break-words font-display text-[24px] font-bold leading-tight">{item.name}</h2>
            {item.benefits.some(b => b.kind === 'term') && <p className="mt-1 text-[13px] text-[color:var(--card-accent)]">{t('有效期内入场')}</p>}
            {item.benefits.filter(b => b.kind === 'stored').map(b => <p key={b.id} className="mt-1 text-[13px] text-[color:var(--card-accent)]">
              {t('储值余额')} · {t('可用')} <strong className="tabular-nums">{b.available}</strong> {t('元')}
              {b.held > 0 && <span className="ml-2">{t('已预占')} {b.held} {t('元')}</span>}
            </p>)}
            <p className="mt-2 flex items-center gap-2 text-[14px] leading-5 text-white/80"><Store size={15} className="shrink-0" />{item.gym_name}</p>
            <p className="mt-1 flex items-center gap-2 text-[14px] leading-5 tabular-nums text-white/75"><CalendarDays size={15} className="shrink-0" />{item.starts_on} — {item.ends_on || t('长期')}</p>
          </div>
          <button className="inline-flex min-h-11 shrink-0 flex-col justify-end text-[14px] font-medium text-white/85" onClick={() => setDetail({ id: item.id, title: item.name })}>
            <span className="inline-flex items-center gap-1 leading-5">{t('查看明细')}<ChevronRight size={14} /></span>
          </button>
        </div>
      </div>
      {item.pending_change && <p className="text-sm text-primary-dark">{t('卡务审批中')}</p>}
      {item.benefits.some(b => b.kind !== 'term' && b.kind !== 'stored') && <ul className="grid grid-cols-2 gap-2">
        {item.benefits.filter(b => b.kind !== 'term' && b.kind !== 'stored').map(b => <li className="rounded-lg border border-border bg-surface px-3 py-2.5" key={b.id}>
          <p className="text-[13px] text-text-sub">{t(benefitNames[b.kind] || b.kind)}</p>
            <p className="mt-1 break-words"><span className="text-xs text-text-sub">{t('可用')} </span><strong className="font-display text-xl tabular-nums">{b.available}</strong> <span className="text-xs">{t(units[b.kind] || '')}</span></p>
            {b.held > 0 && <p className="text-xs text-text-sub">{t('已预占')} {b.held} {t(units[b.kind] || '')}</p>}
        </li>)}
      </ul>}
    </article>)}
    {view === 'changes' && (data as Change[] | undefined)?.map(change => <article className={panel} key={change.id}>
      <h2 className="flex items-center gap-2 font-semibold"><History size={18} className="shrink-0 text-primary" />{change.card_name} · {t(changes[change.kind])}</h2>
      <p className="mt-1 text-xs text-text-sub">{t(decisions[change.state])} · {new Date(change.requested_at).toLocaleString(i18n.language)}</p>
      {change.reason && <p className="mt-2 break-words text-sm">{change.reason}</p>}
      {change.kind === 'extend' && <p className="mt-2 text-sm">{t('到期日')} {change.old_ends_on || t('长期')} → {change.new_ends_on}</p>}
      {change.approved_amount !== null && <p className="mt-2 text-sm">{t('核准退款')} {change.approved_amount} {t('元')} · {' '}
        {change.actual_amount === null ? t('待退款') : t('实退') + ' ' + change.actual_amount + ' ' + t('元')}</p>}
      {change.refund_receipt && <p className="break-words text-sm">{t('退款凭据')} {change.refund_receipt}</p>}
    </article>)}
    {detail && <EntryDialog userId={user?.id} cardId={detail.id} title={detail.title} close={() => setDetail(undefined)} />}
    {(page > 0 || data?.length === 50) && <nav className="flex justify-between" aria-label={t('分页')}>
      <button disabled={!page} className={button} onClick={() => setPage(page - 1)}>{t('上一页')}</button>
      <button disabled={data?.length !== 50} className={button} onClick={() => setPage(page + 1)}>{t('下一页')}</button>
    </nav>}
  </section>
}

function EntryDialog({ userId, cardId, title, close }: { userId?: string; cardId: string; title: string; close: () => void }) {
  const { t, i18n } = useTranslation()
  const dialog = useRef<HTMLDialogElement>(null)
  const [page, setPage] = useState(0)
  useEffect(() => { dialog.current?.showModal() }, [])
  const { data, error, reload } = useMessageRequest<Entry[]>(
    '/me/membership/entries?offset=' + page * 50 + '&cardId=' + encodeURIComponent(cardId), userId, true)
  return <dialog ref={dialog} onClose={close} aria-labelledby="membership-detail-title"
    style={{ margin: 'auto' }} className="fixed inset-0 w-[min(92vw,30rem)] overflow-hidden rounded-2xl bg-surface p-0 text-text backdrop:bg-black/45">
    <div className="flex max-h-[75dvh] flex-col">
      <header className="shrink-0 px-5 pt-5">
        <h2 id="membership-detail-title" className="text-xl font-bold">{t('明细')}</h2>
        <p className="mt-2 flex items-center gap-2 break-words font-semibold"><CreditCard size={18} className="shrink-0 text-primary" />{title}</p>
      </header>
      <div className="space-y-4 overflow-y-auto px-5 py-4">
        {error ? <div role="alert">{t('会员卡数据加载失败')} <button className={button} onClick={reload}>{t('重试')}</button></div>
          : !data ? <p role="status">{t('加载中…')}</p> : !data.length && <p className="py-4 text-center text-sm text-text-sub">{t('暂无明细')}</p>}
        <div className="space-y-3">
          {data?.map(entry => {
            const action = entry.kind.startsWith('issue_') ? '发卡' : entryNames[entry.kind]
            const description = entry.details?.trim()
            const title = action ? t(action) : description || t('会员卡变动')
            const note = action === '发卡' ? description?.replace(/^发卡[：:]\s*/, '') : description
            const unit = entry.benefit_kind ? units[entry.benefit_kind] : undefined
            return <article className="flex gap-3 rounded-lg bg-surface-2 px-3 py-3" key={entry.id}>
            <span className="mt-0.5 shrink-0 text-text-sub"><ReceiptText size={17} /></span>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                <h3 className="min-w-0 break-words text-sm font-semibold">{title}</h3>
                {unit && <strong className="text-sm tabular-nums">
                  {entry.delta > 0 ? '+' : ''}{entry.delta} {t(unit)}
                </strong>}
              </div>
              {unit && <p className="text-xs text-text-sub">
                {t(entry.benefit_kind === 'stored' ? '变动后余额' : '变动后剩余')} {entry.remaining} {t(unit)}
              </p>}
              {note && note !== title && <p className="break-words text-xs text-text-sub">{note}</p>}
              <p className="flex flex-wrap items-baseline gap-x-1.5 text-xs text-text-sub">
                {entry.gym_name && <span>{entry.gym_name}<span aria-hidden="true"> ·</span></span>}
                <time className="tabular-nums" dateTime={entry.created_at}>
                  {new Date(entry.created_at).toLocaleString(i18n.language, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                </time>
              </p>
            </div>
          </article>
          })}
        </div>
        {(page > 0 || data?.length === 50) && <nav aria-label={t('分页')} className="flex justify-between">
          <button className={button} disabled={!page} onClick={() => setPage(page - 1)}>{t('上一页')}</button>
          <button className={button} disabled={data?.length !== 50} onClick={() => setPage(page + 1)}>{t('下一页')}</button>
        </nav>}
      </div>
      <footer className="shrink-0 px-5 pb-5">
        <button className="min-h-11 w-full rounded-lg bg-text text-sm font-semibold text-surface" onClick={() => dialog.current?.close()}>{t('返回')}</button>
      </footer>
    </div>
  </dialog>
}