import { randomUUID } from 'expo-crypto'
import { useEffect, useRef, useState } from 'react'
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { getAccessUserId, request } from '../src/api/client'
import { CmReportImportError, importCmReport, type CmReportConflict, type CmReportSaveMode } from '../src/api/cmReportImport'
import { readCmReportPreview } from '../src/api/cmReportPreview'
import { isCloudAuthed } from '../src/utils/auth'
import { clearCmReportDraft, readCmReportDraftState, saveCmReportDraft, type CmReportDraft } from '../src/utils/cmReportDraft'

const endpoint = '/me/body-measurements'
type Summary = {
  id: string
  measuredAt: string | null
  receivedAt: string
  resultType: 'composition' | 'weight_only' | 'failed'
  weightKg: number
}
type History = { items: Summary[]; page: number; pageSize: number; total: number }
type Report = {
  summary: Summary
  groups: { label: string; metrics: { key: string; label: string; unit: string; value: number }[] }[]
}

function summaryDate(summary: Summary) {
  return new Date(summary.measuredAt ?? summary.receivedAt).toLocaleString()
}

export default function BodyReports({ reportId, draftId, onClose, onLogin }: {
  reportId?: string; draftId?: string; onClose: () => void; onLogin: () => void
}) {
  const userId = isCloudAuthed() ? getAccessUserId() : null
  const [id, setId] = useState(reportId)
  const [draft, setDraft] = useState<CmReportDraft>()
  const [history, setHistory] = useState<History>()
  const [report, setReport] = useState<Report>()
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState('')
  const [conflicts, setConflicts] = useState<CmReportConflict[]>([])
  const [saved, setSaved] = useState(false)
  const operation = useRef<AbortController | undefined>(undefined)
  const viewDraft = Boolean(draftId && !saved)

  useEffect(() => {
    const controller = new AbortController()
    setError('')
    if (viewDraft && draftId) {
      setLoading(true)
      void readCmReportDraftState(userId ?? undefined, draftId).then(data => {
        if (controller.signal.aborted) return
        setDraft(data.draft)
        if (!data.draft) setError('待导入报告不存在或已过期，请重新扫码。')
      }).catch(() => {
        if (!controller.signal.aborted) setError('暂时无法读取待导入报告。')
      }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    } else if (userId) {
      setLoading(true)
      setReport(undefined)
      const route = id ? endpoint + '/' + encodeURIComponent(id) : endpoint + '?page=' + page
      void request<History | Report>(route, { userId, signal: controller.signal }).then(data => {
        if (controller.signal.aborted) return
        if ('summary' in data) setReport(data)
        else setHistory(data)
      }).catch(reason => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '暂时无法获取体测记录。')
      }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    }
    return () => controller.abort()
  }, [viewDraft, draftId, id, page, userId, attempt])

  useEffect(() => () => operation.current?.abort(), [])

  async function submit(mode: CmReportSaveMode) {
    if (!draft || !userId || operation.current) return
    const controller = new AbortController()
    operation.current = controller
    setError('')
    setBusy(true)
    try {
      const prepared = {
        ...draft, saveMode: mode, ownerId: userId,
        requestId: draft.saveMode === mode ? draft.requestId : randomUUID(),
      }
      if (!await saveCmReportDraft(prepared, draft)) throw new Error('待导入报告已变更，请重新打开。')
      if (controller.signal.aborted) return
      setDraft(prepared)
      const result = await importCmReport(prepared, userId, controller.signal)
      await clearCmReportDraft(prepared).catch(() => undefined)
      if (controller.signal.aborted) return
      setId(result.reportId)
      setSaved(true)
    } catch (reason) {
      if (controller.signal.aborted) return
      if (reason instanceof CmReportImportError && reason.code === 'PROFILE_REVIEW_REQUIRED') {
        setConflicts(reason.conflicts)
        setError('测量时的资料与当前档案有差异。请修正资料，或仅保存体重。')
      } else {
        setError(reason instanceof Error ? reason.message : '暂时无法保存体测报告。')
      }
    } finally {
      operation.current = undefined
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  const preview = draft ? readCmReportPreview(draft.qrPayload) : null
  return <ScrollView contentContainerStyle={styles.page}>
    <Pressable accessibilityRole="button" style={styles.button} onPress={id && !saved ? () => setId(undefined) : onClose}
      disabled={busy}><Text>‹ 返回</Text></Pressable>
    <Text accessibilityRole="header" style={styles.heading}>{viewDraft ? '导入体测报告' : id ? '体测详情' : '体测记录'}</Text>
    {loading && <Text style={styles.muted}>正在加载…</Text>}
    {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
    {!userId && <Pressable accessibilityRole="button" style={styles.button} onPress={onLogin}><Text>先登录 FitBest</Text></Pressable>}
    {viewDraft && preview && <View style={styles.card}>
      <Text style={styles.name}>{preview.resultType === 'composition' ? '身体成分' : '仅称重'}</Text>
      <Text style={styles.muted}>{new Date(preview.measuredAt).toLocaleString()}</Text>
      <Text style={styles.heading}>{preview.weightKg.toFixed(1)} kg</Text>
      {conflicts.map(item => <Text key={item.field} style={styles.muted}>{item.reason} · {item.measurementValue ?? '—'} / {item.profileValue ?? '—'}</Text>)}
      {userId && <>
        {preview.resultType === 'composition' && !conflicts.length && <Pressable accessibilityRole="button" disabled={busy}
          style={styles.button} onPress={() => void submit('SAVE_FULL')}><Text>确认保存完整报告</Text></Pressable>}
        <Pressable accessibilityRole="button" disabled={busy} style={styles.button} onPress={() => Alert.alert('仅保存体重？', undefined, [
          { text: '取消', style: 'cancel' }, { text: '确认保存', onPress: () => void submit('SAVE_WEIGHT_ONLY') },
        ])}><Text>仅保存体重</Text></Pressable>
      </>}
    </View>}
    {!viewDraft && report && <>
      <View style={styles.card}>
        <Text style={styles.muted}>{summaryDate(report.summary)}</Text>
        <Text style={styles.heading}>{report.summary.weightKg.toFixed(1)} kg</Text>
      </View>
      {report.groups.map(group => <View key={group.label} style={styles.group}>
        <Text style={styles.name}>{group.label}</Text>
        <View style={styles.metrics}>
          {group.metrics.map(metric => <View style={[styles.card, styles.metric]} key={metric.key}>
            <Text style={styles.muted}>{metric.label}</Text>
            <Text style={styles.name}>{metric.value.toFixed(1)} {metric.unit}</Text>
          </View>)}
        </View>
      </View>)}
    </>}
    {!viewDraft && !id && history && <>
      {history.items.map(item => <Pressable key={item.id} style={styles.card} accessibilityRole="button" onPress={() => setId(item.id)}>
        <Text style={styles.name}>{item.resultType === 'composition' ? '身体成分' : item.resultType === 'weight_only' ? '仅称重' : '测量未完成'}</Text>
        <Text style={styles.muted}>{summaryDate(item)}</Text>
        <Text style={styles.name}>{item.weightKg.toFixed(1)} kg　›</Text>
      </Pressable>)}
      {!history.items.length && <Text style={styles.muted}>暂无记录</Text>}
      {(page > 1 || page * history.pageSize < history.total) && <View style={styles.metrics}>
        {page > 1 && <Pressable accessibilityRole="button" style={styles.button}
          onPress={() => setPage(current => current - 1)}><Text>上一页</Text></Pressable>}
        {page * history.pageSize < history.total && <Pressable accessibilityRole="button" style={styles.button}
          onPress={() => setPage(current => current + 1)}><Text>下一页</Text></Pressable>}
      </View>}
    </>}
    {!viewDraft && !!error && <Pressable accessibilityRole="button" style={styles.button}
      onPress={() => setAttempt(value => value + 1)}><Text>重试</Text></Pressable>}
  </ScrollView>
}

const styles = StyleSheet.create({
  page: { padding: 20, gap: 12, paddingBottom: 32 },
  heading: { color: '#0e0f11', fontWeight: '700', fontSize: 24 },
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 14, gap: 8 },
  name: { color: '#0e0f11', fontWeight: '700', fontSize: 16 },
  muted: { color: '#6b7280' },
  error: { color: '#b42318' },
  button: { alignSelf: 'flex-start', justifyContent: 'center', minHeight: 44, paddingHorizontal: 14, borderRadius: 8, backgroundColor: '#eef0f3' },
  group: { gap: 8 },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  metric: { flexBasis: '47%', flexGrow: 1 },
})
