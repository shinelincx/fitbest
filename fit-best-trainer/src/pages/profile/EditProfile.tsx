import AppLoading from '../../components/AppLoading'
import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { Camera, Check, ChevronRight } from 'lucide-react'
import Avatar from '../../components/Avatar'
import { BodyComposition, SportPreferences } from '../../components/FitnessFields'
import PageHeader from '../../components/PageHeader'
import { useToast } from '../../components/Toast'
import { useAuth } from '../../context/AuthContext'
import { isCloudAccount, type Account, type ProfilePatch } from '../../utils/auth'
import { fileToAvatar } from '../../utils/image'
import { bodyNumbers, habitNumbers, numberDraft, profileNumbers } from '../../utils/profileNumbers'

const inputClass =
  'mt-1.5 min-h-11 w-full rounded-md border border-border bg-surface px-4 py-3 text-base outline-none placeholder:text-text-sub/70 focus:border-text'

const profileRow = 'flex min-h-16 w-full items-center justify-between gap-4 py-2 text-start'
const profileInputClass = 'w-full min-h-12 rounded-lg bg-surface-2 px-4 text-base font-medium text-text outline-none'

function ProfileField({ label, value, display = value, onApply, render, error }: {
  label: string; value: string; display?: string; onApply: (next: string) => void
  render: (draft: string, change: (next: string) => void) => ReactNode
  error?: string
}) {
  const { t } = useTranslation()
  const title = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState(value)
  const [opened, setOpened] = useState(false)
  function open() {
    setDraft(value)
    setOpened(true)
    dialog.current?.showModal()
  }
  function apply() {
    onApply(draft)
    dialog.current?.close()
  }
  useEffect(() => {
    if (error && !dialog.current?.open) {
      setDraft(value)
      setOpened(true)
    dialog.current?.showModal()
    }
  }, [error, value])
  return <div className="border-b border-border last:border-0">
    <button type="button" aria-haspopup="dialog" className={profileRow} onClick={open}>
      <span className="text-sm font-medium">{label}</span>
      <span className="flex min-w-0 items-center gap-1.5 text-text-sub"><span className="truncate">{display || '—'}</span><ChevronRight size={15} aria-hidden="true" /></span>
    </button>
    <dialog ref={dialog} onClose={() => setOpened(false)} aria-labelledby={title} className="fixed inset-0 m-auto max-h-[85dvh] w-[90%] max-w-sm overflow-y-auto rounded-2xl border border-border bg-surface p-5 text-text backdrop:bg-black/45"
      onKeyDown={e => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.target instanceof HTMLInputElement && e.target.type === 'text') {
          e.preventDefault()
          apply()
        }
      }}>
      <h2 id={title} className="mb-4 font-display text-lg font-bold">{label}</h2>
      {opened && render(draft, setDraft)}
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
      <div className="mt-5 grid grid-cols-2 gap-3">
        <button type="button" className="min-h-11 rounded-lg border border-border font-medium" onClick={() => dialog.current?.close()}>{t('取消')}</button>
        <button type="button" className="min-h-11 rounded-lg bg-text font-semibold text-surface" onClick={apply}>{t('确定')}</button>
      </div>
    </dialog>
  </div>
}

