import { Clipboard } from '@capacitor/clipboard'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ClipboardCheck } from 'lucide-react'
import { hasAccessFor } from '../../api/client'
import { CmReportImportError, importCmReport, type CmReportConflict, type CmReportSaveMode } from '../../api/cmReportImport'
import { readCmReportPreview, type CmReportPreview } from '../../api/cmReportPreview'
import PageHeader from '../../components/PageHeader'
import { useToast } from '../../components/Toast'
import { useAuth } from '../../context/AuthContext'
import { useNativeBack } from '../../platform/NativeRuntime'
import { isNative } from '../../platform/runtime'
import { maskEmail, maskPhone, type Account } from '../../utils/auth'
import { clearCmReportDraft, CmReportDraftExpiredError, readCmReportDraftState, saveCmReportDraft, type CmReportDraft } from '../../utils/cmReportDraft'
import { CM_REPORT_IMPORT_PATH } from '../../utils/loginReturn'

const button = 'inline-flex min-h-11 items-center justify-center rounded-md border border-border px-4 py-2 text-center text-sm font-semibold disabled:opacity-50'
const primary = button + ' border-text bg-text text-bg'
const card = 'rounded-lg border border-border bg-surface p-4'
const fields = { heightCm: '身高', ageAtMeasurement: '测量当天年龄', sex: '性别' }
const expiredMessage = '体测报告码已失效，请在秤端重新出码。'

function reportErrorMessage(error: CmReportImportError) {
  switch (error.code) {
    case 'PROFILE_REVIEW_REQUIRED': return '测量时的资料与当前档案有差异。请修正资料后保存完整报告，或仅保存体重。'
    case 'REPORT_DATA_INCOMPLETE': return '这份报告缺少所选保存方式需要的数据。'
    case 'REPORT_ALREADY_CLAIMED': return '这份报告已归档，请在秤端核对报告。'
    case 'REPORT_CONTENT_CONFLICT': return '这份报告和已归档的记录有冲突，请在秤端核对。'
    case 'REPORT_CODE_EXPIRED': return expiredMessage
    case 'REPORT_DELETED': return '这份体测记录已删除，请重新测量。'
    case 'REPORT_UNAVAILABLE': return '这份报告暂不可导入，请在秤端核对报告。'
    case 'INVALID_REPORT_PAYLOAD': return '体测报告码无法校验，请在秤端重新出码。'
  }
  switch (error.status) {
    case 400:
    case 413: return '体测报告码无法校验，请在秤端重新出码。'
    case 403: return '这份报告暂不可导入，请在秤端核对报告。'
    case 404:
    case 405: return '云端报告导入服务暂不可用，报告已暂存。'
    case 409: return '这份报告暂不可导入，请在秤端核对报告。'
    case 410: return expiredMessage
    case 422: return '这份报告数据不完整，请重新测量。'
    default: return '未能确认保存结果，报告已暂存。可以重试。'
  }
}

function ConflictDetails({ conflicts }: { conflicts: CmReportConflict[] }) {
  const { t } = useTranslation()
  function value(field: CmReportConflict['field'], item: CmReportConflict['measurementValue']) {
    if (item == null || item === '') return '—'
    if (field === 'heightCm') return `${item} cm`
    if (field === 'ageAtMeasurement') return t('{{age}} 岁', { age: item })
    const sex = String(item).toLowerCase()
    if (sex === '1' || sex === 'male' || sex === 'm') return t('男')
    if (sex === '0' || sex === 'female' || sex === 'f') return t('女')
    return item
  }
  return <ul className="divide-y divide-border rounded-md border border-border">
    {conflicts.map(({ field, measurementValue, profileValue }) => <li key={field} className="space-y-2 p-3">
      <p className="text-sm font-semibold">{t(fields[field])}</p>
      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div><dt className="text-xs text-text-sub">{t('测量时')}</dt><dd className="font-medium">{value(field, measurementValue)}</dd></div>
        <div><dt className="text-xs text-text-sub">{t('当前档案')}</dt><dd className="font-medium">{value(field, profileValue)}</dd></div>
      </dl>
    </li>)}
  </ul>
}

