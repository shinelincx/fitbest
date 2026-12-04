import { ClipboardList } from 'lucide-react'
import { useTranslation } from 'react-i18next'

export default function EmptyRecords() {
  const { t } = useTranslation()
  return <div className="flex flex-col items-center gap-3 rounded-lg border border-border bg-surface px-5 py-8 text-center">
    <span className="grid size-12 place-items-center rounded-full bg-surface-2 text-text-sub">
      <ClipboardList size={22} aria-hidden="true" />
    </span>
    <p className="text-sm font-medium text-text-sub">{t('暂无记录')}</p>
  </div>
}