function BirthdayPicker({ value, today, onChange }: { value: string; today: string; onChange: (value: string) => void }) {
  const { t, i18n } = useTranslation()
  const [year, setYear] = useState(Number((value || today).slice(0, 4)))
  const [month, setMonth] = useState(Number((value || today).slice(5, 7)))
  const [view, setView] = useState<'year' | 'month' | 'day'>('day')
  const currentYear = Number(today.slice(0, 4))
  const months = new Intl.DateTimeFormat(i18n.language, { month: 'long' })
  const days = new Date(year, month, 0).getDate()
  return <div>
    <div className="mb-3 grid grid-cols-2 gap-2">
      <button type="button" aria-label={t('年')} aria-expanded={view === 'year'} className={profileInputClass + ' inline-flex items-center justify-center gap-2'} onClick={() => setView(view === 'year' ? 'day' : 'year')}>{year} <span aria-hidden="true" className="text-xs text-text-sub">{view === 'year' ? '▴' : '▾'}</span></button>
      <button type="button" aria-label={t('月')} aria-expanded={view === 'month'} className={profileInputClass + ' inline-flex items-center justify-center gap-2'} onClick={() => setView(view === 'month' ? 'day' : 'month')}>{months.format(new Date(year, month - 1, 1))} <span aria-hidden="true" className="text-xs text-text-sub">{view === 'month' ? '▴' : '▾'}</span></button>
    </div>
    {view !== 'day' ? <div className="grid max-h-60 grid-cols-4 gap-1 overflow-y-auto">
      {Array.from({ length: view === 'year' ? currentYear - 1899 : 12 }, (_, i) => view === 'year' ? currentYear - i : i + 1).map(n =>
        <button key={n} type="button" aria-pressed={n === (view === 'year' ? year : month)}
          disabled={view === 'month' && year === currentYear && n > Number(today.slice(5, 7))}
          className="min-h-10 rounded-lg tabular-nums aria-pressed:bg-text aria-pressed:text-surface disabled:opacity-30"
          onClick={() => {
            const y = view === 'year' ? n : year
            const m = Math.min(view === 'month' ? n : month, y === currentYear ? Number(today.slice(5, 7)) : 12)
            setYear(y)
            setMonth(m)
            if (value) {
              const d = Math.min(Number(value.slice(8)), new Date(y, m, 0).getDate(),
                y === currentYear && m === Number(today.slice(5, 7)) ? Number(today.slice(8)) : 31)
              onChange([y, String(m).padStart(2, '0'), String(d).padStart(2, '0')].join('-'))
            }
            setView(view === 'year' ? 'month' : 'day')
          }}>{view === 'year' ? n : months.format(new Date(year, n - 1, 1))}</button>)}
    </div> :     <div className="grid grid-cols-7 gap-1">
      {Array.from({ length: days }, (_, i) => {
        const date = [year, String(month).padStart(2, '0'), String(i + 1).padStart(2, '0')].join('-')
        return <button key={date} type="button" aria-label={date} disabled={date > today} aria-pressed={date === value}
          onClick={() => onChange(date)} className="min-h-10 rounded-lg tabular-nums aria-pressed:bg-text aria-pressed:text-surface disabled:opacity-30">{i + 1}</button>
      })}
    </div>}
    {value && <button type="button" className="mt-2 min-h-10 text-sm text-text-sub" onClick={() => onChange('')}>{t('清除')}</button>}
  </div>
}

type FieldError = { message: string; field?: string }