function ReportPreview({ report }: { report: CmReportPreview }) {
  const { t, i18n } = useTranslation()
  const decimal = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 })
  const metrics = [
    { label: '体重', value: report.weightKg, unit: 'kg' },
    { label: '体脂率', value: report.metrics.fat, unit: '%' },
    { label: 'BMI', value: report.metrics.bmi, unit: '' },
    { label: '肌肉量', value: report.metrics.muscleKg, unit: 'kg' },
    { label: '心率', value: report.metrics.heartRate, unit: 'bpm' },
  ]
  return <section className={card + ' space-y-3'} aria-label={t('报告预览')}>
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h2 className="font-semibold">{t('报告预览')}</h2>
      <p className="text-xs text-text-sub">{report.measurementLocalDate} · {t(report.resultType === 'weight_only' ? '仅称重' : '身体成分')}</p>
    </div>
    <dl className="grid grid-cols-2 gap-2">
      {metrics.map(({ label, value, unit }) => value !== undefined && <div className="rounded-md bg-surface-2 px-3 py-2" key={label}>
        <dt className="text-xs text-text-sub">{t(label)}</dt>
        <dd className="text-lg font-semibold tabular-nums">{decimal.format(value)} <span className="text-xs font-normal text-text-sub">{unit}</span></dd>
      </div>)}
    </dl>
    <p className="text-xs text-text-sub">{t('保存时由 FitBest 校验报告来源。')}</p>
  </section>
}

export default function BodyReportImport() {
  const { user, authPending } = useAuth()
  const member = user && hasAccessFor(user.id) ? user : null
  const [params] = useSearchParams()
  const draftId = params.get('draft') ?? undefined
  return <ImportPage key={JSON.stringify([member?.id, draftId])} member={member} authPending={authPending} draftId={draftId} />
}

