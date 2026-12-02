import { useEffect, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ApiError, request } from '../../api/client'
import PageHeader from '../../components/PageHeader'
import { useAuth } from '../../context/AuthContext'
import { isCloudAccount } from '../../utils/auth'

type Summary = {
  id: string
  measuredAt: string | null
  receivedAt: string
  resultType: 'composition' | 'weight_only' | 'failed'
  weightKg: number
  fatPercentage: number | null
  bmi: number | null
  heartRate: number | null
}

type History = { items: Summary[]; page: number; pageSize: number; total: number }
type Report = {
  summary: Summary
  sex: number | null
  age: number | null
  heightCm: number | null
  groups: { label: string; metrics: { key: string; label: string; unit: string; value: number }[] }[]
}

const route = '/profile/body-measurements'
const endpoint = '/me/body-measurements'
const status = { composition: '身体成分', weight_only: '仅称重', failed: '测量未完成' }
const panel = 'rounded-xl border border-border bg-surface p-4'
const button = 'inline-flex min-h-11 items-center rounded-lg border border-border px-4 py-2 font-medium'

function useReport<T>(path: string, userId: string) {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<{ key: string; data?: T; error?: 'missing' | 'failed' }>()
  const key = JSON.stringify([path, userId, attempt])
  useEffect(() => {
    const controller = new AbortController()
    request<T>(path, { userId, signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setState({ key, data })
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) {
        setState({ key, error: error instanceof ApiError && error.code === 404 ? 'missing' : 'failed' })
      }
    })
    return () => controller.abort()
  }, [key, path, userId])
  return { ...(state?.key === key ? state : {}), retry: () => setAttempt(value => value + 1) }
}

function LoadState({ error, retry }: { error?: 'missing' | 'failed'; retry: () => void }) {
  const { t } = useTranslation()
  if (error === 'missing') return <p className={panel} role="alert">{t('体测记录不存在或已删除')}</p>
  return error ? (
    <div className={panel} role="alert">
      <p className="mb-3">{t('体测记录加载失败')}</p>
      <button className={button} type="button" onClick={retry}>{t('重试')}</button>
    </div>
  ) : <p className="text-text-sub" role="status">{t('加载中…')}</p>
}

function MeasurementDate({ value }: { value: Summary }) {
  const { i18n, t } = useTranslation()
  const timing = value.measuredAt ?? value.receivedAt
  return <time dateTime={timing}>{new Date(timing).toLocaleString(i18n.language)}
    {!value.measuredAt && <span className="ml-2 text-text-sub">{t('上传时间')}</span>}</time>
}

function Records({ userId, page }: { userId: string; page: number }) {
  const { t } = useTranslation()
  const { data, error, retry } = useReport<History>(`${endpoint}?page=${page}`, userId)
  if (!data) return <LoadState error={error} retry={retry} />
  return <>
    {data.items.length === 0 && <p className={panel}>{t('暂无体测记录')}</p>}
    <ul className="space-y-3">
      {data.items.map(row => <li key={row.id}>
        <Link className={`${panel} flex items-center justify-between gap-3`}
          to={`${route}/${row.id}?page=${page}`}>
          <div className="min-w-0 space-y-1">
            <div className="font-semibold"><MeasurementDate value={row} /></div>
            <div className="text-text-sub">
              {t(status[row.resultType])}
              {row.weightKg > 0 && ` · ${row.weightKg} kg`}
              {row.fatPercentage != null && ` · ${t('体脂率')} ${row.fatPercentage}%`}
            </div>
          </div>
          <ChevronRight size={18} className="shrink-0 text-text-sub" aria-hidden="true" />
        </Link>
      </li>)}
    </ul>
    {(page > 1 || page * data.pageSize < data.total) && <nav className="mt-4 flex flex-wrap gap-3" aria-label={t('体测记录分页')}>
      {page > 1 && <Link className={button} to={`${route}?page=${page - 1}`}>{t('上一页')}</Link>}
      {page * data.pageSize < data.total && <Link className={button} to={`${route}?page=${page + 1}`}>{t('下一页')}</Link>}
    </nav>}
  </>
}

function Measurement({ userId, id }: { userId: string; id: string }) {
  const { t } = useTranslation()
  const { data, error, retry } = useReport<Report>(`${endpoint}/${encodeURIComponent(id)}`, userId)
  if (!data) return <LoadState error={error} retry={retry} />
  const { summary } = data
  return <div className="space-y-3">
    <section className={panel}>
      <p className="text-text-sub"><MeasurementDate value={summary} /></p>
      <h2 className="mt-2 text-lg font-semibold">{t(status[summary.resultType])}</h2>
      <dl className="mt-3 grid grid-cols-2 gap-3">
        {summary.weightKg > 0 && <div><dt className="text-text-sub">{t('体重')}</dt><dd>{summary.weightKg} kg</dd></div>}
        {data.heightCm != null && <div><dt className="text-text-sub">{t('测量时身高')}</dt><dd>{data.heightCm} cm</dd></div>}
        {data.age != null && data.age >= 0 && <div><dt className="text-text-sub">{t('测量时年龄')}</dt><dd>{data.age} {t('岁')}</dd></div>}
        {(data.sex === 0 || data.sex === 1) && <div><dt className="text-text-sub">{t('测量时性别')}</dt><dd>{t(data.sex === 0 ? '女' : '男')}</dd></div>}
      </dl>
      {summary.resultType === 'composition' && summary.heartRate == null &&
        <p className="mt-2 text-text-sub">{t('本次未测得心率')}</p>}
    </section>
    {data.groups.map(group => <section key={group.label} className={panel}>
      <h2 className="mb-3 font-semibold">{t(group.label)}</h2>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {group.metrics.map(metric => <div key={metric.key}>
          <dt className="text-text-sub">{t(metric.label)}</dt>
          <dd className="font-medium">{metric.value}{metric.unit && ` ${t(metric.unit)}`}</dd>
        </div>)}
      </dl>
    </section>)}
  </div>
}

export default function BodyMeasurements() {
  const { user, sessionExpired } = useAuth()
  const { id } = useParams()
  const [search] = useSearchParams()
  const navigate = useNavigate()
  const requestedPage = Number(search.get('page'))
  const page = Number.isSafeInteger(requestedPage) && requestedPage >= 1 && requestedPage <= 2147483647 ? requestedPage : 1
  if (!user || sessionExpired || !isCloudAccount()) {
    return <Navigate to="/login" replace state={{ returnTo: id ? `${route}/${id}` : route }} />
  }
  return <div className="mx-auto w-full max-w-3xl px-4 py-5">
    <PageHeader title={id ? '体测详情' : '体测记录'}
      onBack={() => navigate(id ? `${route}?page=${page}` : '/profile')} />
    {id ? <Measurement userId={user.id} id={id} /> : <Records userId={user.id} page={page} />}
  </div>
}
