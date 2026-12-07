import { useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { SportPreferences } from '../../components/FitnessFields'
import PageHeader from '../../components/PageHeader'
import { useAuth } from '../../context/AuthContext'
import { type Account, type ClearableProfileField, type ProfilePatch } from '../../utils/auth'
import { loginReturn } from '../../utils/loginReturn'
import { numberDraft, profileNumbers } from '../../utils/profileNumbers'

const fieldClass = 'mt-1.5 min-h-11 w-full rounded-md border border-border bg-surface px-3 py-2'

export default function FitnessProfile() {
  const { user } = useAuth()
  return user ? <FitnessForm key={user.id} user={user} /> : null
}

function FitnessForm({ user }: { user: Account }) {
  const { t } = useTranslation()
  const { updateProfile } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const scanId = location.state?.deviceLoginScanId
  const scan = typeof scanId === 'string' && /^[a-f0-9]{32}$/.test(scanId)
  const returnTo = scan ? '/' : loginReturn(location.state?.returnTo)
  const returnState = scan ? { deviceLoginScanId: scanId } : undefined
  const [values, setValues] = useState(() => numberDraft(user))
  const [birthDate, setBirthDate] = useState(user.birthDate ?? '')
  const [preferences, setPreferences] = useState(user.sportPreferences ?? [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const today = new Date()
  const maxBirthDate = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'),
    String(today.getDate()).padStart(2, '0')].join('-')

  async function save(skip: boolean) {
    if (busy) return
    const patch: ProfilePatch = { fitnessSetup: skip ? 'skipped' : 'saved' }
    if (!skip) {
      const clear: ClearableProfileField[] = []
      for (const { id } of profileNumbers) {
        if (values[id] === String(user[id] ?? '')) continue
        if (values[id] === '') clear.push(id)
        else if (Number(values[id]) !== user[id]) patch[id] = Number(values[id])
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

  if (user.fitnessSetup !== 'pending' && !busy) {
    return <Navigate to={returnTo} replace state={returnState} />
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    void save(false)
  }

  return <div className="mx-auto max-w-xl px-5 py-5">
    <PageHeader title="完善健身资料" desc="所有项目均可选填。" onBack={() => void save(true)} />
    <form onSubmit={submit} aria-busy={busy}>
      <fieldset disabled={busy} className="grid grid-cols-2 gap-4">
        <label className="col-span-2 text-sm">{t('生日')}
          <input type="date" min={birthDate === user.birthDate ? undefined : '1900-01-01'}
            max={birthDate === user.birthDate ? undefined : maxBirthDate} value={birthDate} className={fieldClass}
            onChange={event => setBirthDate(event.target.value)} />
        </label>
        {profileNumbers.map(({ id, label, min, max, step }) => {
          const unchanged = values[id] !== '' && Number(values[id]) === user[id]
          return <label key={id} className="text-sm">
            {t(label)}<input type="number" inputMode={step === 1 ? 'numeric' : 'decimal'}
              min={unchanged ? undefined : min} max={unchanged ? undefined : max} step={unchanged ? 'any' : step}
              value={values[id]} className={fieldClass} onChange={event => setValues({ ...values, [id]: event.target.value })} />
          </label>
        })}
        <SportPreferences value={preferences} onChange={setPreferences} />
        {error && <p role="alert" className="col-span-2 text-sm text-danger">{error}</p>}
        <button type="submit" className="col-span-2 min-h-11 rounded-md bg-text text-bg">{t('保存资料')}</button>
        <button type="button" onClick={() => void save(true)} className="col-span-2 min-h-11 text-sm">
          {t('跳过，稍后填写')}
        </button>
      </fieldset>
    </form>
  </div>
}
