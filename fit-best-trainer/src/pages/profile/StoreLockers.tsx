import AppLoading from '../../components/AppLoading'
import { Check, ChevronRight, CircleAlert, Info, LockKeyhole, Package, Phone, RefreshCw, Store } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import PageHeader from '../../components/PageHeader'
import { request } from '../../api/client'
import { useAuth } from '../../context/AuthContext'
import { useNativeBack } from '../../platform/NativeRuntime'
import type { Booking } from './StoreReservations'

const api = '/me/lockers'
const card = 'rounded-lg border border-border bg-surface p-4'
const buttonBase = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-md border px-3 py-2 text-center text-sm font-semibold disabled:opacity-50'
const button = buttonBase + ' border-border'
const primaryButton = buttonBase + ' border-text bg-text text-bg'
const openLabel: Record<string, string> = {
  pending: '正在确认开柜结果', opened: '已开柜', not_opened: '柜门未打开', unknown: '开柜结果待核实',
  acknowledged: '柜机已受理开柜',
}
const boxLabel = { mine: '我在使用', available: '空闲', occupied: '使用中', unavailable: '暂不可用' }
const boxStyles = {
  mine: { tile: 'border-primary/25 bg-primary/5', label: 'text-primary-dark' },
  available: { tile: 'border-emerald-200 bg-emerald-50', label: 'text-emerald-800' },
  occupied: { tile: 'border-blue-200 bg-blue-50', label: 'text-blue-800' },
  unavailable: { tile: 'border-border bg-surface-2', label: 'text-text-sub' },
}

type Gym = { id: string; name: string; can_store: boolean }
type Box = {
  id: string; cabinet: string; lockNo: number; state: keyof typeof boxLabel; useId: string | null
  online: boolean; gymActive: boolean; contact: string; lastKind: string | null; lastResult: string | null
  lockTelemetry?: boolean
}
type BoxList = { gym: Gym; canStore: boolean; boxes: Box[] }
type Result = { result: string }
type Open = 'deposit' | 'add' | 'pickup'
const pickupAccepted = (result: string | null) => result === 'opened' || result === 'acknowledged'

