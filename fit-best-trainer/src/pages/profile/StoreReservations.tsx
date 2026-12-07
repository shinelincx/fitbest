import AppLoading from '../../components/AppLoading'
import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { CalendarDays, ChevronRight, CreditCard, KeyRound, ListChecks, MapPin, Package, RefreshCw, Store } from 'lucide-react'
import { isNative } from '../../platform/runtime'
import EmptyRecords from '../../components/EmptyRecords'
import PageHeader from '../../components/PageHeader'
import { request } from '../../api/client'
import { useAuth } from '../../context/AuthContext'

const api = '/me/store-reservations'
const card = 'space-y-3 rounded-lg border border-border bg-surface p-4'
const button = 'inline-flex min-h-11 items-center justify-center rounded-md border border-border px-4 py-2 text-sm font-medium disabled:opacity-50'
const states: Record<string, string> = {
  confirmed: '已确认', cancelled: '已取消', cancel_pending: '入场状态待确认，预约暂未取消', finished: '已结束',
  queued: '门禁准备中', syncing: '门禁准备中', failed: '门禁暂未就绪', revoking: '撤权待确认', revoked: '已撤权',
}
type Gym = { id: string; name: string; address: string | null; timezone: string; org_name: string }
type AdmissionOption = { benefitId: string; name: string; kind: 'term' | 'visit' | 'stored'; amount: number; available: number }
type Slot = { startsAt: string; endsAt: string; opensAt: string; cutoffAt: string; bookable: boolean; remaining: number; cards: AdmissionOption[]; cardIssue?: string }
function optionLabel(option: AdmissionOption) {
  if (option.kind === 'term') return option.name + ' · 期限内入场'
  const unit = option.kind === 'visit' ? '次' : '元'
  return `${option.name} · 本次 ${option.amount} ${unit}（可用 ${option.available} ${unit}）`
}
const requirements = {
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
const memberDisabledMessage = '会员已禁用，请联系门店'
type Requirement = { title: string; description: string }
type Availability = { eligibility: 'ready' | 'member_disabled' | keyof typeof requirements; slots: Slot[] }
export type Booking = {
  id: string; gym_id: string; gym_name: string; entrance_name: string; timezone: string
  starts_at: string; ends_at: string; opens_at: string; state: string; door_state: string
  face_state: string | null; card_state: string | null; entered_at: string | null; cancel_reason: string | null
  benefit_id: string | null; booked_amount: number | null; membership_name: string | null
  benefit_kind: string | null; billing_state: string | null; review_state: string | null
  evidence_time: string | null; member_disabled?: boolean
}
type ReservationAction =
  | { kind: 'create'; gym: Gym; slot: Slot; option: AdmissionOption; closeSource: () => void }
  | { kind: 'cancel'; booking: Booking; closeSource?: () => void }

function canCancel(booking: Booking, now: number) {
  return !booking.member_disabled && ['confirmed', 'cancel_pending'].includes(booking.state)
    && !booking.entered_at && now < Date.parse(booking.starts_at)
}

function time(value: string, timezone: string) {
  return new Intl.DateTimeFormat(undefined, {
    timeZone: timezone, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(new Date(value))
}

const membershipRequirement: Requirement = {
  title: '预约需要可用会员卡',
  description: '请联系门店管理员核对会员卡的入场权益。',


}

function cardRequirement(reason?: string): Requirement {
  if (reason === '请先办理并关联会员卡') return {
    ...membershipRequirement,
    title: '预约前请先关联会员卡',
    description: '请联系门店管理员办理会员卡，或将已有会员卡关联到当前账号。',
  }
  return reason ? { ...membershipRequirement, description: reason + '。' + membershipRequirement.description } : membershipRequirement
}

const slotColors = {
  可预约: 'border-primary/25 bg-primary/5',
  已预约: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  进行中: 'border-blue-200 bg-blue-50 text-blue-900',
  不可预约: 'border-border bg-surface-2 text-text-sub',
}
type VisibleSlot = Pick<Slot, 'startsAt' | 'endsAt' | 'opensAt'> & Partial<Pick<Slot, 'remaining' | 'cutoffAt' | 'bookable' | 'cards'>>

function SlotPicker({ gym, slots, bookings, busy, now, requirement, onAction }: {
  gym: Gym; slots: Slot[]; bookings: Booking[]; busy: boolean; now: number
  requirement?: Requirement
  onAction: (action: ReservationAction) => void
}) {
  const { t, i18n } = useTranslation()
  const dialog = useRef<HTMLDialogElement>(null)
  const [selected, setSelected] = useState<VisibleSlot>()
  const [benefit, setBenefit] = useState('')
  const currentSlot = slots.find(slot => slot.startsAt === selected?.startsAt && slot.endsAt === selected?.endsAt)
  const currentOption = currentSlot?.cards?.find(option => option.benefitId === benefit)
  const day = new Intl.DateTimeFormat(i18n.language, { timeZone: gym.timezone, year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' })
  const clock = new Intl.DateTimeFormat(i18n.language, { timeZone: gym.timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const activeBookings = bookings.filter(item => item.gym_id === gym.id && ['confirmed', 'cancel_pending'].includes(item.state))
  const closeDetail = () => dialog.current?.close()
  function findBooking(slot: VisibleSlot) {
    return activeBookings.find(item => Date.parse(item.starts_at) === Date.parse(slot.startsAt) && Date.parse(item.ends_at) === Date.parse(slot.endsAt))
  }
  const selectedBooking = selected && findBooking(selected)
  function bookingLabel(slot: VisibleSlot) {
    const match = findBooking(slot)
    if (!match) return ''
    if (match.state === 'cancel_pending') return '取消待确认'
    return Date.parse(slot.startsAt) <= now && now < Date.parse(slot.endsAt) ? '进行中' : '已预约'
  }
  function status(slot: VisibleSlot): keyof typeof slotColors {
    const label = bookingLabel(slot)
    if (label === '进行中') return '进行中'
    if (label) return '已预约'
    const hasSpace = (slot.remaining ?? 0) > 0
    const beforeCutoff = slot.cutoffAt && Date.parse(slot.cutoffAt) > now
    return beforeCutoff && hasSpace && (slot.bookable || requirement || slot.cards?.length === 0) ? '可预约' : '不可预约'
  }
  const selectedStatus = selected && status(currentSlot ?? selected)
  const selectedRequirement = selected && !selectedBooking
    ? requirement ?? (currentSlot?.cards?.length === 0 ? cardRequirement(currentSlot.cardIssue) : undefined)
    : undefined
  const visible: VisibleSlot[] = slots.filter(slot => Date.parse(slot.endsAt) > now)
  let pageRequirement = requirement
  if (!pageRequirement) {
    const openSlots = slots.filter(slot => Date.parse(slot.endsAt) > now && status(slot) === '可预约')
    const restricted = openSlots.filter(slot => slot.cards?.length === 0)
    if (restricted.length > 0 && restricted.length === openSlots.length) {
      const reasons = new Set(restricted.map(slot => slot.cardIssue))
      pageRequirement = cardRequirement(reasons.size === 1 ? restricted[0].cardIssue : undefined)
    } else if (restricted.length > 0) {
      pageRequirement = { ...membershipRequirement, title: '部分时段受会员卡限制',
        description: '点开时段可查看用卡要求。如需调整入场权益，请联系门店管理员。' }
    }
  }
  for (const item of activeBookings) {
    if (Date.parse(item.starts_at) > now || Date.parse(item.ends_at) <= now) continue
    if (!visible.some(slot => Date.parse(slot.startsAt) === Date.parse(item.starts_at) && Date.parse(slot.endsAt) === Date.parse(item.ends_at))) {
      visible.push({ startsAt: item.starts_at, endsAt: item.ends_at, opensAt: item.opens_at })
    }
  }
  const cutoffOffsets = new Set(visible.filter(slot => slot.cutoffAt).map(slot =>
    (Date.parse(slot.startsAt) - Date.parse(slot.cutoffAt!)) / 60000))
  const [minutes] = cutoffOffsets
  const datedSlots = visible.filter(slot => slot.cutoffAt)
  const untilEnd = datedSlots.length > 0 && datedSlots.every(slot =>
    Date.parse(slot.cutoffAt!) === Date.parse(slot.endsAt))
  const cutoffRule = untilEnd ? t('每个时段结束前均可预约。') : cutoffOffsets.size !== 1 || !Number.isInteger(minutes)
    ? t('各时段的预约截止时间请查看时段详情。')
    : minutes === 0 ? t('时段开始时截止预约。')
    : minutes > 0 ? t('每个时段开始前 {{minutes}} 分钟截止预约。', { minutes })
    : t('每个时段开始后 {{minutes}} 分钟截止预约。', { minutes: -minutes })
  const groups = new Map<string, VisibleSlot[]>()
  for (const slot of visible.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))) {
    const date = day.format(Date.parse(slot.startsAt))
    if (!groups.has(date)) groups.set(date, [])
    groups.get(date)!.push(slot)
  }
  return <>
    {pageRequirement && <aside className="space-y-3 rounded-lg border border-primary/25 bg-primary/5 p-4">
      <h3 className="flex items-center gap-2 text-base font-semibold">
        {requirement ? <KeyRound size={18} className="shrink-0 text-primary" aria-hidden="true" />
          : <CreditCard size={18} className="shrink-0 text-primary" aria-hidden="true" />}{t(pageRequirement.title)}
      </h3>
      <p className="text-sm leading-relaxed text-text-sub">{t(pageRequirement.description)}</p>
    </aside>}
    {groups.size > 0 && <p className="text-xs leading-5 text-text-sub">{cutoffRule}</p>}
    <div className="flex flex-wrap gap-x-4 gap-y-2 text-[13px]">
      {Object.entries(slotColors).map(([label, color]) => <span key={label} className="inline-flex items-center gap-1.5"><span aria-hidden="true" className={'size-3.5 rounded border ' + color} />{t(label)}</span>)}
    </div>
    {!groups.size && <p>{t('近期暂无可约时段')}</p>}
    {Array.from(groups, ([date, items]) => <section key={date} className={card}>
      <h3 className="flex items-center gap-2 text-base font-semibold"><CalendarDays size={18} className="text-primary" />{date}</h3>
      <div className="grid grid-cols-3 gap-2">
        {items.map(slot => {
          const slotStatus = status(slot)
          const label = bookingLabel(slot)
          return <button key={slot.startsAt} type="button" disabled={busy} aria-haspopup="dialog"
            onClick={() => { setSelected(slot); setBenefit(slot.cards?.[0]?.benefitId ?? ''); dialog.current?.showModal() }}
            className={'min-w-0 rounded-xl border px-1 py-3.5 text-center ' + slotColors[slotStatus]}>
            <span className="block whitespace-nowrap text-[clamp(12px,3.6vw,14px)] leading-5 font-medium tabular-nums">
              {clock.format(Date.parse(slot.startsAt))}–{clock.format(Date.parse(slot.endsAt))}
            </span>
            <span className="mt-2 block text-[16px] leading-5 font-semibold">
              {slotStatus === '可预约'
                ? <>{t('名额')} <span className="font-normal tabular-nums">{slot.remaining}</span></>
                : t(label || (slot.remaining === 0 ? '已满' : '不可预约'))}
            </span>
          </button>
        })}
      </div>
    </section>)}
    <dialog ref={dialog} aria-labelledby="slot-detail-title" className="fixed inset-0 m-auto w-[90%] max-w-sm rounded-2xl bg-surface p-5 text-text backdrop:bg-black/45">
      {selected && <>
        <h2 id="slot-detail-title" className="text-xl font-bold">{t('预约详情')}</h2>
        <p className="mt-4 flex items-center gap-2 font-semibold"><Store size={18} className="text-primary" />{gym.name}</p>
        <p className="mt-2 text-lg font-semibold">{time(selected.startsAt, gym.timezone)} – {time(selected.endsAt, gym.timezone)}</p>
        <dl className="my-4 space-y-2 border-t border-border pt-3 text-sm">
          {[[t('入场时间'), time(selected.opensAt, gym.timezone)], [t('最晚预约'), selected.cutoffAt && time(selected.cutoffAt, gym.timezone)], [t('剩余名额'), selected.remaining]].filter(([, value]) => value != null).map(([label, value]) =>
            <div key={label} className="flex justify-between gap-3"><dt className="text-text-sub">{label}</dt><dd>{value}</dd></div>)}
        </dl>
        {['已预约', '进行中'].includes(bookingLabel(selected)) && <Link
          className="mb-4 flex min-h-11 items-center gap-2 rounded-lg bg-surface-2 px-3 text-sm font-semibold"
          to={'/profile/store-lockers?gym=' + encodeURIComponent(gym.id)}>
          <Package size={17} className="text-primary" />{t('查看储物柜余量')}<ChevronRight size={16} className="ml-auto" />
        </Link>}
        {selectedStatus === '可预约' && !requirement && !!currentSlot?.cards?.length && <label className="mb-4 block space-y-2 text-sm">
          <span>{t('本次入场用卡')}</span>
          <select className="w-full rounded-lg border border-border bg-surface p-2" value={benefit} onChange={e => setBenefit(e.target.value)}>
            {currentSlot.cards.map(option => <option key={option.benefitId} value={option.benefitId}>{optionLabel(option)}</option>)}
          </select>
        </label>}
        {selectedRequirement && <p className="mb-4 rounded-lg bg-primary/5 px-3 py-2.5 text-sm leading-relaxed">
          {t(selectedRequirement.description)}
        </p>}
        <div className="flex gap-2">
          <button type="button" className={button + ' flex-1'} onClick={closeDetail}>{t('返回')}</button>
          {selectedBooking && canCancel(selectedBooking, now) &&
            <button type="button" className={button + ' flex-1 text-danger'} disabled={busy}
              onClick={() => onAction({ kind: 'cancel', booking: selectedBooking, closeSource: closeDetail })}>{t('取消预约')}</button>}
          {!selectedBooking && !selectedRequirement &&
            <button type="button" className={button + ' flex-1 bg-text text-surface'}
              disabled={busy || selectedStatus !== '可预约' || !currentSlot?.bookable || !currentOption}
              onClick={() => currentSlot && currentOption && onAction({ kind: 'create', gym, slot: currentSlot, option: currentOption, closeSource: closeDetail })}>
              {t(selectedStatus === '可预约' ? '确认预约' : '不可预约')}</button>}
        </div>
      </>}
    </dialog>
  </>
}

function BookingPayment({ item, userId, onChange }: { item: Booking; userId?: string; onChange: (item: Booking) => void }) {
  const { t } = useTranslation()
  const [options, setOptions] = useState<AdmissionOption[]>()
  const [selected, setSelected] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const url = api + '/' + item.id
  const mayChange = !item.member_disabled && item.state === 'confirmed' && item.billing_state === 'held' && Date.parse(item.opens_at) > Date.now()
  async function loadCards() {
    setPending(true)
    setError('')
    try {
      const list = await request<AdmissionOption[]>(url + '/cards', { userId })
      setOptions(list)
      setSelected(list[0]?.benefitId ?? '')
    } catch (err) { setError((err as Error).message) }
    finally { setPending(false) }
  }
  async function apply(path: string, body: Record<string, unknown>) {
    setPending(true)
    setError('')
    try {
      const updated = await request<Booking>(url + path, { method: 'POST', userId, body })
      setOptions(undefined)
      onChange(updated)
    } catch (err) { setError((err as Error).message) }
    finally { setPending(false) }
  }
  const target = options?.find(option => option.benefitId === selected)
  const reviewLabels: Record<string,string> = { submitted: '入场凭据待复核', declined: '补扣已拒绝', difference: '原卡无法补扣，待门店处理', settled: '补扣已完成' }
  return <div className="space-y-2">
    {mayChange && (options === undefined ? <button className={button} disabled={pending} onClick={loadCards}>{t('更换预约用卡')}</button> :
      <div className="space-y-2">{options.length > 0 ? <>
        <label className="block">{t('新预约用卡')}<select className="mt-1 block w-full rounded border p-2" value={selected} onChange={e => setSelected(e.target.value)}>
          {options.map(option => <option value={option.benefitId} key={option.benefitId}>{optionLabel(option)}</option>)}
        </select></label>
        <button className={button} disabled={pending || !target} onClick={() => target && apply('/change-card', { benefitId: target.benefitId, quotedAmount: target.amount })}>{t('确认换卡')}</button>
      </> : <p>{t('暂无其他适用的会员卡')}</p>}
        <button className={button} disabled={pending} onClick={() => setOptions(undefined)}>{t('收起')}</button></div>)}
    {!item.member_disabled && item.review_state === 'approved' && <div className="space-y-2 rounded border border-border p-3">
      <p>{t('门店已核验迟到的入场凭据，请核对本次入场与扣费。')}</p>
      {item.evidence_time && <p>{t('通行时间')} · {time(item.evidence_time,item.timezone)}</p>}
      <button className={button} disabled={pending} onClick={() => apply('/billing-confirmation', { confirmed: true })}>{t('确认本次补扣')}</button>
      <button className={button} disabled={pending} onClick={() => apply('/billing-confirmation', { confirmed: false })}>{t('拒绝本次补扣')}</button>
    </div>}
    {item.review_state && reviewLabels[item.review_state] && <p>{t(reviewLabels[item.review_state])}</p>}
    {error && <p role="alert">{error}</p>}
  </div>
}

function ReservationConfirmation({ action, busy, allowed, onClose, onConfirm }: {
  action: ReservationAction; busy: boolean; allowed: boolean; onClose: () => void; onConfirm: () => void
}) {
  const { t } = useTranslation()
  const dialog = useRef<HTMLDialogElement>(null)
  const cancelling = action.kind === 'cancel'
  const [name, start, end, timezone] = action.kind === 'cancel'
    ? [action.booking.gym_name, action.booking.starts_at, action.booking.ends_at, action.booking.timezone]
    : [action.gym.name, action.slot.startsAt, action.slot.endsAt, action.gym.timezone]

  useEffect(() => { dialog.current?.showModal() }, [])

  return <dialog ref={dialog} onClose={onClose} aria-labelledby="reservation-confirmation-title"
    className="fixed inset-0 m-auto w-[90%] max-w-sm space-y-4 rounded-2xl border border-border bg-surface p-5 text-text backdrop:bg-black/45">
    <h2 id="reservation-confirmation-title" className="text-xl font-bold">{t(cancelling ? '确认取消这次预约？' : '确认提交这次预约？')}</h2>
    <div className="space-y-2 rounded-lg bg-surface-2 p-3">
      <p className="flex items-center gap-2 font-semibold"><Store size={18} className="shrink-0 text-primary" aria-hidden="true" />{name}</p>
      <p className="text-sm text-text-sub">{time(start, timezone)} – {time(end, timezone)}</p>
      {action.kind === 'create' && <p>{optionLabel(action.option)}</p>}
    </div>
    {!allowed && <p role="status" className="text-sm text-text-sub">{t(cancelling ? '当前预约已无法取消' : '当前时段已不可预约')}</p>}
    <div className="grid grid-cols-2 gap-2">
      <button type="button" className={button} onClick={() => dialog.current?.close()}>{t('返回')}</button>
      <button type="button" disabled={busy || !allowed}
        className={button + (cancelling ? ' border-danger text-danger' : ' bg-text text-surface')} onClick={onConfirm}>
        {t(cancelling ? '确认取消' : '确认预约')}
      </button>
    </div>
  </dialog>
}

export default function StoreReservations() {
  const { t, i18n } = useTranslation()
  const { user } = useAuth()
  const userId = user?.id
  const [params, setParams] = useSearchParams()
  const mine = params.get('view') === 'mine' || params.has('reservation')
  const requestedGym = params.get('gym')
  const picker = useRef<HTMLDialogElement>(null)
  const gymList = useRef<HTMLDivElement>(null)
  const [selectedGym, setSelectedGym] = useState('')
  const [gyms, setGyms] = useState<Gym[]>([])
  const [bookings, setBookings] = useState<Booking[]>([])
  const [availability, setAvailability] = useState<Availability>()
  const [busy, setBusy] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [cancelError, setCancelError] = useState<{ bookingId: string; message: string }>()
  const gesture = useRef<{ x: number; y: number } | null>(null)
  const manualRefresh = useRef(false)
  const [pullReady, setPullReady] = useState(false)
  const [version, setVersion] = useState(0)
  const gym = gyms.find(item => item.id === requestedGym) ?? gyms[0]
  const gymId = gym?.id
  const [created, setCreated] = useState<Booking>()
  const [action, setAction] = useState<ReservationAction>()
  const [now, setNow] = useState(Date.now)
  const receipt = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (!mine && !gymId) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [mine, gymId])
  useEffect(() => {
    if (created) receipt.current?.showModal()
  }, [created])
  const focusedBooking = params.get('reservation')

  useEffect(() => {
    if (!userId) return
    const controller = new AbortController()
    const options = { userId, signal: controller.signal }
    setLoading(true)
    setAvailability(undefined)
    const minimumDisplay = manualRefresh.current ? new Promise<void>(resolve => window.setTimeout(resolve, 600)) : Promise.resolve()
    manualRefresh.current = false
    const load = mine
      ? request<Booking[]>(api, options).then(async items => {
          if (focusedBooking && !items.some(item => item.id === focusedBooking)) {
            const specific = await request<Booking>(api + '/' + encodeURIComponent(focusedBooking), options)
            items = [specific, ...items]
          }
          if (!controller.signal.aborted) setBookings(items)
        })
      : request<Gym[]>(api + '/gyms', options).then(async items => {
          if (controller.signal.aborted) return
          setGyms(items)
          const selected = items.find(item => item.id === requestedGym) ?? items[0]
          if (!selected) return
          const [result, records] = await Promise.all([
            request<Availability>(api + '/gyms/' + selected.id + '/slots', options),
            request<Booking[]>(api, options),
          ])
          if (controller.signal.aborted) return
          setBookings(records)
          setAvailability(result)
        })
    load.catch((err: Error) => {
      if (!controller.signal.aborted) setError(err.message)
    }).finally(async () => {
      await minimumDisplay
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [requestedGym, mine, userId, version, focusedBooking])

  function show(view: string, value?: string) {
    setError('')
    setCancelError(undefined)
    if (view === 'gym' && value) {
      picker.current?.close()
      if (value === gymId) return
      setAvailability(undefined)
      setLoading(true)
      setParams({ gym: value }, { replace: true })
    } else setParams({ view })
  }

  async function create(slot: Slot, option: AdmissionOption) {
    if (!gym || busy || availability?.eligibility !== 'ready' || !slot.bookable || Date.parse(slot.cutoffAt) <= Date.now()) return
    setBusy(slot.startsAt)
    setError('')
    try {
      const result = await request<Booking>(api, { method: 'POST', userId, body: { gymId, startsAt: slot.startsAt, endsAt: slot.endsAt, benefitId: option.benefitId, quotedAmount: option.amount } })
      setBookings(items => [result, ...items.filter(item => item.id !== result.id)])
      setCreated(result)
      // Refresh capacity in place without unmounting the grid or losing its scroll position.
      void request<Availability>(api + '/gyms/' + gymId + '/slots', { userId }).then(updated => {
        setAvailability(current => current?.slots.includes(slot) ? updated : current)
      }).catch(() => { /* The booking receipt is authoritative even if the capacity refresh fails. */ })
    } catch (err) {
      setError((err as Error).message)
      setVersion(v => v + 1)
    } finally {
      setBusy('')
    }
  }

  async function cancel(booking: Booking) {
    if (busy || !canCancel(booking, Date.now())) return
    setError('')
    setBusy(booking.id)
    setCancelError(undefined)
    try {
      const result = await request<Booking>(api + '/' + booking.id + '/cancel', { method: 'POST', userId })
      if (result.entered_at || result.state === 'cancel_pending') {
        setCancelError({ bookingId: booking.id, message: t(result.entered_at ? '已经入场不能取消' : states.cancel_pending) })
      }
    } catch (err) {
      setCancelError({ bookingId: booking.id, message: (err as Error).message })
    } finally {
      setBusy('')
      setVersion(v => v + 1)
    }
  }

  function isActionAllowed(action: ReservationAction, now: number) {
    if (action.kind === 'create') {
      return gym?.id === action.gym.id && availability?.eligibility === 'ready'
        && action.slot.bookable && now < Date.parse(action.slot.cutoffAt)
    }
    const booking = bookings.find(item => item.id === action.booking.id) ?? action.booking
    return canCancel(booking, now)
  }

  function submitAction() {
    if (!action || busy || !isActionAllowed(action, Date.now())) return
    setAction(undefined)
    action.closeSource?.()
    if (action.kind === 'create') void create(action.slot, action.option)
    else void cancel(action.booking)
  }

  const ordered = focusedBooking
    ? [...bookings.filter(item => item.id === focusedBooking), ...bookings.filter(item => item.id !== focusedBooking)]
    : bookings
  const requirement = availability && availability.eligibility !== 'ready' && availability.eligibility !== 'member_disabled' ? requirements[availability.eligibility] : undefined

  return (
    <main className="min-h-full space-y-4 px-5 pb-28 pt-5"
      onTouchStart={event => {
        gesture.current = null
        setPullReady(false)
        if (!isNative || loading || busy || event.touches.length !== 1 || (event.target as Element).closest('dialog')) return
        const scroller = event.currentTarget.parentElement?.closest('main') ?? document.scrollingElement
        if (scroller && scroller.scrollTop > 1) return
        const touch = event.touches[0]
        gesture.current = { x: touch.clientX, y: touch.clientY }
      }}
      onTouchMove={event => {
        const start = gesture.current
        if (!start) return
        const touch = event.touches[0]
        const dy = touch.clientY - start.y
        if (event.touches.length !== 1 || dy < -8 || Math.abs(touch.clientX - start.x) > Math.max(16, dy)) gesture.current = null
        setPullReady(!!gesture.current && dy >= 64)
      }}
      onTouchCancel={() => { gesture.current = null; setPullReady(false) }}
      onTouchEnd={event => {
        const start = gesture.current
        gesture.current = null
        setPullReady(false)
        if (!start || event.changedTouches[0].clientY - start.y < 64 || loading || busy) return
        manualRefresh.current = true
        setError('')
        setLoading(true)
        setVersion(v => v + 1)
      }}>
      <PageHeader title={mine ? '预约记录' : gym?.name || '门店预约'}
        onTitleClick={!mine && gym ? () => { setSelectedGym(gym.id); picker.current?.showModal(); gymList.current?.scrollTo(0, 0) } : undefined}
        action={<div className="flex items-center gap-2">
          {!isNative && <button type="button" aria-label={t('刷新')} disabled={loading} onClick={() => { setError(''); setVersion(v => v + 1) }}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-border bg-surface"><RefreshCw size={17} /></button>}
          {!mine && <button type="button" onClick={() => show('mine')} className="flex min-h-10 items-center gap-1 rounded-full border border-border bg-surface px-3 text-sm font-semibold"><ListChecks size={16} />{t('预约记录')}</button>}
        </div>} />
      {!mine && <dialog ref={picker} aria-labelledby="gym-picker-title"
        style={{ margin: 'auto' }}
        className="fixed inset-0 w-[min(92vw,26rem)] max-h-[50dvh] overflow-hidden rounded-2xl bg-surface p-0 text-text shadow-xl backdrop:bg-black/45">
        <div className="flex max-h-[50dvh] flex-col">
          <h2 id="gym-picker-title" className="shrink-0 px-5 pb-3 pt-4 text-lg font-bold">{t('切换门店')}</h2>
          <div ref={gymList} className="gym-picker-list mx-2 min-h-0 space-y-2 overflow-y-auto overscroll-contain px-2">
            {[
              { title: '当前门店', items: gym ? [gym] : [] },
              { title: '其他门店', items: gyms.filter(item => item.id !== gymId) },
            ].map(group => <section key={group.title} className="space-y-2 pb-2">
              <h3 className="px-1 text-sm font-semibold text-text-sub">{t(group.title)}</h3>
              {!group.items.length && <p className="px-1 py-2 text-sm text-text-sub">{t('暂无其他门店')}</p>}
              {group.items.map(item => {
                const selected = item.id === selectedGym
                return <button key={item.id} type="button" aria-pressed={selected} onClick={() => setSelectedGym(item.id)}
                  className={'flex w-full items-center gap-2 rounded-xl border px-3 py-2.5 text-start ' +
                    (selected ? 'border-primary bg-primary/5 text-primary' : 'border-border text-text')}>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-start gap-2 font-semibold"><Store size={17} className="mt-0.5 shrink-0" aria-hidden="true" />{item.name}</span>
                    {item.address && <span className={'mt-1 flex items-start gap-2 text-sm ' + (selected ? 'text-primary/70' : 'text-text-sub')}>
                      <MapPin size={15} className="mt-0.5 shrink-0" aria-hidden="true" />{item.address}</span>}
                  </span>
                </button>
              })}
            </section>)}
          </div>
          <footer className="flex shrink-0 gap-3 px-4 py-3">
            <button type="button" className={button + ' flex-1'} onClick={() => picker.current?.close()}>{t('取消')}</button>
            <button type="button" className={button + ' flex-1 bg-text text-surface'} disabled={selectedGym === gymId} onClick={() => show('gym', selectedGym)}>{t('切换')}</button>
          </footer>
        </div>
      </dialog>}
      {!mine && cancelError && <p role="alert" className="rounded-md border border-danger p-3 text-sm">{cancelError.message}</p>}
      {error && <p role="alert" className="rounded-md border border-danger p-3 text-sm">{error}</p>}
      {pullReady && <div role="status" className="flex justify-center text-primary"><RefreshCw size={20} aria-label={t('刷新')} /></div>}
      {loading && <AppLoading className="text-sm text-text-sub" />}
      {!mine && !loading && !error && !gym && <p>{t('暂无开放预约的门店')}</p>}
      {!loading && !mine && gym && availability && (
        <section className="space-y-3">
          {gym.address && <p className="flex items-start gap-2 text-base"><MapPin size={18} className="mt-1 shrink-0 text-text-sub" />{gym.address}</p>}
          {availability?.eligibility === 'member_disabled' && <p role="status">{t(memberDisabledMessage)}</p>}
          <SlotPicker key={gym.id} gym={gym} slots={availability.slots} bookings={bookings}
            busy={!!busy} now={now} requirement={requirement} onAction={setAction} />
        </section>
      )}
      {!loading && mine && (
        <>
          {!ordered.length && !error && <EmptyRecords />}
          {ordered.map(item => {
            const methods = [item.face_state === 'active' && t('刷脸'), item.card_state === 'active' && t('刷卡')].filter(Boolean)
            const cancelMessage = cancelError?.bookingId === item.id ? cancelError.message : ''
            const cancelMessageId = 'reservation-cancel-' + item.id
            return <article key={item.id} className={card}>
              <header className="flex items-start justify-between gap-2">
                <div><h2 className="flex items-center gap-2 text-lg font-bold"><Store className="shrink-0 text-primary" size={18} />{item.gym_name}</h2>
                  <p className="mt-1 text-sm text-text-sub">{item.entrance_name}</p></div>
                <span className={'shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ' + (item.state === 'confirmed' ? 'bg-emerald-50 text-emerald-800' : 'bg-surface-2 text-text-sub')}>
                  {t(item.state === 'cancel_pending' ? '取消待确认' : states[item.state] || item.state)}</span>
              </header>
              <p className="flex items-center gap-2 rounded-lg bg-surface-2 p-3 font-semibold tabular-nums"><CalendarDays size={17} className="shrink-0 text-primary" />
                {new Intl.DateTimeFormat(i18n.language, { timeZone: item.timezone, month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatRange(new Date(item.starts_at), new Date(item.ends_at))}</p>
              {Date.parse(item.opens_at) !== Date.parse(item.starts_at) &&
                <p className="text-sm text-text-sub">{t('入场时间')} · {time(item.opens_at, item.timezone)}</p>}
              {item.entered_at && <p>{t('已入场')} · {time(item.entered_at, item.timezone)}</p>}
              {item.membership_name && <p>{item.membership_name} · {t(({ held: '已预占', settled: '已结算', released: '已释放', unverified: '待人工核对' } as Record<string,string>)[item.billing_state ?? ''] || '待核对')}{item.benefit_kind !== 'term' && ` · ${item.booked_amount} ${item.benefit_kind === 'visit' ? '次' : '元'}`}</p>}
              {methods.length > 0 && item.state === 'confirmed'
                ? <p>{t('可用通行方式')} · {methods.join(' / ')}</p>
                : <p>{t(states[item.door_state] || item.door_state)}</p>}
              {item.member_disabled && <p className="text-sm text-text-sub">{t(memberDisabledMessage)}</p>}
              {item.cancel_reason && <p className="text-sm text-text-sub">{item.cancel_reason}</p>}
              {item.benefit_id && <BookingPayment item={item} userId={userId} onChange={updated =>
                setBookings(items => items.map(booking => booking.id === updated.id ? updated : booking))} />}
              <div className="flex flex-wrap items-center gap-2">
                {item.state === 'confirmed' && <Link className={button + ' gap-2 text-primary'} to={'/profile/store-lockers?gym=' + encodeURIComponent(item.gym_id)}>
                  <Package size={16} />{t('查看储物柜余量')}</Link>}
              {canCancel(item, now) && (
                <button type="button" className={button} disabled={!!busy} onClick={() => setAction({ kind: 'cancel', booking: item })}
                        aria-describedby={cancelMessage ? cancelMessageId : undefined}>
                  {t(busy === item.id ? '处理中…' : '取消预约')}
                </button>
              )}
              </div>
              {cancelMessage && <p id={cancelMessageId} role="alert" className="rounded-md border border-danger p-3 text-sm">
                {cancelMessage}
              </p>}
            </article>
          })}
        </>
      )}
      {created && <dialog ref={receipt} aria-labelledby="reservation-created-title" onClose={() => setCreated(undefined)}
        className="fixed inset-0 m-auto w-[90%] max-w-sm space-y-4 rounded-2xl bg-surface p-5 text-text backdrop:bg-black/45">
        <h2 id="reservation-created-title" className="text-xl font-bold">{t('预约成功')}</h2>
        <p className="flex items-center gap-2 font-semibold"><Store size={18} className="text-primary" />{created.gym_name}</p>
        <p className="rounded-lg bg-surface-2 p-3 font-semibold">{time(created.starts_at, created.timezone)} – {time(created.ends_at, created.timezone)}</p>
        <p className="text-sm text-text-sub">{created.entrance_name} · {t('入场时间')} {time(created.opens_at, created.timezone)}</p>
        <Link className={button + ' w-full gap-2 text-primary'} to={'/profile/store-lockers?gym=' + encodeURIComponent(created.gym_id)}>
          <Package size={16} />{t('查看储物柜余量')}</Link>
        <button type="button" className={button + ' w-full bg-text text-surface'} onClick={() => receipt.current?.close()}>{t('完成')}</button>
      </dialog>}
      {action && <ReservationConfirmation action={action} busy={!!busy} allowed={isActionAllowed(action, now)}
        onClose={() => setAction(undefined)} onConfirm={submitAction} />}
    </main>
  )
}
