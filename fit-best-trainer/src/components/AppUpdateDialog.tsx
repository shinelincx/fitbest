import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AppUpdate } from '../platform/appUpdates'
import { useNativeBack } from '../platform/NativeRuntime'
import { openExternal } from '../platform/runtime'

export default function AppUpdateDialog({ update, onDismiss }: {
  update: AppUpdate
  onDismiss: (remember: boolean) => void
}) {
  const { t, i18n } = useTranslation()
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const [opening, setOpening] = useState(false)
  const [failed, setFailed] = useState(false)
  const notes = update.notes[i18n.language] || update.notes['zh-CN']

  function dismiss() {
    if (!opening) onDismiss(true)
  }

  useNativeBack(true, dismiss)

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])

  async function download() {
    setOpening(true)
    setFailed(false)
    try {
      await openExternal(update.downloadUrl)
      onDismiss(false)
    } catch {
      setFailed(true)
    } finally {
      setOpening(false)
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby={title} onCancel={event => { event.preventDefault(); dismiss() }}
      className="fixed inset-x-0 bottom-0 mx-auto mb-0 mt-auto w-full max-w-md rounded-t-2xl bg-bg p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-text backdrop:bg-black/60">
      <h2 id={title} className="font-display text-xl font-bold">{t('发现新版本')}</h2>
      <p className="mt-1 text-sm text-text-sub">{t('版本 {{version}}', { version: update.versionName })}</p>
      <h3 className="mb-2 mt-5 text-sm font-semibold">{t('更新说明')}</h3>
      <p className="max-h-[40dvh] overflow-y-auto whitespace-pre-wrap break-words rounded-md bg-surface p-3 text-sm leading-relaxed">
        {notes}
      </p>
      {failed && <p role="alert" className="mt-3 text-sm text-danger">{t('无法打开下载地址，请重试。')}</p>}
      <div className="mt-5 flex gap-2">
        <button type="button" disabled={opening} onClick={dismiss}
          className="min-h-11 flex-1 rounded-md border border-border px-3 text-sm font-semibold disabled:opacity-50">
          {t('稍后')}
        </button>
        <button type="button" disabled={opening} aria-busy={opening || undefined} onClick={() => void download()}
          className="min-h-11 flex-1 rounded-md bg-text px-3 text-sm font-semibold text-bg disabled:opacity-50">
          {t('立即更新')}
        </button>
      </div>
    </dialog>
  )
}
