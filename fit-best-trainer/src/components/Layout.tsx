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
  const { pathname } = useLocation()
  const main = useRef<HTMLElement>(null)
  const { sessionExpired } = useAuth()
  const { update } = usePwa()

  useLayoutEffect(() => {
    main.current?.scrollTo({ top: 0 })
  }, [pathname])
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

      <main ref={main} className={`${mainPaddingCls} ${isProfileForm ? 'scroll-pb-24' : ''}`}>
        <div className={contentWrapCls}>
          {sessionExpired && !isAuth && !isTraining && !isShare && (
            <div role="status" className="mx-5 mt-3 rounded-md border border-border bg-surface px-3 py-2 text-[13px]">
              {t('登录已失效，本机记录和待同步训练已保留。')}{' '}
              <Link to="/login" state={{ returnTo: loginReturn(pathname) }} className="font-semibold underline">{t('重新登录')}</Link>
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