function ProfileForm({ title, description, label, dirty, allowUnchanged = false, busy, error, onSubmit, children }: {
  title: string
  description: string
  label: string
  allowUnchanged?: boolean
  dirty: boolean
  busy: boolean
  error: FieldError | null
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  children: ReactNode
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const form = useRef<HTMLFormElement>(null)

  useEffect(() => {
    if (!dirty) return
    function beforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', beforeUnload)
    return () => window.removeEventListener('beforeunload', beforeUnload)
  }, [dirty])

  useEffect(() => {
    if (error?.field) form.current?.querySelector<HTMLElement>('#' + error.field)?.focus()
  }, [error])

  return (
    <div className="px-5 pt-5">
      <PageHeader title={title} desc={description} onBack={() => {
        if (!busy && (!dirty || window.confirm(t('放弃未保存的修改？')))) navigate('/profile', { replace: true })
      }} />
      <form ref={form} onSubmit={onSubmit} noValidate aria-busy={busy}>
        <fieldset disabled={busy} className="min-w-0 space-y-4 pb-4">
          {children}
        </fieldset>
        <div role="alert" id="profile-form-error" className="text-[13px] text-danger">{error?.message}</div>
        <footer className="sticky bottom-0 bg-bg pt-3 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <button type="submit" disabled={busy || (!allowUnchanged && !dirty)} className="w-full rounded-md bg-text py-3.5 text-sm font-semibold text-bg disabled:opacity-60">
            {busy ? t('保存中…') : label}
          </button>
        </footer>
      </form>
    </div>
  )
}

const genderOptions = [
  { value: '', label: '请选择性别' },
  { value: 'male', label: '男' },
  { value: 'female', label: '女' },
  { value: 'other', label: '保密' },
] as const

const goalFields = [
  { id: 'goalSessions', label: '训练次数', max: 100 },
  { id: 'goalMinutes', label: '训练时长（分钟）', max: 10000 },
] as const

function EditDetails({ user: initial }: { user: Account }) {
  const [user, setUser] = useState(initial)
  const { t, i18n } = useTranslation()
  const { updateProfile } = useAuth()
  const toast = useToast()
  const fileRef = useRef<HTMLInputElement>(null)
  const [avatar, setAvatar] = useState(user.avatar ?? '')
  const [nickname, setNickname] = useState(user.nickname)
  const [gender, setGender] = useState<NonNullable<Account['gender']> | ''>(user.gender ?? '')
  const [birthDate, setBirthDate] = useState(user.birthDate ?? '')
  const [numbers, setNumbers] = useState(() => numberDraft(user))
  const [measurementRevision, setMeasurementRevision] = useState(0)
  const [preferences, setPreferences] = useState(user.sportPreferences ?? [])
  const [busy, setBusy] = useState(false)
  const [reading, setReading] = useState(false)
  const [error, setError] = useState<FieldError | null>(null)
  const today = new Intl.DateTimeFormat('sv-SE').format(new Date())
  const preferencesChanged = JSON.stringify(preferences) !== JSON.stringify(user.sportPreferences ?? [])
  const dirty = preferencesChanged || nickname !== user.nickname || avatar !== (user.avatar ?? '') || gender !== (user.gender ?? '')
    || birthDate !== (user.birthDate ?? '') || profileNumbers.some(({ id }) => numbers[id] !== String(user[id] ?? ''))

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const picker = event.currentTarget
    const file = picker.files?.[0]
    if (!file) return
    setReading(true)
    try {
      setAvatar(await fileToAvatar(file))
      setError(null)
    } catch (err) {
      setError({ message: err instanceof Error ? err.message : t('图片处理失败') })
    } finally {
      picker.value = ''
      setReading(false)
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || reading) return
    if (!dirty) { toast(t('资料没有修改')); return }
    const clear: NonNullable<ProfilePatch['clear']> = []
    const patch: ProfilePatch = { clear }
    const name = nickname.trim()
    if (name !== user.nickname) {
      if (!name || name.length > 20) return setError({ field: 'nickname', message: t('昵称长度为 1 至 20 位') })
      patch.nickname = name
    }
    if (avatar !== (user.avatar ?? '')) {
      if (avatar) patch.avatar = avatar
      else clear.push('avatar')
    }
    if (gender !== (user.gender ?? '')) {
      if (gender) patch.gender = gender
      else clear.push('gender')
    }
    if (birthDate !== (user.birthDate ?? '')) {
      if (!birthDate) clear.push('birthDate')
      else if (birthDate < '1900-01-01' || birthDate > today) {
        return setError({ field: 'birthDate', message: t('请填写有效的出生日期') })
      } else patch.birthDate = birthDate
    }
    if (preferencesChanged) patch.sportPreferences = preferences
    for (const { id, label, min, max, step } of profileNumbers) {
      const raw = numbers[id].trim().normalize('NFKC').replace(',', '.')
      if (raw === String(user[id] ?? '')) continue
      if (!raw) {
        clear.push(id)
        continue
      }
      const value = Number(raw)
      const exact = step === 1 ? Number.isInteger(value) : Number(value.toFixed(1)) === value
      if (!/^\d+(?:\.\d+)?$/.test(raw) || value < min || value > max || !exact) {
        return setError({ field: id, message: t(step === 1 ? '{{label}}需填写 {{min}}–{{max}} 范围内的整数'
          : '{{label}}需填写 {{min}}–{{max}} 范围内的数值，最多一位小数', { label: t(label), min, max }) })
      }
      if (value !== user[id]) patch[id] = value
    }
    setError(null)
    setBusy(true)
    try {
      const saved = await updateProfile(patch)
      setUser(saved)
      setMeasurementRevision(previous => previous + 1)
      setNickname(saved.nickname)
      setAvatar(saved.avatar ?? '')
      setGender(saved.gender ?? '')
      setBirthDate(saved.birthDate ?? '')
      setNumbers(numberDraft(saved))
      setPreferences(saved.sportPreferences ?? [])
      toast(t('资料已保存'))
    } catch (err) {
      setError({ message: err instanceof Error ? err.message : t('保存失败，请重试') })
    } finally {
      setBusy(false)
    }
  }

  function numberField({ id, label, step, example }: typeof profileNumbers[number]) {
    return <ProfileField key={id} label={t(label)} value={numbers[id]}
      error={error?.field === id ? error.message : undefined} onApply={value => {
        setNumbers(previous => ({ ...previous, [id]: value }))
        setError(null)
      }} render={(value, change) => <input aria-label={t(label)} type="text" inputMode={step === 1 ? 'numeric' : 'decimal'}
        value={value} onChange={event => change(event.target.value)} className={profileInputClass}
        placeholder={t('如 {{example}}', { example: example.toLocaleString(i18n.language, { useGrouping: false }) })} />} />
  }

  return (
    <ProfileForm title={t('编辑资料')} description={t('身体资料选填，用于完善个人档案。')} label={t('保存资料')}
      dirty={dirty} allowUnchanged busy={busy || reading} error={error} onSubmit={save}>
      <section className="px-1">
        <div className="mb-5 flex flex-col items-center gap-3 py-4 text-center">
          <button type="button" aria-label={t('更换头像')} onClick={() => fileRef.current?.click()}
            className="relative rounded-full focus-visible:outline-text-sub">
            <Avatar user={{ ...user, avatar }} size={104} />
            <span className="absolute bottom-0 end-0 grid size-7 place-items-center rounded-full border-2 border-bg bg-text text-bg"><Camera size={14} /></span>
          </button>
          <input ref={fileRef} type="file" accept="image/*" onChange={handleFile} className="hidden" />
        </div>
        <div className="rounded-xl border border-border bg-surface px-4">
          <ProfileField label={t('昵称')} value={nickname} onApply={v => { setNickname(v); setError(null) }}
            error={error?.field === 'nickname' ? error.message : undefined}
            render={(v, change) => <input aria-label={t('昵称')} type="text" autoComplete="nickname" maxLength={20} value={v}
              onChange={e => change(e.target.value)} className={profileInputClass} />} />
          <ProfileField label={t('性别')} value={gender} display={gender ? t(genderOptions.find(o => o.value === gender)!.label) : ''}
            onApply={v => setGender(v as typeof gender)} render={(v, change) => <div className="grid gap-2">
              {genderOptions.map(option => <button key={option.value} type="button" aria-pressed={v === option.value}
                className="flex min-h-11 items-center justify-between rounded-lg px-3 text-start aria-pressed:bg-surface-2 aria-pressed:font-semibold"
                onClick={() => change(option.value)}>{t(option.label)}{v === option.value && <Check size={18} aria-hidden="true" />}</button>)}
            </div>} />
          <ProfileField label={t('生日')} value={birthDate} error={error?.field === 'birthDate' ? error.message : undefined}
            onApply={date => {
              setBirthDate(date)
              setError(null)
            }} render={(v, change) => <BirthdayPicker value={v} today={today} onChange={change} />} />
          {bodyNumbers.map(numberField)}
          {isCloudAccount() && <BodyComposition key={measurementRevision} userId={user.id} />}
        </div>
      </section>
      <section className="px-1">
        <h2 className="mb-2 text-sm font-semibold">{t('运动习惯')}</h2>
        <div className="rounded-xl border border-border bg-surface px-4">
          {habitNumbers.map(numberField)}
          <div className="py-4"><SportPreferences value={preferences} onChange={setPreferences} /></div>
        </div>
      </section>
    </ProfileForm>
  )
}

