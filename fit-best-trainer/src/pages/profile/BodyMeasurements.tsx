import AppLoading from '../../components/AppLoading'
import { Activity, Award, BicepsFlexed, Bone, CalendarDays, ChartNoAxesColumnIncreasing, ChartPie, ChevronRight, CircleDot, Dna, Droplet, Droplets, Dumbbell, Egg, Flame, Gauge, Gem, HeartPulse, Layers, Percent, PersonStanding, Scale, Scan, Waves, type LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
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
const resultColors = {
  composition: 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200',
  weight_only: 'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-200',
  failed: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200',
}

function ResultBadge({ type }: { type: Summary['resultType'] }) {
  const { t } = useTranslation()
  return <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${resultColors[type]}`}>{t(status[type])}</span>
}

const panel = 'rounded-xl border border-border bg-surface p-4'
function Reading({ value, unit, integer = false }: { value: number; unit: string; integer?: boolean }) {
  return <span className="inline-flex flex-wrap items-baseline gap-x-1">
    <span className="font-mono text-xl font-bold tabular-nums">{value.toFixed(integer ? 0 : 1)}</span>
    {unit && <span className="text-xs font-normal text-text-sub">{unit}</span>}
  </span>
}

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
  ) : <AppLoading className="text-text-sub" />
}

function MeasurementDate({ value, list = false }: { value: Summary; list?: boolean }) {
  const { i18n, t } = useTranslation()
  const timing = value.measuredAt ?? value.receivedAt
  const date = new Date(timing)
  if (list) return <time dateTime={timing} className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
    <span className="text-base font-bold">{date.toLocaleDateString(i18n.language)}</span>
    <span className="text-xs font-normal tabular-nums text-text-sub">{date.toLocaleTimeString(i18n.language)}</span>
    {!value.measuredAt && <span className="text-xs text-text-sub">{t('上传时间')}</span>}
  </time>
  return <time dateTime={timing}>{date.toLocaleString(i18n.language)}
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
          <div className="min-w-0 flex-1">
            <div className="flex flex-col items-start gap-2">
              <ResultBadge type={row.resultType} />
              <MeasurementDate value={row} list />
            </div>
            {(row.weightKg > 0 || row.fatPercentage != null) && <dl className="mt-4 flex flex-wrap items-end gap-x-7 gap-y-3">
              {row.weightKg > 0 && <div><dt className="text-xs text-text-sub">{t('体重')}</dt><dd><Reading value={row.weightKg} unit="kg" /></dd></div>}
              {row.fatPercentage != null && <div><dt className="text-xs text-text-sub">{t('体脂率')}</dt><dd><Reading value={row.fatPercentage} unit="%" /></dd></div>}
            </dl>}
          </div>
          <ChevronRight size={18} aria-hidden="true" className="shrink-0 text-text-sub" />
        </Link>
      </li>)}
    </ul>
    {(page > 1 || page * data.pageSize < data.total) && <nav className="mt-4 flex flex-wrap gap-3" aria-label={t('体测记录分页')}>
      {page > 1 && <Link className={button} to={`${route}?page=${page - 1}`}>{t('上一页')}</Link>}
      {page * data.pageSize < data.total && <Link className={button} to={`${route}?page=${page + 1}`}>{t('下一页')}</Link>}
    </nav>}
  </>
}

type Metric = Report['groups'][number]['metrics'][number]

const metricStyles: Record<string, readonly [LucideIcon, string]> = {
  weight: [Scale, 'bg-emerald-500'],
  heartRate: [HeartPulse, 'bg-rose-500'],
  bmi: [Gauge, 'bg-violet-500'],
  fat: [ChartPie, 'bg-fuchsia-500'],
  bodyFatKg: [Layers, 'bg-purple-500'],
  visceralFat: [Scan, 'bg-amber-500'],
  vfPercentage: [Percent, 'bg-orange-500'],
  muscleKg: [BicepsFlexed, 'bg-orange-500'],
  skeletalMuscleKg: [Dumbbell, 'bg-red-500'],
  musclePercentage: [ChartNoAxesColumnIncreasing, 'bg-amber-500'],
  waterKg: [Droplet, 'bg-sky-500'],
  waterPercentage: [Waves, 'bg-cyan-500'],
  waterICWKg: [CircleDot, 'bg-blue-500'],
  waterECWKg: [Droplets, 'bg-teal-500'],
  proteinKg: [Egg, 'bg-amber-500'],
  proteinPercentage: [Dna, 'bg-purple-500'],
  mineralKg: [Gem, 'bg-teal-500'],
  boneKg: [Bone, 'bg-emerald-500'],
  loseFatWeightKg: [PersonStanding, 'bg-indigo-500'],
  bmr: [Flame, 'bg-orange-500'],
  bodyScore: [Award, 'bg-blue-500'],
  bodyAge: [CalendarDays, 'bg-violet-500'],
}

function metricStyle(key: string): readonly [LucideIcon, string] {
  const name = key.replace(/(?:LeftArm|RightArm|LeftLeg|RightLeg|Trunk)$/, '')
  if (name === 'bodyFatRate') return metricStyles.fat
  if (name === 'muscleRate') return metricStyles.musclePercentage
  return metricStyles[name] ?? [Activity, 'bg-indigo-500']
}

function MetricCard({ metric }: { metric: Metric }) {
  const { t } = useTranslation()
  const [Icon, color] = metricStyle(metric.key)
  return <div className="flex min-h-32 min-w-0 flex-col rounded-xl bg-surface p-4">
    <dt className="text-sm font-medium text-text-sub">{t(metric.label)}</dt>
    <dd className="my-2 [&_.font-mono]:text-[1.75rem] [&_.font-mono]:font-semibold"><Reading value={metric.value} unit={metric.unit ? t(metric.unit) : ''} integer={metric.key === 'heartRate' || metric.key === 'bodyAge'} /></dd>
    <dd aria-hidden="true" className={`mt-auto self-end rounded-lg p-1.5 text-white ${color}`}><Icon size={18} /></dd>
  </div>
}

function Measurement({ userId, id }: { userId: string; id: string }) {
  const { t } = useTranslation()
  const { data, error, retry } = useReport<Report>(`${endpoint}/${encodeURIComponent(id)}`, userId)
  if (!data) return <LoadState error={error} retry={retry} />
  const { summary } = data
  const basic: Metric[] = []
  if (summary.weightKg > 0) basic.push({ key: 'weight', label: '体重', value: summary.weightKg, unit: 'kg' })
  if (summary.heartRate != null) basic.push({ key: 'heartRate', label: '心率', value: summary.heartRate, unit: 'bpm' })
  if (summary.bmi != null) basic.push({ key: 'bmi', label: 'BMI', value: summary.bmi, unit: '' })
  const groups: Report['groups'] = [{ label: '体重与基础指标', metrics: basic }]
  for (const group of data.groups) {
    if (group.label === '其他指标') {
      basic.push(...group.metrics.filter(metric => !basic.some(existing => existing.key === metric.key)))
    } else if (group.label === '身体成分') {
      const fatKeys = new Set(['fat', 'bodyFatKg', 'visceralFat', 'vfPercentage'])
      groups.push({ label: '脂肪分析', metrics: group.metrics.filter(metric => fatKeys.has(metric.key)) })
      groups.push({ ...group, metrics: group.metrics.filter(metric => !fatKeys.has(metric.key)) })
    } else groups.push(group)
  }
  return <div className="space-y-5">
    <section className={panel}>
      <div className="flex flex-col items-start gap-3">
        <ResultBadge type={summary.resultType} />
        <MeasurementDate value={summary} list />
      </div>
      <dl className="mt-5 grid grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))] gap-x-4 gap-y-5 border-t border-border pt-5 empty:hidden [&_dt]:text-sm [&_dd]:mt-1.5 [&_dd]:text-[23px] [&_dd]:leading-tight [&_dd]:font-semibold [&_dd]:tabular-nums">
        {data.heightCm != null && <div><dt className="text-text-sub">{t('测量时身高')}</dt><dd>{data.heightCm.toFixed(1)} <span className="text-xs font-normal text-text-sub">cm</span></dd></div>}
        {data.age != null && data.age >= 0 && <div><dt className="text-text-sub">{t('测量时年龄')}</dt><dd>{data.age} <span className="text-xs font-normal text-text-sub">{t('岁')}</span></dd></div>}
        {(data.sex === 0 || data.sex === 1) && <div><dt className="text-text-sub">{t('测量时性别')}</dt><dd>{t(data.sex === 0 ? '女' : '男')}</dd></div>}
      </dl>
      {summary.resultType === 'composition' && summary.heartRate == null &&
        <p className="mt-3 text-xs text-text-sub">{t('本次未测得心率')}</p>}
    </section>
    {groups.filter(group => group.metrics.length > 0).map(group => <section key={group.label}>
      <h2 className="mb-3 font-display text-lg font-bold">{t(group.label)}</h2>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {group.metrics.map(metric => <MetricCard key={metric.key} metric={metric} />)}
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
