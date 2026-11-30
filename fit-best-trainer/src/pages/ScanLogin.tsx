import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { hasAccessFor } from '../api/client'
import DeviceLoginDialog, { parseDeviceLoginQr } from '../components/DeviceLoginDialog'
import ScanSheet from '../components/ScanSheet'
import { useAuth } from '../context/AuthContext'
import AuthPage from './Auth'

type HostResult =
  | { type: 'fitbest.login.succeeded'; user: { id: string; nickname: string } }
  | { type: 'fitbest.device-login.authorized'; user: { id: string; nickname: string }; scanId: string }

function notifyHost(result: HostResult) {
  const host = (window as Window & { FitBestLogin?: { postMessage(message: string): void } }).FitBestLogin
  try {
    host?.postMessage(JSON.stringify({ version: 1, ...result }))
  } catch {
    // The page also works in a normal browser without an Android host.
  }
}

export default function ScanLogin() {
  const { t } = useTranslation()
  const { user, authPending } = useAuth()
  const [scanning, setScanning] = useState(false)
  const [scanId, setScanId] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const notifiedUser = useRef<string | null>(null)
  const account = !authPending && user && hasAccessFor(user.id) ? user : null

  useEffect(() => {
    if (!account) {
      notifiedUser.current = null
      return
    }
    if (notifiedUser.current === account.id) return
    notifiedUser.current = account.id
    notifyHost({ type: 'fitbest.login.succeeded', user: { id: account.id, nickname: account.nickname } })
  }, [account])

  if (authPending) return <p role="status" className="p-5">{t('正在恢复登录…')}</p>
  if (!account) return <AuthPage mode="login" scanLogin />

  return (
    <section className="mx-auto max-w-sm space-y-4 p-5">
      <h1 className="text-xl font-semibold">{t('设备扫码登录')}</h1>
      <p className="text-sm text-text-sub">{account.nickname}</p>
      <p className="text-sm">{t('请扫描设备屏幕上的登录二维码')}</p>
      <button type="button" className="min-h-11 rounded-md bg-text px-5 text-bg"
        onClick={() => { setMessage(''); setScanning(true) }}>{t('扫码')}</button>
      {message && <p role="status" className="text-sm">{message}</p>}
      {scanning && <ScanSheet loginOnly onClose={() => setScanning(false)} onScanned={(raw) => {
        setScanning(false)
        const parsed = parseDeviceLoginQr(raw)
        if (parsed?.scanId) setScanId(parsed.scanId)
        else setMessage(t('无法识别的登录二维码'))
      }} />}
      {scanId && <DeviceLoginDialog scanId={scanId} userId={account.id}
        onClose={() => setScanId(null)}
        onSignIn={() => setScanId(null)}
        onConfirmed={() => {
          notifyHost({ type: 'fitbest.device-login.authorized', user: { id: account.id, nickname: account.nickname }, scanId })
          setScanId(null)
          setMessage(t('已授权设备登录'))
        }} />}
    </section>
  )
}
