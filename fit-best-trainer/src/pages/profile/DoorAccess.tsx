import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import PageHeader from '../../components/PageHeader'
import { useAuth } from '../../context/AuthContext'
import { request } from '../../api/client'
import { isCloudAccount } from '../../utils/auth'

type Credential = { id: string; kind: 'face' | 'card'; state: string; card_hint: string | null }
type Grant = {
  id: string; gym_name: string; state: string; allowed: boolean
  expires_at: string | null; face_state: string | null; card_state: string | null
}
type Snapshot = { phoneReady: boolean; requests: Credential[]; grants: Grant[] }

const statusLabels: Record<string, string> = {
  pending: '待审核', approved: '审核已通过', rejected: '未通过', withdrawn: '已撤回',
  queued: '等待下发', syncing: '下发中', active: '已生效', partial: '部分凭证已生效',
  failed: '下发失败', revoking: '待撤销', revoked: '已撤销',
}
const qualityLabels: Record<string, string> = {
  NO_FACE: '请让面部完整进入画面', MULTIPLE_FACES: '请确保画面内只有一人',
  FACE_FRAMING: '请靠近相机并把面部放在画面中央', LIGHTING: '请调整光线，避免逆光或过亮',
  BLUR: '请保持手机稳定并重新对焦', POSE: '请正视相机，保持头部端正',
}
const button = 'min-h-11 rounded-md border border-border px-4 py-2 text-sm font-medium disabled:opacity-50'
const panel = 'space-y-3 rounded-lg border border-border bg-surface p-4'