function ImportPage({ member, authPending, draftId }: { member: Account | null; authPending: boolean; draftId?: string }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const toast = useToast()
  const [draft, setDraft] = useState<CmReportDraft | null>()
  const [message, setMessage] = useState('')
  const [failure, setFailure] = useState<CmReportImportError>()
  const [confirm, setConfirm] = useState<'weight' | 'discard'>()
  const [drafts, setDrafts] = useState<CmReportDraft[]>([])
  const [temporary, setTemporary] = useState(false)
  const [failedRequestId, setFailedRequestId] = useState<string>()
  const ownerId = member?.id
  const [busy, setBusy] = useState(false)
  const [online, setOnline] = useState(() => navigator.onLine)
  const request = useRef<AbortController | null>(null)
  const feedback = useRef<HTMLDivElement>(null)
  const confirmationPanel = useRef<HTMLElement>(null)
  useNativeBack(busy, () => {})

  useEffect(() => {
    let mounted = true
    void readCmReportDraftState(ownerId, draftId).then(({ draft: pending, drafts, expired, temporary }) => {
      if (!mounted) return
      setDraft(pending ?? null)
      setDrafts(drafts)
      setTemporary(temporary)
      if (expired) setMessage(expiredMessage)
    }).catch(() => {
      if (!mounted) return
      setMessage('暂无法读取待导入的体测报告，请稍后重试。')
      setDraft(null)
    })
    const updateOnline = () => setOnline(navigator.onLine)
    window.addEventListener('online', updateOnline)
    window.addEventListener('offline', updateOnline)
    return () => {
      mounted = false
      request.current?.abort()
      window.removeEventListener('online', updateOnline)
      window.removeEventListener('offline', updateOnline)
    }
  }, [ownerId, draftId])

  async function submit(saveMode: CmReportSaveMode) {
    if (saveMode === 'SAVE_FULL' && !canSubmitFull) return
    if (!draft || !member || !preview || request.current || !navigator.onLine || !hasAccessFor(member.id)) return
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setConfirm(undefined)
    setFailure(undefined)
    setFailedRequestId(undefined)
    setMessage('')
    const prepared = {
      ...draft, saveMode, ownerId: member.id,
      requestId: (!draft.ownerId || draft.ownerId === member.id) && draft.saveMode === saveMode ? draft.requestId : crypto.randomUUID(),
    }
    try {
      if (!await saveCmReportDraft(prepared, draft)) {
        setMessage('待导入的报告已变更，请返回后重新打开。')
        setDraft(null)
        return
      }
      if (controller.signal.aborted || !hasAccessFor(member.id)) return
      setDraft(prepared)
      const result = await importCmReport(prepared, member.id, controller.signal)
      if (controller.signal.aborted || !hasAccessFor(member.id)) return
      const cleared = await clearCmReportDraft(prepared).catch(() => false)
      if (controller.signal.aborted || !hasAccessFor(member.id)) return
      toast(t(cleared
        ? result.alreadyImported ? '这份体测报告已保存' : result.resultType === 'weight_only' ? '体重已保存' : '体测报告已保存'
        : '报告已保存，待导入记录暂未清理。'))
      navigate(`/profile/body-measurements/${result.reportId}`, { replace: true })
    } catch (error) {
      if (controller.signal.aborted) return
      if (error instanceof CmReportDraftExpiredError) {
        setDraft(null)
        setMessage(expiredMessage)
      } else if (error instanceof CmReportImportError) {
        setFailure(error)
        setFailedRequestId(prepared.requestId)
        if (error.status === 410 && error.code !== 'REPORT_DELETED') {
          await clearCmReportDraft(prepared).catch(() => false)
          if (!controller.signal.aborted) setDraft(null)
        }
      } else {
        setMessage('未能完成保存，请检查网络和本机存储后重试。')
      }
    } finally {
      if (request.current === controller) {
        request.current = null
        setBusy(false)
      }
    }
  }

  async function discard() {
    if (!draft || busy) return
    setBusy(true)
    try {
      if (!await clearCmReportDraft(draft)) {
        setMessage('待导入的报告已变更，请返回后重新打开。')
        setDraft(null)
        return
      }
      navigate(CM_REPORT_IMPORT_PATH, { replace: true })
    } catch {
      setMessage('暂时无法移除待导入的报告，请重试。')
    } finally {
      setBusy(false)
      setConfirm(undefined)
    }
  }

  const loginRequired = !member || failure?.status === 401
  const profileReview = failure?.code === 'PROFILE_REVIEW_REQUIRED'
  const incomplete = failure?.status === 422 || failure?.code === 'REPORT_DATA_INCOMPLETE'
  const terminal = failure && !profileReview && !incomplete && [400, 403, 409, 410, 413].includes(failure.status)
  const draftPreview = draft ? readCmReportPreview(draft.qrPayload) : null
  const preview = draftPreview
  const expiresAt = draftPreview?.expiresAt
  const weightOnly = preview?.resultType === 'weight_only'
  const canSubmitFull = !profileReview && !incomplete && !weightOnly
  const preferWeight = !canSubmitFull || draft?.saveMode === 'SAVE_WEIGHT_ONLY'
  const accountHint = member?.phone ? maskPhone(member.phone) : member?.email ? maskEmail(member.email) : ''
  const errorMessage = message || (failure && failure.status !== 401 ? reportErrorMessage(failure) : '')
  const showReport = Boolean(draft) && !authPending

  useEffect(() => {
    if (!expiresAt || busy) return
    let active = true
    const timer = window.setTimeout(() => {
      if (request.current) return
      void readCmReportDraftState(ownerId, draftId).then(({ draft: pending, drafts, expired, temporary }) => {
        if (!active || request.current) return
        setDraft(pending ?? null)
        setDrafts(drafts)
        setTemporary(temporary)
        if (expired || !pending) {
          setConfirm(undefined)
          setMessage(expiredMessage)
        }
      }).catch(() => {
        if (!active || request.current) return
        setDraft(null)
        setMessage('暂无法读取待导入的体测报告，请稍后重试。')
      })
    }, Math.max(0, expiresAt - Date.now()))
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [draft, expiresAt, busy, draftId, ownerId])

  useEffect(() => {
    const target = confirm ? confirmationPanel.current : errorMessage ? feedback.current : null
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'center' })
  }, [confirm, errorMessage, failure])

  return <div className="mx-auto max-w-xl px-5 pt-5 pb-8">
    <PageHeader title={draftId ? "导入体测报告" : "待导入报告"} onBack={() => { if (!busy) navigate(draftId ? CM_REPORT_IMPORT_PATH : '/profile') }} />
    <div className="space-y-4">
      {(draft === undefined || authPending) && <p role="status" className="text-sm text-text-sub">{t('正在加载…')}</p>}
      {!showReport && errorMessage && <p role="alert" className="rounded-md border border-danger/25 bg-danger/5 p-3 text-sm text-danger">{t(errorMessage)}</p>}
      {!draftId && !authPending && drafts.map(item => {
        const report = readCmReportPreview(item.qrPayload)
        return report && <Link key={item.draftId} className={card + ' flex min-h-11 items-center justify-between gap-3'}
          to={CM_REPORT_IMPORT_PATH + '?draft=' + item.draftId}>
          <span>{report.measurementLocalDate}</span>
          <span className="text-sm text-text-sub">{report.weightKg} kg · {t('查看报告')}</span>
        </Link>
      })}
      {draftId && draft === null && !errorMessage && <p className={card}>{t('这份待导入报告已移除、过期或不属于当前账号。')}</p>}
      {!draftId && draft === null && drafts.length === 0 && !errorMessage && <p className={card + ' text-sm text-text-sub'}>{t('暂无待导入的体测报告，请从首页扫码。')}</p>}
      {showReport && <>
        <section className={card + ' space-y-3'} aria-label={t('扫码确认')}>
          <div className="flex items-center gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
              <ClipboardCheck size={22} aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-semibold">{t('已识别体测报告码')}</h2>
              <p className="mt-1 text-sm text-text-sub">{t('导入成功后，可在体测记录中查看数据。')}</p>
            </div>
          </div>
          {loginRequired ? <p className="text-sm text-text-sub">{t('请登录 FitBest，再确认保存到本人账号。')}</p> : <>
            <dl className="flex flex-wrap justify-between gap-2 border-t border-border pt-3 text-sm">
              <dt className="text-text-sub">{t('保存到当前账号')}</dt>
              <dd className="break-all font-semibold">{member.nickname}{accountHint && ` · ${accountHint}`}</dd>
            </dl>

          </>}
        </section>

        {preview && <ReportPreview report={preview} />}
        {!loginRequired && !preview && <p role="status" className="text-sm text-text-sub">
          {t('无法读取报告预览，请核对秤端报告或重新出码。')}
        </p>}
        {temporary && <p role="status" className={card + ' text-sm text-text-sub'}>
          {t('这份报告暂未保存到本机，请重试。')}
        </p>}
        {!online && <p role="status" className={card + ' text-sm text-text-sub'}>
          {t(isNative && !temporary ? '手机当前离线，报告已暂存在本机。联网后请回来确认保存。' : '当前离线。请保留此页面，联网后再确认保存。')}
        </p>}
        {errorMessage && <div ref={feedback} tabIndex={-1} className="space-y-3 rounded-md border border-danger/25 bg-danger/5 p-3">
          <p role="alert" className="text-sm font-medium text-danger">{t(errorMessage)}</p>
          {failedRequestId && <div className="space-y-2">
            <p className="break-all text-xs text-text-sub">{t('请求编号')} {failedRequestId}</p>
            <button type="button" className={button} onClick={() => {
              void Clipboard.write({ string: failedRequestId }).then(
                () => toast(t('已复制请求编号')),
                () => toast(t('复制失败，请手动复制请求编号')),
              )
            }}>{t('复制请求编号')}</button>
          </div>}
          {profileReview && failure.conflicts.length > 0 && <ConflictDetails conflicts={failure.conflicts} />}
          {(profileReview || incomplete) && <p className="text-sm text-text-sub">{t('也可以用正确资料重新测量，再扫描新报告。')}</p>}
        </div>}
        {busy && <p role="status" className="text-sm text-text-sub">{t('正在处理…')}</p>}

        {confirm ? <section ref={confirmationPanel} tabIndex={-1} className={card + ' space-y-3'} aria-label={t(confirm === 'weight' ? '确认仅保存体重' : '确认移除报告')}>
          <h2 className="text-sm font-semibold">{t(confirm === 'weight' ? '本次只保存实测体重和测量时间。' : '移除后，需要重新扫码才能导入这份报告。')}</h2>
          <div className="flex flex-wrap gap-2 *:grow">
            <button type="button" className={button} disabled={busy} onClick={() => setConfirm(undefined)}>{t('取消')}</button>
            <button type="button" className={primary} disabled={busy || confirm === 'weight' && (!online || loginRequired)}
              onClick={() => { if (confirm === 'weight') void submit('SAVE_WEIGHT_ONLY'); else void discard() }}>
              {t(confirm === 'weight' ? '确认仅保存体重' : '确认移除')}
            </button>
          </div>
        </section> : <div className="space-y-2">
          {loginRequired ? <Link to="/login" state={{ returnTo: CM_REPORT_IMPORT_PATH + '?draft=' + draftId }} className={primary + ' w-full'}>{t('去登录')}</Link>
          : !terminal && preview && <>

            {canSubmitFull && <button type="button" className={(preferWeight ? button : primary) + ' w-full'} disabled={busy || !online}
              onClick={() => void submit('SAVE_FULL')}>{t('确认保存完整报告')}</button>}
            {(!incomplete || draft?.saveMode !== 'SAVE_WEIGHT_ONLY') && <button type="button" className={(preferWeight ? primary : button) + ' w-full'} disabled={busy || !online}
              onClick={() => setConfirm('weight')}>{t('仅保存体重')}</button>}
            {profileReview && <Link to="/profile/edit" className={button + ' w-full'}>{t('编辑个人资料')}</Link>}
          </>}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button type="button" className="min-h-11 px-2 text-sm text-text-sub" disabled={busy}
              onClick={() => navigate('/')}>{t('稍后处理')}</button>
            <button type="button" className="min-h-11 px-2 text-sm text-danger" disabled={busy}
              onClick={() => setConfirm('discard')}>{t('移除待导入报告')}</button>
          </div>
        </div>}
      </>}
    </div>
  </div>
}
