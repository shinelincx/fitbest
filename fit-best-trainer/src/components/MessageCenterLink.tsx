import { useTranslation } from 'react-i18next'
import { messageEndpoint, useMessageRequest } from '../hooks/useMessageRequest'
import { useAuth } from '../context/AuthContext'
import { hasAccessFor } from '../api/client'
import { Link } from 'react-router-dom'
import { Bell } from 'lucide-react'

export default function MessageCenterLink({ entry }: { entry: 'home' | 'profile' }) {
  const { t } = useTranslation()
  const { user, sessionExpired } = useAuth()
  const { data: messages } = useMessageRequest<{ unreadCount: number }>(
    `${messageEndpoint}/unread-count`, user && !sessionExpired && hasAccessFor(user.id) ? user.id : undefined, true,
  )
  const unread = messages?.unreadCount ?? 0
  return (
    <Link to="/profile/messages" state={{ messageEntry: entry }}
      aria-label={unread ? `${t('消息中心')} · ${t('{{count}} 条未读消息', { count: unread })}` : t('消息中心')}
      className="relative flex h-11 w-11 items-center justify-center rounded-full border border-border bg-surface text-text">
      <Bell size={18} aria-hidden="true" />
      {unread > 0 && <span aria-hidden="true"
        className="absolute -right-1 -top-1 rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
        {unread > 99 ? '99+' : unread}
      </span>}
    </Link>
  )
}
