import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { LogOut } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useToast } from './Toast'

export default function LogoutSection() {
  const { t } = useTranslation()
  const { logout } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const [confirmLogout, setConfirmLogout] = useState(false)
  const [busy, setBusy] = useState(false)
  return (
      <section className="mb-5 overflow-hidden rounded-md border border-border bg-surface">
        {!confirmLogout ? (
          <button
            onClick={() => setConfirmLogout(true)}
            className="flex w-full items-center gap-2 px-4 py-3.5 text-left text-sm"
          >
            <LogOut size={15} className="text-text-sub" /> {t('退出登录')}
          </button>
        ) : (
          <div className="px-4 py-3.5">
            <p className="text-sm">{t('退出后将回到游客记录，确定退出？')}</p>
            <div className="mt-3 flex gap-2">
              <button disabled={busy} onClick={() => setConfirmLogout(false)} className="flex-1 rounded-md border border-border py-2.5 text-sm">
                {t('取消')}
              </button>
              <button
                disabled={busy} onClick={async () => {
                  setBusy(true)
                  try {
                    await logout()
                  } catch {
                    setBusy(false)
                    toast(t('操作失败，请重试'))
                    return
                  }
                  toast(t('已退出登录'))
                  navigate('/profile', { replace: true })
                }}
                className="flex-1 rounded-md bg-text py-2.5 text-sm font-semibold text-bg"
              >
                {t('确认退出')}
              </button>
            </div>
          </div>
        )}
      </section>
  )
}
