import AppLoading from '../../components/AppLoading'
import { useEffect, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { request } from '../../api/client'
import PageHeader from '../../components/PageHeader'
import { useAuth } from '../../context/AuthContext'
import { messageEndpoint, messageReadEvent, useMessageRequest } from '../../hooks/useMessageRequest'
import { supportsDoorAccess } from '../../platform/runtime'

type Message = {
  id: string
  type: string
  title: string
  body: string | null
  link: string | null
  createdAt: string
  readAt: string | null
}
type Inbox = { items: Message[]; hasMore: boolean; unreadCount: number }

const route = '/profile/messages'
const panel = 'rounded-lg border border-border bg-surface p-4'
const button = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-border px-3 text-sm font-medium disabled:opacity-50'
const reservationLink = /^\/profile\/store-reservations\?reservation=[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

function MessageTime({ value }: { value: string }) {
  const { i18n } = useTranslation()
  const iso = /(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? value : `${value}Z`
  return <time dateTime={iso}>{new Date(iso).toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'short' })}</time>
}

function Loading({ error, retry }: { error?: 'missing' | 'failed'; retry: () => void }) {
  const { t } = useTranslation()
  if (error === 'missing') return <p className={panel} role="alert">{t('消息不存在')}</p>
  return error ? <div role="alert" className={panel}>
    <p className="mb-3">{t('消息加载失败')}</p>
    <button className={button} type="button" onClick={retry}>{t('重试')}</button>
  </div> : <AppLoading className="text-text-sub" />
}

function MessageList({ userId, page, entry }: { userId: string; page: number; entry: unknown }) {
  const { t } = useTranslation()
  const { data, error, reload } = useMessageRequest<Inbox>(`${messageEndpoint}?page=${page}`, userId, true)
  const [marking, setMarking] = useState(false)
  const [markFailed, setMarkFailed] = useState(false)

  async function markAll() {
    setMarking(true)
    setMarkFailed(false)
    try {
      await request(`${messageEndpoint}/read-all`, { method: 'POST', userId })
      window.dispatchEvent(new Event(messageReadEvent))
    } catch {
      setMarkFailed(true)
    } finally {
      setMarking(false)
    }
  }

  if (!data) return <Loading error={error} retry={reload} />
  return <>
    <div className="mb-3 flex min-h-11 items-center justify-between gap-3">
      <p className="text-sm text-text-sub" role="status">{data.unreadCount
        ? t('{{count}} 条未读消息', { count: data.unreadCount }) : t('没有未读消息')}</p>
      <button className={button} type="button" disabled={!data.unreadCount || marking} onClick={() => void markAll()}>
        {marking ? t('处理中…') : t('全部已读')}
      </button>
    </div>
    {markFailed && <p className="mb-3" role="alert">{t('标记已读失败，请重试')}</p>}
    {data.items.length ? <ul className="grid gap-3">
      {data.items.map(item => <li key={item.id}>
        <Link to={`${route}/${item.id}${page > 1 ? `?page=${page}` : ''}`} state={{ fromInbox: true }}
          className="flex min-h-16 items-center gap-3 rounded-xl border border-border bg-surface p-4 active:bg-surface-2 focus-visible:outline-offset-2">
          <span className="min-w-0 flex-1">
            <span className="block break-words text-sm font-semibold">{item.title}</span>
            <span className="mt-2 flex flex-wrap items-center gap-x-2 text-xs text-text-sub">
              <MessageTime value={item.createdAt} />
              {!item.readAt && <span className="font-semibold text-primary">{t('未读')}</span>}
            </span>
          </span>
          <ChevronRight size={17} className="shrink-0 text-text-sub" aria-hidden="true" />
        </Link>
      </li>)}
    </ul> : <p className={panel}>{t('暂无消息')}</p>}
    {(page > 1 || data.hasMore) && <nav aria-label={t('消息分页')} className="mt-4 flex justify-between gap-3">
      {page > 1 ? <Link to={`${route}?page=${page - 1}`} state={entry} className={button}>{t('上一页')}</Link> : <span />}
      {data.hasMore && <Link to={`${route}?page=${page + 1}`} state={entry} className={button}>{t('下一页')}</Link>}
    </nav>}
  </>
}

function MessageDetail({ id, userId }: { id: string; userId: string }) {
  const { t } = useTranslation()
  const { data, error, reload } = useMessageRequest<Message>(`${messageEndpoint}/${encodeURIComponent(id)}`, userId)
  const [readFailed, setReadFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const unread = data?.readAt === null

  useEffect(() => {
    if (!unread) return
    let active = true
    request(`${messageEndpoint}/${encodeURIComponent(id)}/read`, { method: 'POST', userId })
      .then(() => window.dispatchEvent(new Event(messageReadEvent)))
      .catch(() => { if (active) setReadFailed(true) })
    return () => { active = false }
  }, [attempt, id, unread, userId])

  if (!data) return <Loading error={error} retry={reload} />
  const link = ['store_reservation', 'membership'].includes(data.type) && data.link && reservationLink.test(data.link) ? data.link : undefined
  return <article className={panel}>
    <h2 className="break-words text-lg font-semibold">{data.title}</h2>
    <p className="mt-1 text-xs text-text-sub"><MessageTime value={data.createdAt} /></p>
    {data.body && <p className="mt-4 whitespace-pre-wrap break-words text-sm leading-relaxed">{data.body}</p>}
    {data.type === 'membership' && data.link === '/profile/membership' && <div className="mt-4">
      <Link className={button} to="/profile/membership">{t('查看会员卡')}</Link>
    </div>}
    {link && <div className="mt-4">
      {supportsDoorAccess ? <Link className={button} to={link}>{t('查看预约')}</Link>
        : <p className="text-sm text-text-sub">{t('请在手机网页版查看预约')}</p>}
    </div>}
    {readFailed && <div className="mt-4" role="alert">
      <p className="mb-2 text-sm">{t('标记已读失败，请重试')}</p>
      <button className={button} type="button" onClick={() => {
        setReadFailed(false)
        setAttempt(value => value + 1)
      }}>{t('重试')}</button>
    </div>}
  </article>
}

export default function MessageCenter() {
  const { user } = useAuth()
  const { id } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { state } = useLocation()
  const pageParam = Number(params.get('page'))
  const page = Number.isSafeInteger(pageParam) && pageParam > 0 ? pageParam : 1
  if (!user) return null
  function back() {
    if (id && state?.fromInbox) {
      navigate(-1)
      return
    }
    const destination = id ? `${route}${page > 1 ? `?page=${page}` : ''}`
      : state?.messageEntry === 'home' ? '/'
      : state?.messageEntry === 'reservations' ? '/profile/store-reservations?view=mine'
      : '/profile'
    navigate(destination, { replace: true })
  }
  return <section className="mx-auto max-w-2xl px-5 pt-5">
    <PageHeader title={id ? '消息详情' : '消息中心'} onBack={back} />
    {id ? <MessageDetail key={`${user.id}/${id}`} id={id} userId={user.id} />
      : <MessageList key={`${user.id}/${page}`} userId={user.id} page={page} entry={state} />}
  </section>
}
