import { useNativeBack } from '../../platform/NativeRuntime'
import { X, CircleAlert, Trash2, Camera, Clock, CreditCard, ScanFace, ClipboardList, ChevronRight, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom'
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
const primaryButton = 'min-h-11 flex-1 rounded-md bg-text px-4 py-2 text-sm font-semibold text-bg disabled:opacity-40'
const facePrimaryButton = 'min-h-11 flex-1 rounded-md bg-text px-4 py-2 text-base font-semibold leading-6 text-bg disabled:opacity-40'
const faceSecondaryButton = 'min-h-11 rounded-md border border-border px-4 py-2 text-[0.9375rem] font-medium leading-6 disabled:opacity-50'
const panel = 'space-y-3 rounded-lg border border-border bg-surface p-4'
const heading = 'flex items-center gap-2 font-display text-base font-bold'

const cardNumberPattern = /^(?!0+$)[0-9]{1,20}$/
const cardNumberHint = '请输入门禁设备显示的完整数字卡号，最多 20 位，不能全为 0。'

const menu = [
  { path: 'card', title: '门禁卡', icon: CreditCard },
  { path: 'face', title: '人脸通行', icon: ScanFace },
  { path: 'status', title: '申请与通行状态', icon: ClipboardList },
] as const

export default function DoorAccess() {
  const { section } = useParams()
  const [query] = useSearchParams()
  const { t } = useTranslation()
  if (section) {
    const item = menu.find(item => item.path === section)
    return item ? <DoorAccessDetail key={section} item={item} /> : <Navigate replace to="/profile/door-access" />
  }
  if (!isCloudAccount()) return <Navigate replace to="/login" state={{ returnTo: '/profile/door-access' }} />
  return <main className="mx-auto max-w-xl px-5 pt-5 pb-6">
    <PageHeader title="门店门禁" />
    <nav aria-label={t('门店门禁')} className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
      {menu.map(({ path, title, icon: Icon }) => <Link key={path} to={{ pathname: path, search: query.toString() }} className="flex min-h-14 items-center gap-3 px-4 py-3 active:bg-surface-2">
        <Icon size={18} className="text-primary" aria-hidden="true" />
        <span className="flex-1 text-sm font-semibold">{t(title)}</span>
        <ChevronRight size={16} className="text-text-sub" aria-hidden="true" />
      </Link>)}
    </nav>
  </main>
}

function DoorAccessDetail({ item }: { item: typeof menu[number] }) {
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
  const [captured, setCaptured] = useState<Blob>()
  const [checking, setChecking] = useState(false)
  const [open, setOpen] = useState(false)
  const session = useRef(0)
  const cameraDialog = useRef<HTMLDialogElement>(null)
  const checkedPhoto = candidate?.userId === userId ? candidate?.photo : undefined
  const [photoUrl, setPhotoUrl] = useState('')
  useEffect(() => {
    if (!captured) { setPhotoUrl(''); return }
    const url = URL.createObjectURL(captured)
    setPhotoUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [captured])
  const [stream, setStream] = useState<MediaStream>()
  const [cameraBusy, setCameraBusy] = useState(false)
  const [mirrorPreview, setMirrorPreview] = useState(true)
  const [frameRatio, setFrameRatio] = useState(7 / 8)
  const [cameraReady, setCameraReady] = useState(false)
  const infoDialog = useRef<HTMLDialogElement>(null)
  const deleteDialog = useRef<HTMLDialogElement>(null)
  const mounted = useRef(false)
  const video = useRef<HTMLVideoElement>(null)

  const canCapture = item.path === 'face' && snapshot?.phoneReady &&
    !snapshot.requests.some(entry => entry.kind === 'face' && entry.state === 'pending')
  useEffect(() => {
    const dialog = infoDialog.current
    if (!canCapture || !dialog || !userId) return
    const key = 'fitbest:face-info-seen:' + userId
    try { if (localStorage.getItem(key)) return } catch { /* Storage is optional. */ }
    if (!dialog.open) dialog.showModal()
    try { localStorage.setItem(key, '1') } catch { /* Manual help remains available. */ }
  }, [canCapture, userId])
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

  function closeCamera() {
    setChecking(false)
    session.current++
    cameraDialog.current?.close()
    setOpen(false)
    setStream(undefined)
    setCaptured(undefined)
    setCandidate(undefined)
    setCameraBusy(false)
    setError('')
  }
  useNativeBack(open, closeCamera)

  if (!user || !isCloudAccount()) return <Navigate to="/login" replace state={{ returnTo: '/profile/door-access/' + item.path }} />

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
    const attempt = ++session.current
    if (!cameraDialog.current?.open) cameraDialog.current?.showModal()
    setOpen(true)
    setCaptured(undefined)
    setCandidate(undefined)
    setError('')
    setCameraReady(false)
    setCameraBusy(true)
    try {
      const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', aspectRatio: { ideal: 3 / 4 }, width: { ideal: 720 }, height: { ideal: 960 } }, audio: false })
      if (mounted.current && attempt === session.current) setStream(media)
      else media.getTracks().forEach(track => track.stop())
    } catch {
      if (attempt === session.current) setError(t('无法打开摄像头，请检查相机权限。也可仅申请刷卡通行。'))
    } finally {
      if (attempt === session.current) setCameraBusy(false)
    }
  }

  function capture() {
    const image = video.current
    if (!image?.videoWidth || !image.videoHeight) return
    const canvas = document.createElement('canvas')
    const actualRatio = image.videoWidth / image.videoHeight
    const captureRatio = actualRatio >= 1 ? 7 / 8 : actualRatio
    setFrameRatio(captureRatio)
    const width = Math.min(image.videoWidth, image.videoHeight * captureRatio)
    const height = Math.min(image.videoHeight, width / captureRatio)
    const scale = Math.min(1, 1000 / height)
    canvas.width = Math.round(width * scale)
    canvas.height = Math.round(height * scale)
    console.info('[FitBest face capture]', JSON.stringify({ source: [image.videoWidth, image.videoHeight], crop: [Math.round(width), Math.round(height)], output: [canvas.width, canvas.height] }))
    canvas.getContext('2d')?.drawImage(image, (image.videoWidth - width) / 2, (image.videoHeight - height) / 2,
      width, height, 0, 0, canvas.width, canvas.height)
    cameraDialog.current?.close()
    setOpen(false)
    setChecking(true)
    setStream(undefined)
    const attempt = session.current
    canvas.toBlob(async photo => {
      if (!mounted.current || attempt !== session.current) return
      if (!photo) { setChecking(false); setError(t('无法拍摄照片')); return }
      const controller = new AbortController()
      const timeout = window.setTimeout(() => controller.abort(), 20000)
      const body = new FormData()
      body.set('photo', photo, 'face.jpg')
      try {
        const check = await request<{ passed: boolean; reasons: string[] }>('/me/door-access/face-quality', { method: 'POST', userId, body, signal: controller.signal })
        if (!mounted.current || attempt !== session.current) return
        if (!check.passed) throw new Error(check.reasons.map(reason => t(qualityLabels[reason] || '请重新拍摄人脸照片')).join('。'))
        setCaptured(photo)
        if (userId) setCandidate({ userId, photo })
      } catch (err) {
        if (attempt === session.current && mounted.current) setError(controller.signal.aborted ? t('照片检查超时，请重新拍摄') : err instanceof Error && err.message ? err.message : t('请重新拍摄人脸照片'))
      } finally {
        window.clearTimeout(timeout)
        if (attempt === session.current && mounted.current) setChecking(false)
      }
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
      closeCamera()
    })
  }

  function submitCard(event: FormEvent) {
    event.preventDefault()
    if (!cardNumberPattern.test(cardNo)) return
    const body = new FormData()
    body.set('kind', 'card')
    body.set('cardNo', cardNo)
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
    <main className="mx-auto max-w-xl space-y-4 px-5 pt-5 pb-6">
      <PageHeader title={item.title} />
      {reservationGym && <div className={panel}>
        <p className="text-sm">{t('为门店预约开通门禁')} · {reservationGymName}</p>
        <Link className={button} to={'/profile/store-reservations?gym=' + reservationGym}>{t('返回门店预约')}</Link>
      </div>}
      {error && <p role="alert" className="rounded-md border border-danger/30 bg-surface p-3 text-sm text-danger">{error}</p>}
      {!snapshot && !error && <p role="status" className="rounded-lg border border-border bg-surface p-4 text-sm leading-relaxed text-text-sub">{t('加载中…')}</p>}
      {item.path !== 'status' && snapshot && !snapshot.phoneReady && (
        <p className={panel}>{t('开通门禁前请先绑定已验证的 11 位手机号。')}{' '}
          <Link className="font-semibold text-primary underline" to="/profile/identities">{t('绑定手机号')}</Link>
        </p>
      )}
      {snapshot?.phoneReady && item.path === 'card' && <>
        <section className={panel} aria-labelledby="door-card-heading">
          <h2 id="door-card-heading" className={heading}><CreditCard size={18} aria-hidden="true" className="text-primary" />{t('门禁卡')}</h2>
          <form onSubmit={submitCard} className="space-y-3">
            <label className="block text-sm" htmlFor="door-card-number">{t('卡号')}</label>
            <input id="door-card-number" autoComplete="off" required inputMode="numeric" maxLength={20} pattern={cardNumberPattern.source} title={t(cardNumberHint)} aria-describedby="door-card-hint"
              className="min-h-11 w-full rounded-md border border-border bg-surface-2 px-3 font-mono focus:outline-primary" value={cardNo}
              onInvalid={event => event.currentTarget.setCustomValidity(t(cardNumberHint))}
              onChange={event => { event.currentTarget.setCustomValidity(''); setCardNo(event.target.value) }} disabled={busy || cardPending} />
            <p id="door-card-hint" className="text-xs text-text-sub">{t(cardNumberHint)}</p>
            <button type="submit" className={primaryButton + ' w-full'} disabled={busy || cardPending}>
              {t(cardPending ? '卡号待审核' : '提交卡号')}
            </button>
          </form>
        </section>
      </>}
      {snapshot?.phoneReady && item.path === 'face' && <>
        <section className="overflow-hidden rounded-lg border border-border bg-surface" aria-label={t('人脸通行')}>
          {facePending ? <div className="flex items-center gap-3 p-5" role="status">
            <Clock size={22} className="text-primary" /><span className="font-semibold">{t(statusLabels.pending)}</span>
            <Link className="ml-auto text-sm font-medium underline" to={{ pathname: "/profile/door-access/status", search: params.toString() }}>{t('申请与通行状态')}</Link>
          </div> : <>
            <dialog ref={cameraDialog} aria-label={t('人脸通行')} onCancel={event => { event.preventDefault(); closeCamera() }}
              className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden border-0 bg-black p-0 text-white backdrop:bg-black">
              <div className="absolute inset-x-0 top-1/2 mx-auto grid -translate-y-1/2 place-items-center overflow-hidden" style={{ width: `min(100%, ${frameRatio * 100}dvh)`, aspectRatio: frameRatio, transform: mirrorPreview ? 'scaleX(-1)' : undefined }}>
                {stream && <video ref={video} autoPlay muted playsInline onLoadedData={() => setCameraReady(true)} onResize={({ currentTarget }) => { if (currentTarget.videoHeight) { const ratio = currentTarget.videoWidth / currentTarget.videoHeight; setFrameRatio(ratio >= 1 ? 7 / 8 : ratio) } }} className="absolute inset-0 block size-full object-cover" aria-label={t('实时相机预览')} />}
              </div>
              <div className="absolute inset-x-0 top-0 flex justify-between bg-gradient-to-b from-black/50 to-transparent px-4 pb-6 pt-[max(1rem,env(safe-area-inset-top))]">
                <button type="button" aria-label={t('关闭相机')} className="grid size-11 place-items-center rounded-full bg-black/45" onClick={closeCamera}><X size={22} /></button>
                <button type="button" aria-pressed={mirrorPreview} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-black/45 px-3 text-sm" onClick={() => setMirrorPreview(value => !value)}>{t(mirrorPreview ? '镜像预览：开' : '镜像预览：关')}</button>
              </div>
              <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-4 bg-gradient-to-t from-black/80 to-transparent px-5 pt-12 pb-[max(clamp(2.75rem,9dvh,5.5rem),env(safe-area-inset-bottom))]">
                <p role="status" className="rounded-full bg-black/50 px-3 py-1 text-center text-sm">{error || (stream ? t('请正视相机，保持头部端正') : t('加载中…'))}</p>
                {stream && <button type="button" aria-label={t('拍摄并检查')} disabled={!cameraReady} onClick={capture} className="grid size-[76px] place-items-center rounded-full border-[3px] border-white disabled:opacity-50 active:scale-95"><span className="size-16 rounded-full bg-white" /></button>}

              </div>
            </dialog>
            <div className="space-y-4 p-4">
              <div className="relative mx-auto grid aspect-[3/4] w-[min(94%,43dvh,21rem)] place-items-center overflow-hidden rounded-lg bg-surface-2">
                {checkedPhoto && photoUrl
                  ? <img src={photoUrl} alt={t('人脸照片')} className="absolute inset-0 size-full object-contain" style={{ transform: mirrorPreview ? 'scaleX(-1)' : undefined }} />
                  : <div className="flex flex-col items-center gap-3 px-4 text-center text-text-sub">
                      <ScanFace size={48} strokeWidth={1.3} aria-hidden="true" />
                      <span role="status">{checking ? t('正在检查照片…') : t('请正视相机，保持头部端正')}</span>
                    </div>}
                {checkedPhoto && <span role="status" className="absolute bottom-2 rounded-full bg-black/65 px-3 py-1 text-sm text-white">{t('照片质量检查通过')}</span>}
              </div>
              <div className="flex items-center gap-2">
                <label className="flex flex-1 items-start gap-2 text-[0.9375rem] leading-6">
                  <input type="checkbox" className="mt-1 size-4 shrink-0 accent-primary" checked={consent} disabled={Boolean(stream) || checking || busy}
                    onChange={event => { setConsent(event.target.checked); setCandidate(undefined) }} />
                  {t('同意将人脸照片用于门禁并传输给海康互联')}
                </label>
                <button type="button" aria-label={t('人脸照片使用说明')} className="grid size-11 shrink-0 place-items-center text-text-sub" onClick={() => infoDialog.current?.showModal()}>
                  <CircleAlert size={18} aria-hidden="true" />
                </button>
              </div>
              <dialog ref={infoDialog} aria-labelledby="face-info-heading" className="fixed inset-0 m-auto w-[calc(100%-2.5rem)] max-w-sm rounded-xl border border-border bg-surface p-5 text-text backdrop:bg-black/50">
                <h2 id="face-info-heading" className="font-display text-lg font-bold">{t('人脸照片使用说明')}</h2>
                <p className="my-4 text-sm leading-6 text-text-sub">{t('照片仅用于门禁审核及海康互联设备下发，Fitbest 最多暂存七天，你可以在此撤回。你也可以只使用门禁卡。')}</p>
                <button type="button" className={facePrimaryButton + ' w-full'} onClick={() => infoDialog.current?.close()}>{t('知道了')}</button>
              </dialog>
              {checkedPhoto && <button className={facePrimaryButton + ' w-full'} disabled={busy || !consent} onClick={submitFace}>{t('提交人脸申请')}</button>}
              <button className={(checkedPhoto ? faceSecondaryButton : facePrimaryButton) + ' flex w-full items-center justify-center gap-2'} onClick={() => void startCamera()} disabled={!consent || busy || cameraBusy || checking}>
                <Camera size={18} aria-hidden="true" />{t(checkedPhoto || error ? '重新拍摄' : '打开相机')}
              </button>
            </div>
          </>}
        </section>
        {requests.some(entry => entry.kind === 'face' && entry.state === 'approved') && <div className="rounded-lg border border-border bg-surface shadow-sm">
          <button type="button" className="flex min-h-12 w-full items-center justify-center gap-2 px-4 py-3 text-sm font-medium text-danger disabled:opacity-50"
            disabled={busy} onClick={() => deleteDialog.current?.showModal()}>
            <Trash2 size={17} aria-hidden="true" />{t('删除人脸')}
          </button>
          <dialog ref={deleteDialog} aria-labelledby="delete-face-title" aria-describedby="delete-face-desc"
            className="fixed inset-0 m-auto w-[calc(100%-2.5rem)] max-w-sm rounded-xl border border-border bg-surface p-5 text-text shadow-xl backdrop:bg-black/50">
            <h2 id="delete-face-title" className="font-display text-lg font-bold">{t('删除人脸？')}</h2>
            <p id="delete-face-desc" className="mt-2 text-sm leading-6 text-text-sub">{t('删除后将撤销各门店的人脸通行权限。如需再次刷脸通行，请重新申请。')}</p>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <button type="button" autoFocus className={faceSecondaryButton} onClick={() => deleteDialog.current?.close()}>{t('取消')}</button>
              <button type="button" className="min-h-11 rounded-md bg-danger px-3 text-sm font-semibold text-white" disabled={busy} onClick={() => {
                if (!deleteDialog.current?.open || busy) return
                deleteDialog.current.close()
                void action(() => request('/me/door-access/face', { method: 'DELETE', userId }))
              }}>{t('确认删除')}</button>
            </div>
          </dialog>
        </div>}
      </>}
      {item.path === 'status' && snapshot && <section className={panel} aria-label={t('申请记录')}>
        <div className="flex items-center justify-between gap-2">
          <h2 className={heading}><ClipboardList size={18} aria-hidden="true" className="text-primary" />{t('申请与通行状态')}</h2>
          <button className="inline-flex min-h-11 items-center gap-1 px-2 text-sm font-medium text-text-sub disabled:opacity-50" disabled={busy} onClick={() => void action(() => Promise.resolve())}><RefreshCw size={14} aria-hidden="true" />{t('刷新')}</button>
        </div>
        {!requests.length && !snapshot.grants.length && <p className="rounded-md bg-surface-2 py-5 text-center text-sm text-text-sub">{t('暂无申请')}</p>}
        {requests.map(item => <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-2 text-sm" key={item.id}>
          <span>{t(item.kind === 'face' ? '人脸' : '门禁卡')} {item.card_hint} <span className="inline-block rounded-full bg-surface-2 px-2 py-0.5 text-xs text-text-sub">{t(statusLabels[item.state] || item.state)}</span></span>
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