function nextStorageWindow(bookings: Booking[], gymId: string, now: number) {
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

export default function StoreLockers() {
  const { t, i18n } = useTranslation()
  const { user } = useAuth()
  const userId = user?.id
  const [params, setParams] = useSearchParams()
  const selected = params.get('gym')
  const [gyms, setGyms] = useState<Gym[]>([])
  const [data, setData] = useState<BoxList>()
  const [storageWindow, setStorageWindow] = useState<{
    userId: string; gymId: string; version: number; times: ReturnType<typeof nextStorageWindow>
  }>()
  const [version, setVersion] = useState(0)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [retry, setRetry] = useState<{ path: string; requestId: string }>()
  const [releasePending, setReleasePending] = useState<string>()
  const gymPicker = useRef<HTMLDialogElement>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  useNativeBack(pickerOpen, () => gymPicker.current?.close())
  const selectedData = data?.gym.id === selected ? data : undefined
  const reservation = storageWindow && storageWindow.userId === userId && storageWindow.gymId === selected
    && storageWindow.version === version ? storageWindow : undefined
  const times = reservation?.times && reservation.times.endsAt > Date.now() ? reservation.times : undefined
  const showBookingLink = !loading && !error && (gyms.length === 0 ||
    (selectedData && !selectedData.canStore && reservation && !reservation.times))
  const range = times && new Intl.DateTimeFormat(i18n.language, {
    timeZone: times.timezone, month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  })
  const own = selectedData?.boxes.find(box => box.state === 'mine')
  const oneTapPickup = own?.lockTelemetry === false
  const retryRelease = oneTapPickup && Boolean(own?.useId &&
    (releasePending === own.useId || own.lastKind === 'pickup' && pickupAccepted(own.lastResult)))

  useEffect(() => {
    if (!userId) return
    const controller = new AbortController()
    const options = { userId, signal: controller.signal }
    setLoading(true)
    request<Gym[]>(api, options).then(async result => {
      if (controller.signal.aborted) return
      setGyms(result)
      if (selected && result.some(gym => gym.id === selected)) {
        void request<Booking[]>('/me/store-reservations', options).then(bookings => {
          if (controller.signal.aborted) return
          const times = nextStorageWindow(bookings, selected, Date.now())
          setStorageWindow({ userId, gymId: selected, version, times })
        }).catch(() => {
          if (!controller.signal.aborted) setStorageWindow(undefined)
        })
        const detail = await request<BoxList>(api + '/gyms/' + selected, options)
        if (!controller.signal.aborted) setData(detail)
      } else {
        setData(undefined)
        setStorageWindow(undefined)
        if (!selected && result.length > 0) setParams({ gym: result[0].id }, { replace: true })
      }
    }).catch((err: Error) => {
      if (!controller.signal.aborted) setError(err.message)
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [userId, selected, version, setParams])

  useEffect(() => {
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible' && !busy) setVersion(value => value + 1)
    }, 20000)
    return () => window.clearInterval(interval)
  }, [busy])

  async function open(box: Box, kind: Open) {
    if (!userId || !selected || busy || kind !== 'deposit' && !box.useId) return
    const path = kind === 'deposit' ? api + '/gyms/' + selected + '/boxes/' + box.id + '/deposit'
      : api + '/uses/' + box.useId + '/' + kind
    const requestId = retry?.path === path ? retry.requestId : crypto.randomUUID()
    setRetry({ path, requestId })
    setBusy(true)
    setNotice('')
    setError('')
    if (kind === 'add') setReleasePending(undefined)
    try {
      const response = await request<Result>(path, { method: 'POST', userId, body: { requestId } })
      setRetry(response.result === 'pending' ? { path, requestId } : undefined)
      if (kind === 'pickup' && box.lockTelemetry === false && box.useId && pickupAccepted(response.result)) {
        setReleasePending(box.useId)
        setNotice('柜机已响应，正在核对箱格是否空闲')
        await releaseBox(userId, box.useId)
      } else {
        setNotice(openLabel[response.result] || '开柜结果待核实')
      }
    } catch (err) {
      setNotice('')
      setError((err as Error).message)
    } finally {
      setBusy(false)
      setVersion(value => value + 1)
    }
  }

  async function releaseBox(userId: string, useId: string) {
    await request(api + '/uses/' + useId + '/finish', { method: 'POST', userId })
    setReleasePending(undefined)
    setRetry(undefined)
    setNotice('已结束使用，箱格已释放')
  }

  async function finish(box: Box) {
    if (!userId || !box.useId || busy) return
    setBusy(true)
    setNotice('')
    setError('')
    try {
      await releaseBox(userId, box.useId)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
      setVersion(value => value + 1)
    }
  }

  function switchGym(gymId: string) {
    if (busy) return
    gymPicker.current?.close()
    if (gymId === selected) return
    setNotice('')
    setError('')
    setRetry(undefined)
    setStorageWindow(undefined)
    setParams({ gym: gymId })
  }

  const cabinets = new Map<string, Box[]>()
  for (const box of selectedData?.boxes ?? []) {
    const boxes = cabinets.get(box.cabinet)
    if (boxes) boxes.push(box)
    else cabinets.set(box.cabinet, [box])
  }
  const selectedGym = gyms.find(gym => gym.id === selected)
  return <div className="mx-auto max-w-xl px-5 pt-5 pb-8">
    <PageHeader title="门店储物柜" action={gyms.length > 0 && (
      <button type="button" aria-label={t('刷新状态')} disabled={busy || loading}
        className="flex size-11 items-center justify-center rounded-full border border-border bg-surface disabled:opacity-50"
        onClick={() => {
          setError('')
          setVersion(value => value + 1)
        }}>
        <RefreshCw size={18} aria-hidden="true" className={loading ? 'motion-safe:animate-spin' : undefined} />
      </button>
    )} />
    <div className="space-y-4">
      {gyms.length > 0 && <button type="button" aria-haspopup="dialog" aria-label={t('切换门店')} disabled={busy}
        className={card + ' flex w-full items-center gap-3 text-start active:bg-surface-2 disabled:opacity-50'}
        onClick={() => {
          gymPicker.current?.showModal()
          setPickerOpen(true)
        }}>
        <span className="grid size-10 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
          <Store size={19} aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs text-text-sub">{t('当前门店')}</span>
          <span className="mt-0.5 block break-words text-lg font-bold leading-tight">{selectedGym?.name ?? t('预约门店')}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1 text-[13px] font-medium text-text-sub">
          {t('切换门店')}<ChevronRight size={16} aria-hidden="true" />
        </span>
      </button>}
      <dialog ref={gymPicker} onClose={() => setPickerOpen(false)} aria-labelledby="locker-gym-picker-title"
        className="fixed inset-0 m-auto max-h-[85dvh] w-[90%] max-w-sm space-y-4 overflow-y-auto rounded-2xl border border-border bg-surface p-5 text-text backdrop:bg-black/45">
        <h2 id="locker-gym-picker-title" className="text-xl font-bold">{t('选择门店')}</h2>
        <ul className="divide-y divide-border rounded-lg border border-border">
          {gyms.map(gym => <li key={gym.id}>
            <button type="button" aria-current={gym.id === selected ? 'true' : undefined}
              className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-start active:bg-surface-2"
              onClick={() => switchGym(gym.id)}>
              <Store size={18} className="shrink-0 text-primary" aria-hidden="true" />
              <span className="min-w-0 flex-1 break-words text-sm font-semibold">{gym.name}</span>
              {gym.id === selected && <Check size={18} className="shrink-0 text-primary" aria-hidden="true" />}
            </button>
          </li>)}
        </ul>
        <button type="button" className={button + ' w-full'} onClick={() => gymPicker.current?.close()}>{t('关闭')}</button>
      </dialog>
      {error && <p role="alert" className="flex items-start gap-2 rounded-md border border-danger/25 bg-danger/5 p-3 text-sm text-danger">
        <CircleAlert size={18} aria-hidden="true" className="mt-0.5 shrink-0" />{error}
      </p>}
      {notice && <p role="status" className={card + ' flex items-start gap-2 text-sm'}>
        <Info size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-primary" />{t(notice)}
      </p>}
      {!selectedData && loading && <AppLoading className={card + ' text-sm text-text-sub'} />}
      {selected && !loading && !error && !selectedData && gyms.length > 0 && <p className={card + ' text-sm text-text-sub'}>{t('该门店当前暂无可用储物服务。')}</p>}
      {own && <section className="space-y-4 rounded-lg border border-primary/25 bg-surface p-4" aria-labelledby="own-locker-title">
        <div className="flex items-center gap-3">
          <span className="grid size-12 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
            <LockKeyhole size={22} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="own-locker-title" className="break-words text-lg font-bold leading-tight">{own.cabinet}</h2>
            <p className="mt-1 text-xs text-text-sub">{t('我的箱格')}</p>
          </div>
          <span className="font-mono text-3xl leading-none font-semibold tabular-nums">{own.lockNo}</span>
        </div>
        {own.lastResult && <p className="text-sm text-text-sub">{t(openLabel[own.lastResult] || '已登记现场处置')}</p>}
        {(!own.online || !own.gymActive) && <div className="space-y-1 rounded-md bg-amber-50 p-3 text-sm text-amber-900">
          {!own.online && <p>{t('柜机暂不可远程开柜，请联系门店。')}</p>}
          {!own.gymActive && <p>{t('门店当前状态受限，取物资格仍保留。')}</p>}
        </div>}
        <div className="flex flex-wrap gap-2 *:grow">
          {selectedData?.canStore && !retryRelease && <button className={button} type="button" disabled={busy || !own.online || !own.gymActive}
            onClick={() => void open(own, 'add')}>{t('继续存物 / 补放')}</button>}
          {retryRelease
            ? <button className={primaryButton} type="button" disabled={busy} onClick={() => void finish(own)}>{t('重新核对箱格')}</button>
            : <button className={primaryButton} type="button" disabled={busy || !own.online || !own.gymActive}
              onClick={() => void open(own, 'pickup')}>{t(oneTapPickup ? '取出' : '取物开柜')}</button>}
          {!oneTapPickup && own.lastKind === 'pickup' && own.lastResult === 'opened' &&
            <button className={button} type="button" disabled={busy} onClick={() => void finish(own)}>
              {t('确认已取完并关门')}
            </button>}
        </div>
        <p className="flex items-start gap-2 border-t border-border pt-3 text-xs text-text-sub">
          <Phone size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
          <span>{t('联系门店')} · {/^[+\d ()-]+$/.test(own.contact)
            ? <a className="font-medium text-text underline underline-offset-2" href={'tel:' + own.contact.replace(/[ ()-]/g, '')}>{own.contact}</a> : own.contact}</span>
        </p>
      </section>}
      {(selectedData || !loading && !error) && <section className="space-y-2 px-1 text-xs leading-relaxed text-text-sub" aria-label={t('存物规则')}>
        <p>
          <span className="font-medium">{t('存物规则')}</span>{' · '}
          {t('从预约可入场时起至预约结束前可存物，结束后仍可取物。')}
        </p>
        {selectedData && times && range && <dl className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <dt>{t('最近可存时间段')}</dt>
          <dd className="font-semibold text-text tabular-nums">{range.formatRange(times.opensAt, times.endsAt)}</dd>
        </dl>}
        {showBookingLink && <div className="flex items-center justify-between gap-3">
          <p>{t('若需使用，请提前预约门店')}</p>
          <Link to="/profile/store-reservations?view=gyms" className={button + ' shrink-0 text-text active:bg-surface-2'}>
            {t('去预约')}<ChevronRight size={16} aria-hidden="true" />
          </Link>
        </div>}
      </section>}
      {selectedData && <section className="space-y-3" aria-label={t('箱格状态')}>
        {!cabinets.size && <p className={card + ' text-sm text-text-sub'}>{t('该门店暂无可用箱格。')}</p>}
        {Array.from(cabinets, ([name, boxes]) => {
          const free = boxes.filter(box => box.state === 'available').length
          const full = boxes.every(box => box.state === 'occupied' || box.state === 'mine')
          return <div key={name} className={card + ' space-y-3'}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex min-w-0 items-center gap-2 text-lg font-bold">
                <Package size={19} className="shrink-0 text-primary" aria-hidden="true" />
                <span className="min-w-0 break-words">{name}</span>
              </h2>
              <span className={'rounded-full px-3 py-1 text-xs font-semibold tabular-nums ' + (free ? 'bg-emerald-50 text-emerald-800' : 'bg-surface-2 text-text-sub')}>
                {free ? t('空闲') + ' · ' + free : t(full ? '已满' : '暂无可选箱格')}
              </span>
            </div>
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {boxes.map(box => <li className={'flex min-w-0 flex-col gap-2 rounded-md border px-3 py-4 ' + boxStyles[box.state].tile} key={box.id}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                  <span className="font-mono text-xl leading-none font-semibold tabular-nums">{box.lockNo}</span>
                  <span className={'text-[13px] font-semibold ' + boxStyles[box.state].label}>{t(boxLabel[box.state])}</span>
                </div>
                {box.state === 'available' && selectedData.canStore && !own &&
                  <button type="button" className="mt-auto min-h-11 w-full rounded-md border border-border bg-surface px-1 py-2 text-[13px] font-semibold disabled:opacity-50" disabled={busy}
                    aria-label={t('选择并开柜') + ' ' + box.cabinet + ' ' + box.lockNo}
                    onClick={() => void open(box, 'deposit')}>{t('选择并开柜')}</button>}
              </li>)}
            </ul>
          </div>
        })}
      </section>}
    </div>
  </div>
}
