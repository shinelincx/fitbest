import { localDateTime } from './localDateTime'
import { useEffect, useRef, useState } from 'react'
import { Alert, AppState, BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import ClipboardList from 'lucide-react-native/icons/clipboard-list'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import { DetailHeader, detailStyles as ui } from './DetailUI'
import { getAccessUserId } from '../src/api/client'
import type { CmReportImportError, CmReportSaveMode } from '../src/api/cmReportImport'
import { readCmReportPreview } from '../src/api/cmReportPreview'
import { getSessionUser, isCloudAuthed, maskEmail, maskPhone } from '../src/utils/auth'
import { clearCmReportDraft, CmReportDraftExpiredError, readCmReportDraftState } from '../src/utils/cmReportDraft'
import { archiveReport, expiredMessage, importOptions } from './reportDraftActions'

type DraftState = Awaited<ReturnType<typeof readCmReportDraftState>>
// 扫码草稿使用 UUID。通过同一导航入口单独标记「我的」待导入列表。
export const PENDING_REPORT_LIST = 'pending-list'

function useDrafts(owner: string | null, draftId?: string, paused = false) {
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<{ key: string; data?: DraftState }>()
  const key = JSON.stringify([owner, draftId, revision])
  useEffect(() => {
    if (paused) return
    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const reload = () => setRevision(n => n + 1)
    const listener = AppState.addEventListener('change', state => { if (state === 'active') reload() })
    void readCmReportDraftState(owner ?? undefined, draftId).then(data => {
      if (!active) return
      setResult({ key, data })
      const expires = Math.min(...data.drafts.map(draft => readCmReportPreview(draft.qrPayload)?.expiresAt ?? Infinity))
      if (Number.isFinite(expires)) timer = setTimeout(reload, Math.max(0, expires - Date.now()))
    }).catch(() => { if (active) setResult({ key }) })
    return () => { active = false; clearTimeout(timer); listener.remove() }
  }, [owner, draftId, key, paused])
  return {
    loading: result?.key !== key, data: result?.key === key ? result.data : undefined,
    retry: () => setRevision(n => n + 1),
  }
}

export function PendingReportsLink({ onOpen }: { onOpen: (id: string) => void }) {
  const { t } = useTranslation()
  const { data } = useDrafts(isCloudAuthed() ? getAccessUserId() : null)
  if (!data?.drafts.length) return null
  return <Pressable accessibilityRole="button" style={[ui.card, styles.row]} onPress={() => onOpen(PENDING_REPORT_LIST)}>
    <ClipboardList size={20} color="#00b9a6" />
    <Text style={[ui.section, styles.grow]}>{t('待导入体测报告')}</Text>
    <Text style={styles.count}>{data.drafts.length}</Text><ChevronRight size={18} color="#aaa" />
  </Pressable>
}

interface Props {
  owner: string | null
  draftId: string
  onSelect: (id: string) => void
  onLogin: (id: string) => void
  onClose: () => void
  onSaved: (id: string, message: string) => void
}

const fields = { heightCm: '身高', ageAtMeasurement: '测量当天年龄', sex: '性别' }

export default function PendingReports({ owner, draftId, onSelect, onLogin, onClose, onSaved }: Props) {
  const { t } = useTranslation()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<{ error: CmReportImportError; requestId: string }>()
  const operation = useRef<AbortController | null>(null)
  const alive = useRef(true)
  const { data, loading, retry } = useDrafts(owner, draftId, busy)
  const draft = data?.draft
  const preview = draft && readCmReportPreview(draft.qrPayload)
  const choices = draft && importOptions(failure?.error, draft)
  const member = owner && isCloudAuthed() && getAccessUserId() === owner ? getSessionUser() : null
  const account = member?.phone ? maskPhone(member.phone) : maskEmail(member?.email)

  function back() {
    if (operation.current) return
    if (draftId) onSelect('')
    else onClose()
  }

  useEffect(() => {
    alive.current = true
    return () => { alive.current = false; operation.current?.abort() }
  }, [])
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true })
    return () => listener.remove()
  })

  async function process(action: CmReportSaveMode | 'discard') {
    if (!alive.current || operation.current || !draft || !preview) return
    if (owner !== (isCloudAuthed() ? getAccessUserId() : null)) return
    const controller = new AbortController()
    operation.current = controller
    setBusy(true)
    setMessage('')
    setFailure(undefined)
    try {
      if (action === 'discard') {
        if (!await clearCmReportDraft(draft)) throw new Error('待导入的报告已变更，请返回后重新打开。')
        if (!controller.signal.aborted) onSelect('')
      } else if (owner) {
        const outcome = await archiveReport(draft, action, owner, controller.signal)
        if (!outcome || controller.signal.aborted) return
        if (outcome.failure) setFailure({ error: outcome.failure, requestId: outcome.requestId })
        else onSaved(outcome.reportId, outcome.message)
      }
    } catch (reason) {
      if (!controller.signal.aborted) setMessage(reason instanceof CmReportDraftExpiredError ? expiredMessage
        : action === 'discard' ? '暂时无法移除待导入的报告，请重试。' : '未能完成保存，请检查网络和本机存储后重试。')
    } finally {
      operation.current = null
      if (!controller.signal.aborted) { setBusy(false); retry() }
    }
  }

  function confirm(action: 'SAVE_WEIGHT_ONLY' | 'discard') {
    const remove = action === 'discard'
    Alert.alert(t(remove ? '确认移除报告' : '确认仅保存体重'),
      t(remove ? '移除后，需要重新扫码才能导入这份报告。' : '本次只保存实测体重和测量时间。'), [
        { text: t('取消'), style: 'cancel' },
        { text: t(remove ? '确认移除' : '确认保存'), style: remove ? 'destructive' : 'default', onPress: () => void process(action) },
      ])
  }

  const metrics = preview ? [
    { label: '体重', value: preview.weightKg, unit: 'kg' },
    { label: '体脂率', value: preview.metrics.fat, unit: '%' },
    { label: 'BMI', value: preview.metrics.bmi, unit: '' },
    { label: '肌肉量', value: preview.metrics.muscleKg, unit: 'kg' },
    { label: '心率', value: preview.metrics.heartRate, unit: 'bpm' },
  ] : []
  return <View style={ui.screen}>
    <DetailHeader title={t(draftId ? '导入体测报告' : '待导入报告')} onBack={back} disabled={busy} />
    <ScrollView contentContainerStyle={ui.content}>
      {(loading || busy) && <Text style={ui.muted}>{t(busy ? '正在处理…' : '正在加载…')}</Text>}
      {!!message && <Text accessibilityLiveRegion="polite" style={ui.error}>{t(message)}</Text>}
      {!loading && !data && <Pressable accessibilityRole="button" style={ui.secondary} onPress={retry}>
        <Text style={ui.secondaryText}>{t('暂时无法读取待导入报告。')} {t('重试')}</Text>
      </Pressable>}
      {!draftId && data && !data.drafts.length && <View style={styles.empty}>
        <ClipboardList size={54} color="#ccc" strokeWidth={1.5} />
        <Text style={ui.muted}>{t('暂无待导入的体测报告，请从首页扫码。')}</Text>
      </View>}
      {!draftId && data?.drafts.map(item => {
        const report = readCmReportPreview(item.qrPayload)
        return report && <Pressable key={item.draftId} accessibilityRole="button" style={[ui.card, styles.row]}
          onPress={() => onSelect(item.draftId)}>
          <View style={styles.icon}><ClipboardList size={20} color="#fff" /></View>
          <View style={styles.grow}>
            <Text style={ui.section}>{t(report.resultType === 'composition' ? '身体成分' : '仅称重')}</Text>
            <Text style={ui.muted}>{localDateTime(new Date(report.measuredAt))}</Text>
          </View>
          <Text style={ui.section}>{report.weightKg} kg</Text><ChevronRight size={18} color="#aaa" />
        </Pressable>
      })}
      {!!draftId && data && !draft && !message && <Text style={ui.muted}>{t(data.expired ? expiredMessage
        : '这份待导入报告已移除、过期或不属于当前账号。')}</Text>}
      {!!draftId && draft && preview && choices && <>
        <View style={ui.card}>
          <Text style={ui.section}>{t('报告预览')} · {t(preview.resultType === 'composition' ? '身体成分' : '仅称重')}</Text>
          <Text style={ui.muted}>{localDateTime(new Date(preview.measuredAt))}</Text>
          <View style={styles.grid}>
            {metrics.map(item => item.value !== undefined && <View key={item.label} style={styles.measurement}>
              <Text style={ui.muted}>{t(item.label)}</Text>
              <Text style={styles.number}>{item.value} <Text style={ui.muted}>{item.unit}</Text></Text>
            </View>)}
          </View>
          <Text style={ui.muted}>{t('保存时由 FitBest 校验报告来源。')}</Text>
        </View>
        {data.temporary && <Text style={ui.error}>{t('这份报告暂未保存到本机，请重试。')}</Text>}
        {failure && <View style={ui.card}>
          <Text accessibilityLiveRegion="polite" style={ui.error}>{t(choices.message ?? '')}</Text>
          <Text style={ui.muted}>{t('请求编号')}</Text>
          <Text selectable>{failure.requestId}</Text>
          {failure.error.conflicts.map(item => <View key={item.field}>
            <Text style={ui.section}>{t(fields[item.field])}</Text>
            <Text>{t('测量时')} {item.measurementValue ?? '—'} · {t('当前档案')} {item.profileValue ?? '—'}</Text>
          </View>)}
        </View>}
        {!member || failure?.error.status === 401 ? <>
          <Text style={ui.muted}>{t('请登录 FitBest，再确认保存到本人账号。')}</Text>
          <Pressable accessibilityRole="button" style={ui.primary} disabled={busy} onPress={() => onLogin(draftId)}>
            <Text style={ui.primaryText}>{t('去登录')}</Text>
          </Pressable>
        </> : <>
          <View style={ui.card}>
            <Text style={ui.muted}>{t('保存到当前账号')}</Text>
            <Text style={ui.section}>{member.nickname} {account}</Text>
          </View>
          {choices.full && <Pressable accessibilityRole="button" disabled={busy} style={ui.primary}
            onPress={() => void process('SAVE_FULL')}><Text style={ui.primaryText}>{t('确认保存完整报告')}</Text></Pressable>}
          {choices.weight && <Pressable accessibilityRole="button" disabled={busy} style={ui.secondary}
            onPress={() => confirm('SAVE_WEIGHT_ONLY')}><Text style={ui.secondaryText}>{t('仅保存体重')}</Text></Pressable>}
        </>}
        <View style={styles.row}>
          <Pressable accessibilityRole="button" disabled={busy} style={[ui.secondary, styles.grow]} onPress={onClose}>
            <Text style={ui.secondaryText}>{t('稍后处理')}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={busy} style={[ui.secondary, styles.grow]} onPress={() => confirm('discard')}>
            <Text style={ui.error}>{t('移除待导入报告')}</Text>
          </Pressable>
        </View>
      </>}
    </ScrollView>
  </View>
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'space-between' },
  grow: { flex: 1, gap: 5 },
  count: { minWidth: 24, paddingHorizontal: 6, lineHeight: 24, textAlign: 'center', borderRadius: 12,
    backgroundColor: '#fff0ef', color: '#fb2637', fontWeight: '700' },
  icon: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#00ccb1', alignItems: 'center', justifyContent: 'center' },
  empty: { alignItems: 'center', marginTop: 130, gap: 22 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  measurement: { flexBasis: '46%', flexGrow: 1, alignItems: 'center', gap: 4, backgroundColor: '#f8f8f8',
    borderRadius: 10, paddingVertical: 16, paddingHorizontal: 6 },
  number: { fontSize: 22, fontWeight: '700', color: '#161719', fontVariant: ['tabular-nums'] },
})
