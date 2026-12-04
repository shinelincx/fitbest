import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { request } from '../../api/client'
import PageHeader from '../../components/PageHeader'
import { useAuth } from '../../context/AuthContext'
import { type Account, type ClearableProfileField, type ProfilePatch } from '../../utils/auth'
import { loginReturn } from '../../utils/loginReturn'

const metricLabels = [
  ['heightCm', '身高', 'cm'], ['weightKg', '体重', 'kg'],
  ['fatPercentage', '体脂率', '%'], ['muscleKg', '肌肉量', 'kg'],
] as const
type Summary = Record<typeof metricLabels[number][0], number | null>

export function CurrentBodySummary({ userId }: { userId: string }) {
  const { t } = useTranslation()
  const [summary, setSummary] = useState<Summary>()
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const abort = new AbortController()
    setError('')
    void request<Summary>('/me/body-summary', { userId, signal: abort.signal }).then(data => {
      if (!abort.signal.aborted) setSummary(data)
    }).catch((err: Error) => {
      if (!abort.signal.aborted) setError(err.message || t('身体摘要读取失败'))
    })
    return () => abort.abort()
  }, [userId, retry, t])

  return <section className="rounded-md border border-border bg-surface p-4">
    <div className="flex items-center justify-between gap-3">
      <h2 className="text-sm font-semibold">{t('身体与健身资料')}</h2>
      <Link className="py-2 text-sm text-primary" to="/profile/fitness">{t('编辑健身资料')}</Link>
    </div>
    {error ? <p role="alert" className="text-sm">{error} <button type="button" className="underline"
      onClick={() => setRetry(n => n + 1)}>{t('重试')}</button></p>
      : summary ? <dl className="mt-2 grid grid-cols-2 gap-3">
        {metricLabels.map(([key, label, unit]) => <div key={key}>
          <dt className="text-xs text-text-sub">{t(label)}</dt>
          <dd className="font-medium tabular-nums">{summary[key] == null ? '—' : summary[key] + ' ' + unit}</dd>
        </div>)}
      </dl> : <p role="status" className="text-sm">{t('读取中…')}</p>}
  </section>
}

const numericFields = [
  ['heightCm', '身高（cm）', 50, 250, 0.1], ['weightKg', '体重（kg）', 20, 300, 0.1],
  ['habitSessions', '每周运动次数', 0, 100, 1], ['habitMinutes', '每次运动时长（分钟）', 0, 1440, 1],
] as const
const sports = ['跑步', '骑行', '游泳', '力量训练', '团课', '瑜伽', '球类运动', '其他']
const fieldClass = 'mt-1.5 min-h-11 w-full rounded-md border border-border bg-surface px-3 py-2'

export default function FitnessProfile({ onboarding = false }: { onboarding?: boolean }) {
  const { user } = useAuth()
  return user ? <FitnessForm key={user.id} user={user} onboarding={onboarding} /> : null
}

function FitnessForm({ user, onboarding }: { user: Account; onboarding: boolean }) {
  const { t } = useTranslation()
  const { updateProfile } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const scanId = location.state?.deviceLoginScanId
  const scan = onboarding && typeof scanId === 'string' && /^[a-f0-9]{32}$/.test(scanId)
  const returnTo = scan ? '/' : loginReturn(onboarding ? location.state?.returnTo : '/profile')
  const returnState = scan ? { deviceLoginScanId: scanId } : undefined
  const [values, setValues] = useState(() => Object.fromEntries(numericFields.map(([key]) => [key, String(user[key] ?? '')])))
  const [birthDate, setBirthDate] = useState(user.birthDate ?? '')
  const [preferences, setPreferences] = useState(user.sportPreferences ?? [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const today = new Date()
  const maxBirthDate = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'),
    String(today.getDate()).padStart(2, '0')].join('-')

  async function save(skip: boolean) {
    if (busy) return
    const patch: ProfilePatch = onboarding ? { fitnessSetup: skip ? 'skipped' : 'saved' } : {}
    if (!skip) {
      const clear: ClearableProfileField[] = []
      for (const [key] of numericFields) {
        if (values[key] === String(user[key] ?? '')) continue
        if (values[key] === '') clear.push(key)
        else patch[key] = Number(values[key])
      }
      if (birthDate !== (user.birthDate ?? '')) {
        if (birthDate) patch.birthDate = birthDate
        else clear.push('birthDate')
      }
      if (clear.length) patch.clear = clear
      if (JSON.stringify(preferences) !== JSON.stringify(user.sportPreferences ?? [])) patch.sportPreferences = preferences
    }
    setBusy(true)
    setError('')
    try {
      await updateProfile(patch)
      navigate(returnTo, { replace: true, state: returnState })
    } catch (err) {
      setError(err instanceof Error ? err.message : t('保存失败，请重试'))
    } finally {
      setBusy(false)
    }
  }

  if (onboarding && user.fitnessSetup !== 'pending' && !busy) {
    return <Navigate to={returnTo} replace state={returnState} />
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    void save(false)
  }

  return <div className="mx-auto max-w-xl px-5 py-5">
    <PageHeader title={onboarding ? '完善健身资料' : '健身资料'} desc="所有项目均可选填。"
      onBack={() => { if (onboarding) void save(true); else if (!busy) navigate('/profile') }} />
    <form onSubmit={submit} aria-busy={busy}>
      <fieldset disabled={busy} className="grid grid-cols-2 gap-4">
        <label className="col-span-2 text-sm">{t('生日')}
          <input type="date" min="1900-01-01" max={maxBirthDate} value={birthDate} className={fieldClass}
            onChange={event => setBirthDate(event.target.value)} />
        </label>
        {numericFields.map(([key, label, min, max, step]) => <label key={key} className="text-sm">
          {t(label)}<input type="number" inputMode={step === 1 ? 'numeric' : 'decimal'} min={min} max={max}
            step={step} value={values[key]} className={fieldClass}
            onChange={event => setValues({ ...values, [key]: event.target.value })} />
        </label>)}
        <fieldset className="col-span-2">
          <legend className="mb-2 text-sm">{t('运动偏好（可多选）')}</legend>
          <div className="grid grid-cols-2 gap-2">{[...new Set([...sports, ...preferences])].map(sport =>
            <label key={sport} className="flex min-h-11 items-center gap-2 rounded-md border border-border px-3">
              <input type="checkbox" checked={preferences.includes(sport)} onChange={event => setPreferences(
                event.target.checked ? [...preferences, sport] : preferences.filter(value => value !== sport))} />
              {t(sport)}
            </label>)}</div>
        </fieldset>
        {error && <p role="alert" className="col-span-2 text-sm text-danger">{error}</p>}
        <button type="submit" className="col-span-2 min-h-11 rounded-md bg-text text-bg">{t('保存资料')}</button>
        {onboarding && <button type="button" onClick={() => void save(true)} className="col-span-2 min-h-11 text-sm">
          {t('跳过，稍后填写')}
        </button>}
      </fieldset>
    </form>
  </div>
}