function EditGoals({ user }: { user: Account }) {
  const { t } = useTranslation()
  const { updateProfile } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const [draft, setDraft] = useState({
    goalSessions: String(user.goalSessions || ''),
    goalMinutes: String(user.goalMinutes || ''),
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<FieldError | null>(null)
  const dirty = goalFields.some(({ id }) => draft[id] !== String(user[id] || ''))

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !dirty) return
    const patch: ProfilePatch = {}
    for (const { id, label, max } of goalFields) {
      const value = Number(draft[id].trim())
      if (value === (user[id] ?? 0)) continue
      if (!Number.isInteger(value) || value < 0 || value > max) {
        return setError({ field: id, message: t('{{label}}需填写 0–{{max}} 范围内的整数', { label: t(label), max }) })
      }
      patch[id] = value
    }
    setError(null)
    setBusy(true)
    try {
      if (Object.keys(patch).length) await updateProfile(patch)
      toast(t('目标已保存'))
      navigate('/profile', { replace: true })
    } catch (err) {
      setError({ message: err instanceof Error ? err.message : t('保存失败，请重试') })
    } finally {
      setBusy(false)
    }
  }

  return (
    <ProfileForm title={t('每周训练目标')} description={t('留空或填 0 表示暂不设目标')} label={t('保存目标')}
      dirty={dirty} busy={busy} error={error} onSubmit={save}>
      {goalFields.map(({ id, label }) => (
        <label key={id} className="block">
          <span className="text-[13px] text-text-sub">{t(label)}</span>
          <input id={id} value={draft[id]} onChange={(event) => setDraft({ ...draft, [id]: event.target.value })}
            inputMode="numeric" className={inputClass}
            aria-invalid={error?.field === id} aria-describedby={error?.field === id ? 'profile-form-error' : undefined} />
        </label>
      ))}
    </ProfileForm>
  )
}

function CloudDetails({ id }: { id: string }) {
  const { refreshProfile } = useAuth()
  const { t } = useTranslation()
  const [account, setAccount] = useState<Account>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setFailed(false)
    refreshProfile(id, controller.signal)
      .then(fresh => { if (!controller.signal.aborted) setAccount(fresh) })
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [id, refreshProfile, attempt])
  if (account) return <EditDetails user={account} />
  return <div className="px-5 pt-5">
    <PageHeader title="编辑资料" />
    {failed ? <div role="alert"><p>{t('资料加载失败')}</p>
      <button type="button" className="mt-3 min-h-11 underline" onClick={() => setAttempt(n => n + 1)}>{t('重试')}</button>
    </div> : <AppLoading />}
  </div>
}

export default function EditProfile({ goals = false }: { goals?: boolean }) {
  const { user } = useAuth()
  if (!user) return null
  if (!goals && isCloudAccount()) return <CloudDetails id={user.id} key={user.id} />
  return goals ? <EditGoals user={user} key={user.id} /> : <EditDetails user={user} key={user.id} />
}
