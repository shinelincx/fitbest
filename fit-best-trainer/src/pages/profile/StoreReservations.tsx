import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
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
type Slot = { startsAt: string; endsAt: string; opensAt: string; cutoffAt: string; bookable: boolean; remaining: number }
type Availability = { eligibility: string; slots: Slot[] }
type Booking = {
  id: string; gym_id: string; gym_name: string; entrance_name: string; timezone: string
  starts_at: string; ends_at: string; opens_at: string; state: string; door_state: string
  face_state: string | null; card_state: string | null; entered_at: string | null; cancel_reason: string | null
}
type Note = { id: string; type: string; title: string; body: string; link: string; readAt: string | null }

function time(value: string, timezone: string) {
  return new Intl.DateTimeFormat(undefined, {
    timeZone: timezone, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(new Date(value))
}

export default function StoreReservations() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const userId = user?.id
  const [params, setParams] = useSearchParams()
  const mine = params.get('view') === 'mine' || params.has('reservation')
  const gymId = params.get('gym') || ''
  const [gyms, setGyms] = useState<Gym[]>([])
  const [bookings, setBookings] = useState<Booking[]>([])
  const [notes, setNotes] = useState<Note[]>([])
  const [availability, setAvailability] = useState<Availability>()
  const [busy, setBusy] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [cancelError, setCancelError] = useState<{ bookingId: string; message: string }>()
  const [version, setVersion] = useState(0)
  const gym = gyms.find(item => item.id === gymId)
  const focusedBooking = params.get('reservation')

  useEffect(() => {
    if (!userId) return
    const controller = new AbortController()
    const options = { userId, signal: controller.signal }
    setLoading(true)
    setAvailability(undefined)
    const load = mine
      ? Promise.all([
          request<Booking[]>(api, options).then(setBookings),
          request<{ items: Note[] }>('/me/notifications', options).then(result => {
            setNotes(result.items.filter(note => note.type === 'store_reservation'))
          }),
        ])
      : Promise.all([
          request<Gym[]>(api + '/gyms', options).then(setGyms),
          gymId ? request<Availability>(api + '/gyms/' + gymId + '/slots', options).then(setAvailability) : Promise.resolve(),
        ])
    load.catch((err: Error) => {
      if (!controller.signal.aborted) setError(err.message)
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [gymId, mine, userId, version])

  function show(view: string, value?: string) {
    setError('')
    setCancelError(undefined)
    setParams(view === 'gym' && value ? { gym: value } : view === 'mine' ? { view } : {})
  }

  async function create(slot: Slot) {
    setBusy(slot.startsAt)
    setError('')
    try {
      const result = await request<Booking>(api, { method: 'POST', userId, body: { gymId, startsAt: slot.startsAt, endsAt: slot.endsAt } })
      setParams({ reservation: result.id })
    } catch (err) {
      setError((err as Error).message)
      setVersion(v => v + 1)
    } finally {
      setBusy('')
    }
  }

  async function cancel(booking: Booking) {
    setError('')
    if (booking.entered_at) {
      setCancelError({ bookingId: booking.id, message: t('已经入场不能取消') })
      return
    }
    setBusy(booking.id)
    setCancelError(undefined)
    try {
      await request(api + '/' + booking.id + '/cancel', { method: 'POST', userId })
    } catch (err) {
      setCancelError({ bookingId: booking.id, message: (err as Error).message })
    } finally {
      setBusy('')
      setVersion(v => v + 1)
    }
  }

  async function readNote(note: Note) {
    setError('')
    try {
      if (!note.readAt) await request('/me/notifications/' + note.id + '/read', { method: 'POST', userId })
      setVersion(v => v + 1)
    } catch (err) {
      setError((err as Error).message)
    }
  }

  const ordered = focusedBooking
    ? [...bookings.filter(item => item.id === focusedBooking), ...bookings.filter(item => item.id !== focusedBooking)]
    : bookings

  return (
    <main className="space-y-4 px-5 pb-28 pt-5">
      <PageHeader title={t('门店预约')} />
      <nav aria-label={t('门店预约')} className="flex flex-wrap gap-2">
        <button type="button" className={button} aria-pressed={!mine} onClick={() => show('gyms')}>{t('选择门店')}</button>
        <button type="button" className={button} aria-pressed={mine} onClick={() => show('mine')}>{t('我的预约')}</button>
        <button type="button" className={button} onClick={() => { setError(''); setCancelError(undefined); setVersion(v => v + 1) }}>{t('刷新')}</button>
      </nav>
      {error && <p role="alert" className="rounded-md border border-danger p-3 text-sm">{error}</p>}
      {loading && <p role="status" className="text-sm text-text-sub">{t('加载中…')}</p>}
      {!loading && !mine && !gymId && (
        gyms.length ? gyms.map(item => (
          <article key={item.id} className={card}>
            <h2 className="font-semibold">{item.name}</h2>
            {item.address && <p className="text-sm text-text-sub">{item.address}</p>}
            <button type="button" className={button} onClick={() => show('gym', item.id)}>{t('查看可约时段')}</button>
          </article>
        )) : !error && <p>{t('暂无开放预约的门店')}</p>
      )}
      {!loading && !mine && gym && availability && (
        <section className="space-y-3">
          <h2 className="font-semibold">{gym.name}</h2>
          {gym.address && <p className="text-sm text-text-sub">{gym.address}</p>}
          <p className="text-sm text-text-sub">{t('门店时区')} · {gym.timezone}</p>
          {availability.eligibility === 'phone_required' && <Link className={button} to="/profile/identities">{t('验证手机号')}</Link>}
          {availability.eligibility === 'pending' && <p role="status">{t('门禁凭证正在审核')}</p>}
          {['credential_required', 'pending'].includes(availability.eligibility) && (
            <Link className={button} to={'/profile/door-access?gym=' + gym.id + '&name=' + encodeURIComponent(gym.org_name + ' · ' + gym.name)}>
              {t(availability.eligibility === 'pending' ? '查看门禁申请' : '开通门禁')}
            </Link>
          )}
          {availability.slots.length === 0 && <p>{t('近期暂无可约时段')}</p>}
          {availability.slots.map(slot => (
            <article key={slot.startsAt} className={card}>
              <p className="font-medium">{time(slot.startsAt, gym.timezone)} – {time(slot.endsAt, gym.timezone)}</p>
              <p className="text-sm text-text-sub">{t('最晚预约')} · {time(slot.cutoffAt, gym.timezone)} · {t('剩余名额')} {slot.remaining}</p>
              <button type="button" className={button} disabled={!slot.bookable || !!busy} onClick={() => void create(slot)}>
                {t(busy === slot.startsAt ? '确认中…' : '确认预约')}
              </button>
            </article>
          ))}
        </section>
      )}
      {!loading && mine && (
        <>
          {notes.length > 0 && <section className={card} aria-label={t('预约通知')}>
            <h2 className="font-semibold">{t('预约通知')}</h2>
            {notes.map(note => <div key={note.id} className="space-y-2 border-t border-border pt-3">
              <p className="font-medium">{note.title}</p><p className="text-sm">{note.body}</p>
              <Link className={button} to={note.link} onClick={() => void readNote(note)}>{t('查看预约')}</Link>
            </div>)}
          </section>}
          {!ordered.length && !error && <p>{t('暂无预约')}</p>}
          {ordered.map(item => {
            const methods = [item.face_state === 'active' && t('刷脸'), item.card_state === 'active' && t('刷卡')].filter(Boolean)
            const cancelMessage = cancelError?.bookingId === item.id ? cancelError.message : ''
            const cancelMessageId = 'reservation-cancel-' + item.id
            return <article key={item.id} className={card}>
              <h2 className="font-semibold">{item.gym_name} · {item.entrance_name}</h2>
              {item.state === 'confirmed' && <Link className={button} to={'/profile/store-lockers?gym=' + item.gym_id}>{t('门店储物柜')}</Link>}
              <p>{time(item.starts_at, item.timezone)} – {time(item.ends_at, item.timezone)} · {item.timezone}</p>
              <p className="text-sm text-text-sub">{t('入场时间')} · {time(item.opens_at, item.timezone)} – {time(item.ends_at, item.timezone)}</p>
              <p>{t(states[item.state] || item.state)}</p>
              {item.entered_at && <p>{t('已入场')} · {time(item.entered_at, item.timezone)}</p>}
              {methods.length > 0 && item.state === 'confirmed'
                ? <p>{t('可用通行方式')} · {methods.join(' / ')}</p>
                : <p>{t(states[item.door_state] || item.door_state)}</p>}
              {item.cancel_reason && <p className="text-sm text-text-sub">{item.cancel_reason}</p>}
              {['confirmed', 'cancel_pending'].includes(item.state) && (
                <button type="button" className={button} disabled={!!busy} onClick={() => void cancel(item)}
                        aria-describedby={cancelMessage ? cancelMessageId : undefined}>
                  {t(busy === item.id ? '处理中…' : '取消预约')}
                </button>
              )}
              {cancelMessage && <p id={cancelMessageId} role="alert" className="rounded-md border border-danger p-3 text-sm">
                {cancelMessage}
              </p>}
            </article>
          })}
        </>
      )}
    </main>
  )
}
