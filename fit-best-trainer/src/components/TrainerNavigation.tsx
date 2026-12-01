import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router-dom'
import { Activity, BarChart3, CalendarDays, Dumbbell, Home, Radar, User } from 'lucide-react'
import './TrainerNavigation.css'

const hd = import.meta.env.VITE_BUILD === 'hd'
type OpenFitSection = 'plan' | 'records' | 'profile'

const items = [
  { key: 'home', label: '首页', path: '/', icon: Home },
  { key: 'plan', label: '计划', path: '/plan', icon: CalendarDays },
  { key: 'discover', label: '搜索设备', path: '/discover', icon: Radar, wide: true },
  { key: 'machines', label: '智能器械', path: '/machines', icon: Dumbbell, wide: true },
  { key: 'strength', label: '力量训练', path: '/strength', icon: Activity, wide: true },
  { key: 'records', label: hd ? '训练记录' : '记录', path: '/records', icon: BarChart3 },
  { key: 'profile', label: '我的', path: '/profile', icon: User },
] as const

export default function TrainerNavigation({ openFitSection }: { openFitSection?: OpenFitSection }) {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  return (
    <nav aria-label={t('主导航')} className={hd ? 'trainer-navigation trainer-navigation--hd pb-[env(safe-area-inset-bottom)]' : 'trainer-navigation pb-[env(safe-area-inset-bottom)]'}>
      <div className="trainer-navigation__items">
        {items.map(item => {
          const wide = 'wide' in item
          if (wide && !hd) return null
          const Icon = item.icon
          const active = openFitSection
            ? item.key === openFitSection
            : pathname === item.path || (item.path !== '/' && pathname.startsWith(item.path + '/'))
          const className = 'trainer-navigation__item' + (wide ? ' trainer-navigation__item--wide' : '')
          const content = <><Icon aria-hidden="true" strokeWidth={active ? 2.3 : 1.8} /><span>{t(item.label)}</span></>
          if (item.key === 'plan' && !openFitSection) {
            return <a key={item.key} href="./openfit.html#/plan" className={className}>{content}</a>
          }
          if (openFitSection && item.key !== 'plan') {
            return <a key={item.key} href={'./index.html#' + item.path} className={className} aria-current={active ? 'page' : undefined}>{content}</a>
          }
          return <Link key={item.key} to={item.path} className={className} aria-current={active ? 'page' : undefined}>{content}</Link>
        })}
      </div>
    </nav>
  )
}
