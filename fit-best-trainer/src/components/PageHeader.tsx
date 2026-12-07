import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, ChevronDown } from 'lucide-react'
import { useNavigate } from 'react-router-dom'

export default function PageHeader({ title, desc, onBack, action, onTitleClick }: { title: string; onTitleClick?: () => void; desc?: string; action?: ReactNode; onBack?: () => void }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  return (
    <header className="mb-5 flex items-center gap-3">
      <button
        type="button"
        aria-label={t('返回')}
        onClick={onBack ?? (() => navigate(-1))}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-text"
      >
        <ArrowLeft size={17} />
      </button>
      <div className="min-w-0">
        <h1 className="font-display text-xl font-bold leading-tight">{onTitleClick ? <button type="button" aria-haspopup="dialog" aria-label={t('切换门店') + ' · ' + title} onClick={onTitleClick} className="flex min-h-11 max-w-full items-center gap-1 text-start"><span className="truncate">{title}</span><ChevronDown size={17} className="shrink-0" /></button> : t(title)}</h1>
        {desc && <p className="mt-0.5 text-[13px] text-text-sub">{t(desc)}</p>}
      </div>
      {action && <div className="ml-auto shrink-0">{action}</div>}
    </header>
  )
}
