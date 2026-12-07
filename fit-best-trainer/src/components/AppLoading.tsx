import { useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { isNative } from '../platform/runtime'

export default function AppLoading({ className }: { className?: string }) {
  const { t } = useTranslation()
  if (!isNative) return <p role="status" className={className}>{t('加载中…')}</p>

  return <NativeLoading label={t('加载中…')} />
}

function NativeLoading({ label }: { label: string }) {
  const container = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const box = container.current
    const group = content.current
    const page = box?.closest('[data-page-scroll]')
    if (!box || !group || !page) return
    const nav = page.parentElement?.querySelector('.trainer-navigation')
    const header = page.querySelector('header')
    function align() {
      if (!box || !group || !page) return
      const bounds = page.getBoundingClientRect()
      const bottom = Math.min(bounds.bottom, nav?.getBoundingClientRect().top ?? innerHeight, innerHeight)
      const top = Math.max(bounds.top, header?.getBoundingClientRect().bottom ?? bounds.top, 0)
      const center = (top + bottom) / 2
      const padding = center - box.getBoundingClientRect().top - group.offsetHeight / 2
      box.style.paddingTop = Math.max(0, padding) + 'px'
    }
    align()
    const observer = new ResizeObserver(align)
    for (const element of [page, group, header, nav]) if (element) observer.observe(element)
    return () => observer.disconnect()
  }, [])

  return (
    <div ref={container} role="status" className="col-span-full w-full pb-6 text-center text-sm font-medium text-text-sub">
      <div ref={content} className="flex flex-col items-center gap-2">
        <span aria-hidden="true" className="relative grid size-20 place-items-center">
          <span className="fitbest-loading-orbit absolute inset-0 rounded-full" />
          <img src="./logo.png" alt="" width={88} height={88} className="fitbest-loading-mark absolute size-[88px] max-w-none object-contain" />
        </span>
        <span>{label}</span>
      </div>
    </div>
  )
}