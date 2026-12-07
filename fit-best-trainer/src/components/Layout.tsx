import { useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, Outlet, useLocation } from 'react-router-dom'
import TrainerNavigation from './TrainerNavigation'
import { useAuth } from '../context/AuthContext'
import { loginReturn } from '../utils/loginReturn'
import { updateFitbest, usePwa } from '../platform/pwa'

// 是否 HD 平板版（由 .env.hd 的 VITE_BUILD=hd 决定）
const IS_HD = import.meta.env.VITE_BUILD === 'hd'

export default function Layout() {
  const { t } = useTranslation()
  const { pathname, search } = useLocation()
  const main = useRef<HTMLElement>(null)
  const profilePositions = useRef(new Map<string, number>())
  const { user, sessionExpired } = useAuth()
  const { update } = usePwa()
  const profileScrollKey = pathname === '/profile' ? 'fitbest:profile-scroll:' + (user?.id ?? 'signed-out') : null

  useLayoutEffect(() => {
    const scroller = main.current
    if (!scroller) return
    if (!profileScrollKey) {
      scroller.scrollTop = 0
      return
    }

    const positions = profilePositions.current
    let savedTop = positions.get(profileScrollKey) ?? 0
    try {
      const stored = Number(sessionStorage.getItem(profileScrollKey))
      if (!positions.has(profileScrollKey) && Number.isFinite(stored) && stored >= 0) savedTop = stored
    } catch { /* The in-memory position still works if storage is unavailable. */ }
    scroller.scrollTop = savedTop

    let observer: ResizeObserver | undefined
    const stopRestoring = () => {
      observer?.disconnect()
      observer = undefined
    }
    if (scroller.scrollTop < savedTop - 1 && scroller.firstElementChild) {
      observer = new ResizeObserver(() => {
        scroller.scrollTop = savedTop
        if (scroller.scrollTop >= savedTop - 1) stopRestoring()
      })
      observer.observe(scroller.firstElementChild)
    }

    const rememberPosition = () => {
      if (!observer) savedTop = scroller.scrollTop
    }
    const takeOver = () => {
      if (!observer) return
      stopRestoring()
      rememberPosition()
    }
    const persist = () => {
      positions.set(profileScrollKey, savedTop)
      try { sessionStorage.setItem(profileScrollKey, String(savedTop)) } catch { /* Optional across documents. */ }
    }
    // Read the position while this page is visible, before shorter routes can clamp it.
    scroller.addEventListener('scroll', rememberPosition, { passive: true })
    scroller.addEventListener('pointerdown', takeOver, { passive: true })
    scroller.addEventListener('wheel', takeOver, { passive: true })
    scroller.addEventListener('keydown', takeOver)
    window.addEventListener('pagehide', persist)
    return () => {
      stopRestoring()
      persist()
      scroller.removeEventListener('scroll', rememberPosition)
      scroller.removeEventListener('pointerdown', takeOver)
      scroller.removeEventListener('wheel', takeOver)
      scroller.removeEventListener('keydown', takeOver)
      window.removeEventListener('pagehide', persist)
    }
  }, [pathname, profileScrollKey])
  // 训练页全屏沉浸：隐藏所有导航
  const isTraining = pathname.startsWith('/train') || /^\/pin(\/|$)/.test(pathname)
  const isAuth = pathname.startsWith('/login') || pathname.startsWith('/register')
  const isShare = pathname.startsWith('/s/')
  const isProfileForm = pathname === '/profile/edit' || pathname === '/profile/goals'
  const hideNav = isTraining || isAuth || isShare || isProfileForm

  // 容器：HD 版全宽（根节点带 .hd，启用平板双栏样式）；手机版任何宽度都限宽 430px
  const containerCls = IS_HD
    ? 'hd relative z-10 mx-auto flex h-[100dvh] w-full flex-col bg-bg'
    : 'relative z-10 mx-auto flex h-[100dvh] w-full max-w-[430px] flex-col bg-bg'

  // 底部栏高度预留
  const bottomPad = hideNav ? 'pb-[calc(env(safe-area-inset-bottom)+12px)]' : IS_HD ? 'pb-[calc(env(safe-area-inset-bottom)+88px)]' : 'pb-[calc(env(safe-area-inset-bottom)+96px)]'

  const mainPaddingCls = `flex-1 overflow-y-auto ${bottomPad}`

  const contentWrapCls = IS_HD ? 'mx-auto w-full max-w-[1280px]' : 'w-full'

  return (
    <div className={containerCls}>
      {/* 手机版顶部安全区 */}
      {!IS_HD && <div className="h-[var(--safe-area-inset-top,env(safe-area-inset-top,0px))] shrink-0" />}

      <main ref={main} data-page-scroll className={`${mainPaddingCls} ${isProfileForm ? 'scroll-pb-24' : ''}`}>
        <div className={contentWrapCls}>
          {sessionExpired && !isAuth && !isTraining && !isShare && (
            <div role="status" className="mx-5 mt-3 rounded-md border border-border bg-surface px-3 py-2 text-[13px]">
              {t('登录已失效，本机记录和待同步训练已保留。')}{' '}
              <Link to="/login" state={{ returnTo: loginReturn(pathname, search) }} className="font-semibold underline">{t('重新登录')}</Link>
            </div>
          )}
          {update && (pathname === '/' || pathname === '/profile/settings') && (
            <div role="status" className="mx-5 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface px-3 py-2 text-[13px]">
              {t('Fitbest 有新版可用')}
              <button type="button" onClick={updateFitbest} className="min-h-9 rounded-md border border-border px-3 font-semibold">
                {t('更新并重新打开')}
              </button>
            </div>
          )}
          <Outlet />
        </div>
      </main>

      {!hideNav && <TrainerNavigation />}
    </div>
  )
}
