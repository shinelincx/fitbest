import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { request } from '../api/client'

const measuredFields = [
  { id: 'fatPercentage', label: '体脂率', unit: '%' },
  { id: 'muscleKg', label: '肌肉量', unit: 'kg' },
] as const
type Measurements = Record<typeof measuredFields[number]['id'], number | null>

export function BodyComposition({ userId }: { userId: string }) {
  const { t } = useTranslation()
  const [metrics, setMetrics] = useState<Measurements>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const abort = new AbortController()
    request<Measurements>('/me/body-summary', { userId, signal: abort.signal })
      .then(values => { if (!abort.signal.aborted) setMetrics(values) })
      .catch(() => { if (!abort.signal.aborted) setFailed(true) })
    return () => abort.abort()
  }, [userId, attempt])

  if (failed) return <p role="alert" className="py-3 text-sm">{t('身体摘要读取失败')}{' '}
    <button type="button" className="underline" onClick={() => {
      setFailed(false)
      setAttempt(n => n + 1)
    }}>{t('重试')}</button>
  </p>
  if (!metrics) return <p role="status" className="py-3 text-sm text-text-sub">{t('读取中…')}</p>
  return <dl className="divide-y divide-border">{measuredFields.map(({ id, label, unit }) =>
    <div key={id} className="flex min-h-16 items-center justify-between gap-4 py-2">
      <dt id={id} className="text-sm font-medium">{t(label)}</dt>
      <dd aria-labelledby={id} className="text-text-sub tabular-nums">
        {metrics[id] == null ? t('未测量') : metrics[id] + ' ' + unit}
      </dd>
    </div>)}</dl>
}

const sports = ['跑步', '骑行', '游泳', '力量训练', '团课', '瑜伽', '球类运动', '其他']

export function SportPreferences({ value, onChange }: { value: string[]; onChange: (next: string[]) => void }) {
  const { t } = useTranslation()
  return <fieldset className="col-span-2">
    <legend className="mb-2 text-sm">{t('运动偏好（可多选）')}</legend>
    <div className="grid grid-cols-2 gap-2">{[...new Set([...sports, ...value])].map(sport =>
      <label key={sport} className="flex min-h-11 items-center gap-2 rounded-md border border-border px-3">
        <input type="checkbox" checked={value.includes(sport)} onChange={event => onChange(
          event.target.checked ? [...value, sport] : value.filter(item => item !== sport))} />
        {t(sport)}
      </label>)}</div>
  </fieldset>
}
