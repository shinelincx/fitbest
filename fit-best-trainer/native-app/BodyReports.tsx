import { localDateTime } from './localDateTime'
import { type ComponentRef, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import ClipboardList from 'lucide-react-native/icons/clipboard-list'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import HeartPulse from 'lucide-react-native/icons/heart-pulse'
import { DetailHeader, detailStyles as ui } from './DetailUI'
import { useTranslation } from 'react-i18next'
import { getAccessUserId } from '../src/api/client'
import { isCloudAuthed } from '../src/utils/auth'
import { useCloudQuery } from './useCloudQuery'
import PendingReports, { PENDING_REPORT_LIST } from './PendingReports'

const endpoint = '/me/body-measurements'
const status = { composition: '身体成分', weight_only: '仅称重', failed: '测量未完成' }
type Summary = {
  id: string
  measuredAt: string | null
  receivedAt: string
  resultType: keyof typeof status
  weightKg: number
  fatPercentage: number | null
  bmi: number | null
  heartRate: number | null
}
type History = { items: Summary[]; page: number; pageSize: number; total: number }
type Report = {
  summary: Summary
  sex: number | null
  age: number | null
  heightCm: number | null
  groups: { label: string; metrics: { key: string; label: string; unit: string; value: number }[] }[]
}

function ReportSummary({ summary }: { summary: Summary }) {
  const { t, i18n } = useTranslation()
  return <View style={styles.summary}>
    <View style={styles.row}>
      <View style={styles.icon}><HeartPulse size={21} color="#fff" /></View>
      <View style={styles.info}>
        <Text style={ui.section}>{t(status[summary.resultType])}</Text>
        <Text style={ui.muted}>{localDateTime(new Date(summary.measuredAt ?? summary.receivedAt), i18n.language)}
          {!summary.measuredAt && ` · ${t('上传时间')}`}</Text>
      </View>
    </View>
    {(summary.weightKg > 0 || summary.fatPercentage != null) && <View style={styles.metrics}>
      {summary.weightKg > 0 && <View style={styles.metric}>
        <Text style={styles.value}>{summary.weightKg.toFixed(1)} <Text style={styles.unit}>kg</Text></Text>
        <Text style={ui.muted}>{t('体重')}</Text>
      </View>}
      {summary.fatPercentage != null && <View style={styles.metric}>
        <Text style={styles.value}>{summary.fatPercentage.toFixed(1)}<Text style={styles.unit}> %</Text></Text>
        <Text style={ui.muted}>{t('体脂率')}</Text>
      </View>}
    </View>}
  </View>
}

function Detail({ report }: { report: Report }) {
  const { t } = useTranslation()
  const { summary, heightCm, age, sex } = report
  const basic: Report['groups'][number]['metrics'] = []
  if (summary.heartRate != null) basic.push({ key: 'heartRate', label: '心率', unit: 'bpm', value: summary.heartRate })
  if (summary.bmi != null) basic.push({ key: 'bmi', label: 'BMI', unit: '', value: summary.bmi })
  const groups = [{ label: '体重与基础指标', metrics: basic }]
  const fat = new Set(['fat', 'bodyFatKg', 'visceralFat', 'vfPercentage'])
  const displayed = new Set(basic.map(metric => metric.key))
  if (summary.weightKg > 0) displayed.add('weight')
  if (summary.fatPercentage != null) displayed.add('fat')
  for (const { label, metrics } of report.groups) {
    const rest = metrics.filter(metric => !displayed.has(metric.key))
    if (label === '其他指标') {
      basic.push(...rest)
    } else if (label === '身体成分') {
      groups.push({ label: '脂肪分析', metrics: rest.filter(metric => fat.has(metric.key)) })
      groups.push({ label, metrics: rest.filter(metric => !fat.has(metric.key)) })
    } else groups.push({ label, metrics: rest })
  }
  return <>
    <View style={ui.card}>
      <ReportSummary summary={summary} />
      {(heightCm != null || (age != null && age >= 0) || sex === 0 || sex === 1) && <View style={styles.profile}>
        {heightCm != null && <Text style={ui.muted}>{t('测量时身高')} {heightCm.toFixed(1)} cm</Text>}
        {age != null && age >= 0 && <Text style={ui.muted}>{t('测量时年龄')} {age} {t('岁')}</Text>}
        {(sex === 0 || sex === 1) && <Text style={ui.muted}>{t('测量时性别')} {t(sex === 0 ? '女' : '男')}</Text>}
      </View>}
      {summary.resultType === 'composition' && summary.heartRate == null && <Text style={ui.muted}>{t('本次未测得心率')}</Text>}
    </View>
    {groups.filter(group => group.metrics.length).map(group => <View key={group.label} style={ui.card}>
      <Text style={ui.section}>{t(group.label)}</Text>
      <View style={styles.metrics}>
        {group.metrics.map(metric => <View style={[styles.metric, styles.grid]} key={metric.key}>
          <Text style={ui.muted}>{t(metric.label)}</Text>
          <Text style={styles.value}>{metric.value.toFixed(metric.key === 'heartRate' || metric.key === 'bodyAge' ? 0 : 1)}
            <Text style={styles.unit}> {metric.unit ? t(metric.unit) : ''}</Text>
          </Text>
        </View>)}
      </View>
    </View>)}
  </>
}

interface Props {
  reportId?: string
  draftId?: string
  onClose: () => void
  onLogin: (draftId?: string) => void
}

export default function BodyReports(props: Props) {
  const owner = isCloudAuthed() ? getAccessUserId() : null
  return <Reports key={JSON.stringify([owner, props.reportId, props.draftId])} {...props} owner={owner} />
}

function Reports({ owner, reportId, draftId, onClose, onLogin }: Props & { owner: string | null }) {
  const { t } = useTranslation()
  const [id, setId] = useState(reportId)
  const [selected, setSelected] = useState(draftId === PENDING_REPORT_LIST ? '' : draftId)
  const [message, setMessage] = useState('')
  const [page, setPage] = useState(1)
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const listY = useRef(0)
  const restore = useRef(0)
  const path = selected !== undefined ? undefined : id ? endpoint + '/' + encodeURIComponent(id) : endpoint + '?page=' + page
  const { data, loading, error, refresh } = useCloudQuery<History | Report>(path, owner)

  function back() {
    if (!id) return onClose()
    restore.current = listY.current
    setId(undefined)
    setMessage('')
  }

  useEffect(() => {
    if (selected !== undefined) return
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true })
    return () => listener.remove()
  })

  // 空串表示待导入列表。未指定草稿时展示当前账号的体测记录。
  if (selected !== undefined) return <PendingReports key={selected} owner={owner} draftId={selected} onClose={onClose}
    onSelect={setSelected} onLogin={onLogin} onSaved={(savedId, notice) => {
      setMessage(notice)
      setId(savedId)
      setSelected(undefined)
    }} />

  return <View style={ui.screen}>
    <DetailHeader title={t(id ? '体测详情' : '体测记录')} onBack={back} />
    <ScrollView ref={scroll} key={id ?? page} contentContainerStyle={ui.content}
      onScroll={id ? undefined : event => { listY.current = Math.max(0, event.nativeEvent.contentOffset.y) }}
      scrollEventThrottle={32} onContentSizeChange={() => {
        if (!restore.current || !data || !('items' in data)) return
        scroll.current?.scrollTo({ y: restore.current, animated: false })
        restore.current = 0
      }}>
      {!!message && <Text accessibilityLiveRegion="polite" style={ui.muted}>{t(message)}</Text>}
      {!owner && <View style={styles.empty}>
        <View style={styles.emptyIcon}><ClipboardList size={42} color="#00bba8" strokeWidth={1.5} /></View>
        <Text style={ui.section}>{t('查看体重、体脂与身体成分')}</Text>
        <Pressable accessibilityRole="button" style={[ui.primary, styles.login]} onPress={() => onLogin()}>
          <Text style={ui.primaryText}>{t('先登录 FitBest')}</Text>
        </Pressable>
      </View>}
      {loading && <ActivityIndicator accessibilityLabel={t('正在加载…')} color="#fb2637" style={styles.loading} />}
      {!!error && <View style={ui.card}>
        <Text accessibilityLiveRegion="polite" style={ui.error}>{error}</Text>
        <Pressable accessibilityRole="button" style={ui.primary} onPress={refresh}>
          <Text style={ui.primaryText}>{t('重试')}</Text>
        </Pressable>
      </View>}
      {data && 'summary' in data && <Detail report={data} />}
      {data && 'items' in data && <>
        {data.items.map(item => <Pressable key={item.id} style={[ui.card, styles.row]} accessibilityRole="button"
          onPress={() => setId(item.id)}>
          <ReportSummary summary={item} /><ChevronRight size={19} color="#aaa" />
        </Pressable>)}
        {!data.items.length && <View style={styles.empty}>
          <ClipboardList size={54} color="#ccc" strokeWidth={1.5} />
          <Text style={ui.muted}>{t('暂无体测记录')}</Text>
        </View>}
        {(page > 1 || page * data.pageSize < data.total) && <View style={styles.row}>
          <Pressable accessibilityRole="button" disabled={page <= 1} style={[ui.secondary, styles.info, page <= 1 && styles.disabled]}
            onPress={() => setPage(current => current - 1)}><Text style={ui.secondaryText}>{t('上一页')}</Text></Pressable>
          <Text style={ui.muted}>{page} / {Math.ceil(data.total / data.pageSize)}</Text>
          <Pressable accessibilityRole="button" disabled={page * data.pageSize >= data.total}
            style={[ui.secondary, styles.info, page * data.pageSize >= data.total && styles.disabled]}
            onPress={() => setPage(current => current + 1)}><Text style={ui.secondaryText}>{t('下一页')}</Text></Pressable>
        </View>}
      </>}
    </ScrollView>
  </View>
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  info: { flex: 1, gap: 3 },
  summary: { flexGrow: 1, flexShrink: 1, gap: 20 },
  icon: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#00ccb1', alignItems: 'center', justifyContent: 'center' },
  value: { color: '#161719', fontWeight: '700', fontSize: 23, fontVariant: ['tabular-nums'] },
  unit: { fontWeight: '400', fontSize: 13, color: '#888' },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  metric: { flexBasis: '46%', flexGrow: 1, gap: 5, alignItems: 'center' },
  grid: { backgroundColor: '#f8f8f8', borderRadius: 10, paddingVertical: 15, paddingHorizontal: 6 },
  profile: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingTop: 15, borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#eee' },
  empty: { alignItems: 'center', marginTop: 130, gap: 23 },
  emptyIcon: { width: 86, height: 86, borderRadius: 43, backgroundColor: '#d8f7f3', alignItems: 'center', justifyContent: 'center' },
  login: { minWidth: '62%', paddingHorizontal: 20 },
  loading: { marginTop: 64 },
  disabled: { opacity: 0.38 },
})