export default function DoorAccess() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const userId = user?.id
  const [params] = useSearchParams()
  const reservationGym = params.get('gym')
  const reservationGymName = params.get('name')
  const [result, setResult] = useState<{ userId: string; data: Snapshot }>()
  const snapshot = result?.userId === userId ? result?.data : undefined
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [cardNo, setCardNo] = useState('')
  const [consent, setConsent] = useState(false)
  const [candidate, setCandidate] = useState<{ userId: string; photo: Blob }>()
  const checkedPhoto = candidate?.userId === userId ? candidate?.photo : undefined
  const [stream, setStream] = useState<MediaStream>()
  const [cameraBusy, setCameraBusy] = useState(false)
  const [cameraReady, setCameraReady] = useState(false)
  const mounted = useRef(false)
  const video = useRef<HTMLVideoElement>(null)

  const reload = useCallback(async (signal?: AbortSignal) => {
    if (!userId || !isCloudAccount()) return
    const data = await request<Snapshot>('/me/door-access' + (reservationGym ? '?gymId=' + encodeURIComponent(reservationGym) : ''), { userId, signal })
    if (!signal?.aborted) setResult({ userId, data })
  }, [userId, reservationGym])

  useEffect(() => {
    const controller = new AbortController()
    mounted.current = true
    reload(controller.signal).catch((err: Error) => {
      if (!controller.signal.aborted) setError(err.message)
    })
    return () => { mounted.current = false; controller.abort() }
  }, [reload])

  useEffect(() => {
    if (!stream) return
    if (video.current) video.current.srcObject = stream
    return () => stream.getTracks().forEach(track => track.stop())
  }, [stream])

  if (!user || !isCloudAccount()) return <Navigate to="/login" replace state={{ returnTo: '/profile/door-access' }} />

  async function action(run: () => Promise<unknown>) {
    setBusy(true)
    setError('')
    try {
      await run()
      await reload()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('操作失败'))
    } finally {
      setBusy(false)
    }
  }

  async function startCamera() {
    setError('')
    setCameraReady(false)
    setCameraBusy(true)
    try {
      const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false })
      if (mounted.current) setStream(media)
      else media.getTracks().forEach(track => track.stop())
    } catch {
      setError(t('无法打开摄像头，请检查相机权限。也可仅申请刷卡通行。'))
    } finally {
      setCameraBusy(false)
    }
  }

  function capture() {
    const image = video.current
    if (!image?.videoWidth || !image.videoHeight) return
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 1000 / Math.max(image.videoWidth, image.videoHeight))
    canvas.width = Math.round(image.videoWidth * scale)
    canvas.height = Math.round(image.videoHeight * scale)
    canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height)
    setStream(undefined)
    canvas.toBlob(photo => {
      if (!photo) { setError(t('无法拍摄照片')); return }
      const body = new FormData()
      body.set('photo', photo, 'face.jpg')
      void action(async () => {
        const check = await request<{ passed: boolean; reasons: string[] }>('/me/door-access/face-quality', { method: 'POST', userId, body })
        if (!check.passed) throw new Error(check.reasons.map(reason => t(qualityLabels[reason] || '请重新拍摄人脸照片')).join('。'))
        if (userId) setCandidate({ userId, photo })
      })
    }, 'image/jpeg', 0.9)
  }

  function submitFace() {
    if (!checkedPhoto || !consent) return
    const body = new FormData()
    body.set('kind', 'face')
    body.set('consent', 'true')
    body.set('photo', checkedPhoto, 'face.jpg')
    void action(async () => {
      if (reservationGym) body.set('gymId', reservationGym)
      await request('/me/door-access/requests', { method: 'POST', userId, body })
      setCandidate(undefined)
    })
  }

  function submitCard(event: FormEvent) {
    event.preventDefault()
    const body = new FormData()
    body.set('kind', 'card')
    body.set('cardNo', cardNo.trim())
    void action(async () => {
      if (reservationGym) body.set('gymId', reservationGym)
      await request('/me/door-access/requests', { method: 'POST', userId, body })
      setCardNo('')
    })
  }

  const requests = snapshot?.requests ?? []
  const facePending = requests.some(item => item.kind === 'face' && item.state === 'pending')
  const cardPending = requests.some(item => item.kind === 'card' && item.state === 'pending')

  return (
    <main className="mx-auto max-w-xl space-y-4 px-4 py-5">
      <PageHeader title="门店门禁" />
      {reservationGym && <div className={panel}>
        <p className="text-sm">{t('为门店预约开通门禁')} · {reservationGymName}</p>
        <Link className={button} to={'/profile/store-reservations?gym=' + reservationGym}>{t('返回门店预约')}</Link>
      </div>}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {!snapshot && !error && <p role="status">{t('加载中…')}</p>}
      {snapshot && !snapshot.phoneReady && (
        <p className={panel}>{t('开通门禁前请先绑定已验证的 11 位手机号。')}{' '}
          <Link className="underline" to="/profile/identities">{t('绑定手机号')}</Link>
        </p>
      )}
      {snapshot?.phoneReady && <>
        <section className={panel} aria-labelledby="door-card-heading">
          <h2 id="door-card-heading" className="font-semibold">{t('门禁卡')}</h2>
          <form onSubmit={submitCard} className="space-y-3">
            <label className="block text-sm" htmlFor="door-card-number">{t('卡号')}</label>
            <input id="door-card-number" autoComplete="off" required pattern="[A-Za-z0-9]{1,20}" maxLength={20}
              className="min-h-11 w-full rounded-md border border-border bg-surface px-3" value={cardNo}
              onChange={event => setCardNo(event.target.value)} disabled={busy || cardPending} />
            <button type="submit" className={button} disabled={busy || cardPending}>
              {t(cardPending ? '卡号待审核' : '提交卡号')}
            </button>
          </form>
        </section>
        <section className={panel} aria-labelledby="door-face-heading">
          <h2 id="door-face-heading" className="font-semibold">{t('人脸通行')}</h2>
          <p className="text-sm text-text-sub">{t('照片仅用于门禁审核及海康互联设备下发，Fitbest 最多暂存七天，你可以在此撤回。你也可以只使用门禁卡。')}</p>
          {!facePending && <>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={consent} disabled={Boolean(stream)}
                onChange={event => { setConsent(event.target.checked); setCandidate(undefined) }} />
              {t('我单独同意 Fitbest 为门店通行处理本人人脸照片并向海康互联传输。')}
            </label>
            {stream ? <>
              <video ref={video} autoPlay muted playsInline className="max-h-72 w-full rounded-md bg-black"
                onLoadedData={() => setCameraReady(true)} aria-label={t('实时相机预览')} />
              <div className="flex gap-2">
                <button className={button} onClick={capture} disabled={!cameraReady || busy}>{t('拍摄并检查')}</button>
                <button className={button} onClick={() => setStream(undefined)}>{t('关闭相机')}</button>
              </div>
            </> : checkedPhoto ? <>
              <p role="status" className="text-sm">{t('照片质量检查通过')}</p>
              <div className="flex gap-2">
                <button className={button} disabled={busy} onClick={submitFace}>{t('提交人脸申请')}</button>
                <button className={button} disabled={busy || cameraBusy} onClick={() => {
                  setCandidate(undefined)
                  void startCamera()
                }}>{t('重新拍摄')}</button>
              </div>
            </> : <button className={button} onClick={() => void startCamera()} disabled={!consent || busy || cameraBusy}>
              {t('打开相机')}
            </button>}
          </>}
          {requests.some(item => item.kind === 'face' && item.state === 'approved') && (
            <button className={button} disabled={busy} onClick={() => {
              if (window.confirm(t('删除人脸并撤销各门店的人脸通行？'))) {
                void action(() => request('/me/door-access/face', { method: 'DELETE', userId }))
              }
            }}>{t('删除人脸')}</button>
          )}
        </section>
      </>}
      {snapshot && <section className={panel} aria-label={t('申请记录')}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">{t('申请与通行状态')}</h2>
          <button className={button} disabled={busy} onClick={() => void action(() => Promise.resolve())}>{t('刷新')}</button>
        </div>
        {!requests.length && !snapshot.grants.length && <p className="text-sm text-text-sub">{t('暂无申请')}</p>}
        {requests.map(item => <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-2 text-sm" key={item.id}>
          <span>{t(item.kind === 'face' ? '人脸' : '门禁卡')} {item.card_hint} · {t(statusLabels[item.state] || item.state)}</span>
          {item.state === 'pending' && <button className={button} disabled={busy} onClick={() =>
            void action(() => request(`/me/door-access/requests/${item.id}`, { method: 'DELETE', userId }))
          }>{t('撤回')}</button>}
        </div>)}
        {snapshot.grants.map(grant => <div key={grant.id} className="border-t border-border pt-3 text-sm">
          <p className="font-medium">{grant.gym_name} · {t(statusLabels[grant.state] || grant.state)}</p>
          {grant.allowed && <p className="mt-1 text-text-sub">
            {grant.face_state && `${t('人脸')} ${t(statusLabels[grant.face_state] || grant.face_state)} `}
            {grant.card_state && `${t('门禁卡')} ${t(statusLabels[grant.card_state] || grant.card_state)}`}
          </p>}
          {grant.expires_at && <p className="text-text-sub">{t('截止')} {new Date(grant.expires_at).toLocaleString()}</p>}
        </div>)}
      </section>}
    </main>
  )
}
