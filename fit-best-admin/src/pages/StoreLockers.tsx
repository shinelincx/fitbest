import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Alert, Button, Checkbox, Input, Modal, Select, Space, Table, Tag } from 'antd'
import type { TableColumnsType } from 'antd'
import dayjs from 'dayjs'
import utc from 'dayjs/plugin/utc'
import timezone from 'dayjs/plugin/timezone'
import http from '@/api/http'
import { adminApi } from '@/api/admin'
import { useAdminStore } from '@/store/admin'
import { boxActionLabels, deviceActionLabels, DeviceActionsDialog, DeviceAuditTable, deviceResultLabels } from './LockerDeviceOperations'
import type { DeviceActionResult, DeviceAudit } from './LockerDeviceOperations'

dayjs.extend(utc)
dayjs.extend(timezone)

const api = '/admin/lockers/gyms/'
const kindLabels: Record<string, string> = { deposit: '存物', add: '补放', pickup: '取物', finish: '确认取完', assist: '现场处置' }
const resultLabels: Record<string, string> = {
  pending: '确认中', opened: '已开柜', acknowledged: '柜机已受理', not_opened: '未开柜', unknown: '待核实', recorded: '已登记',
}
const sources = { storage: 'Fitbest 存取', device: '柜机记录', control: '后台操作' }
const field = { display: 'grid', gap: 4, marginBottom: 12 }
const blank = { name: '', deviceKey: '', freeState: '', contact: '' }
const pageSize = 30
const noActivities = { items: [], hasMore: false }

type BoxAction = keyof typeof boxActionLabels
type View = 'cabinets' | 'boxes' | 'operations' | 'audit'
type Gym = { id: string; name: string; orgName: string }
type Cabinet = {
  id: string; name: string; device_key: string; free_state: string; contact: string
  enabled: boolean; verified: boolean; last_seen_at: string | null; online: boolean
  inventory_at: string | null; inventory_error: string | null
  device_state: string | null; device_state_at: string | null; device_state_error: string | null
  lockTelemetry?: boolean; availableActions: string[]
  lock_state_at: string | null; lock_state_error: string | null
  records_at: string | null; records_error: string | null
}
type Box = {
  id: string; cabinet_id: string; cabinet_name: string; lock_no: number; use_id: string | null; user_id: string | null; nickname: string | null
  vendor_state: string | null; vendor_occupied: boolean | null; unlocked: boolean | null; door_closed: boolean | null
  enabled: boolean; verified: boolean; online: boolean; ready: boolean; observed_at: string | null; lock_observed_at: string | null
  dedicated: boolean; present: boolean; vendor_box_name: string | null
  last_kind: string | null; last_result: string | null; started_at: string | null
}
type Activity = {
  source: keyof typeof sources; record_id: string; cabinet_id: string; cabinet_name: string; box_no: string | null
  occurred_at: string | null; actor: string | null; admin_id: string | null; kind: string | null; state: string; detail: string | null
}
type Overview = { mqttConfigured: boolean; vendorProtocol: boolean; writesConfigured: boolean; cabinets: Cabinet[]; boxes: Box[]; timezone: string }
type History<T> = { items: T[]; hasMore: boolean }
type CabinetForm = typeof blank & { id?: string }
type SyncResult = { connected: boolean; boxes: boolean; locks: boolean; state: boolean; records: boolean }
type RecordsResult = { received: number; nextPage: number | null; error: string | null }

function readFilters(params: URLSearchParams) {
  return {
    gym: params.get('gym') || '', cabinet: params.get('cabinet') || '',
    deviceKey: params.get('deviceKey') || '', box: params.get('box') || '', state: params.get('state') || '',
  }
}

function lockerLink(view: 'boxes' | 'operations', gym: string, cabinet: string, box?: number) {
  const params = new URLSearchParams({ gym, cabinet })
  if (box != null) params.set('box', String(box))
  return '/store-lockers/' + view + '?' + params
}

export default function StoreLockers({ view = 'cabinets' }: { view?: View }) {
  const role = useAdminStore(s => s.admin?.role)
  const canConfigure = role === 'super' || role === 'org_admin'
  const [searchParams, setSearchParams] = useSearchParams()
  const filters = readFilters(searchParams)
  const [draft, setDraft] = useState(filters)
  const [gyms, setGyms] = useState<Gym[]>([])
  const [loadingGyms, setLoadingGyms] = useState(true)
  const [draftCabinets, setDraftCabinets] = useState<{ gym: string; cabinets: Cabinet[] }>()
  const [overview, setOverview] = useState<{ gym: string; data: Overview }>()
  const [operations, setOperations] = useState<History<Activity>>(noActivities)
  const [audit, setAudit] = useState<History<DeviceAudit>>(noActivities)
  const [page, setPage] = useState(0)
  const [version, setVersion] = useState(0)
  const [loading, setLoading] = useState(false)
  const [loadingRecords, setLoadingRecords] = useState(false)
  const [busy, setBusy] = useState(false)
  const [running, setRunning] = useState<{ id: string; action: BoxAction }>()
  const commandPending = useRef(false)
  const [error, setError] = useState('')
  const [recordError, setRecordError] = useState('')
  const [notice, setNotice] = useState<{ text: string; type: 'success' | 'warning' }>()
  const [registration, setRegistration] = useState<CabinetForm>()
  const [assistance, setAssistance] = useState<{ box: Box; note: string; verified: boolean; release: boolean }>()
  const [mode, setMode] = useState<{ cabinet: Cabinet; enabled: boolean }>()
  const [controlBox, setControlBox] = useState<Box>()
  const [recordSync, setRecordSync] = useState<{ cabinet: Cabinet; start: string; end: string; page: number }>()
  const gym = filters.gym || gyms[0]?.id || ''
  const selectedGym = gyms.find(item => item.id === gym)
  const draftGym = draft.gym || gyms[0]?.id
  const data = overview?.gym === gym ? overview.data : undefined
  const showLockTelemetry = data?.cabinets.some(cabinet => cabinet.lockTelemetry !== false) ?? true
  const reportsLockTelemetry = (cabinetId: string) => data?.cabinets.find(cabinet => cabinet.id === cabinetId)?.lockTelemetry !== false
  const historyView = view === 'operations' || view === 'audit'
  const time = (value: string | null) => {
    if (!value || !dayjs(value).isValid()) return '—'
    const parsed = dayjs(value)
    return (data?.timezone ? parsed.tz(data.timezone) : parsed).format('YYYY-MM-DD HH:mm:ss')
  }

  useEffect(() => {
    setDraft(readFilters(searchParams))
    setPage(0)
    setNotice(undefined)
  }, [searchParams])

  useEffect(() => {
    let disposed = false
    adminApi.gyms().then(result => {
      if (!disposed) setGyms(result)
    }).catch(() => {
      if (!disposed) setError('门店加载失败')
    }).finally(() => {
      if (!disposed) setLoadingGyms(false)
    })
    return () => { disposed = true }
  }, [])

  useEffect(() => {
    if (!selectedGym) return
    const controller = new AbortController()
    setLoading(true)
    http.get<Overview>(api + gym, { params: { includeHistory: false }, signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return
      setOverview({ gym, data: result })
      setError('')
    }).catch(() => {
      if (!controller.signal.aborted) setError('储物柜状态加载失败')
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [selectedGym, gym, version])

  useEffect(() => {
    if (!draftGym || draftGym === gym) return
    const controller = new AbortController()
    http.get<Overview>(api + draftGym, { params: { includeHistory: false }, signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setDraftCabinets({ gym: draftGym, cabinets: result.cabinets })
    }).catch(() => {
      // The common HTTP handler displays the server error.
    })
    return () => controller.abort()
  }, [draftGym, gym])

  const { cabinet, box, state } = filters
  useEffect(() => {
    if (!selectedGym || !historyView) return
    const controller = new AbortController()
    setLoadingRecords(true)
    setRecordError('')
    const config = { signal: controller.signal, params: { cabinet: cabinet || undefined, offset: page * pageSize } }
    const request = view === 'operations'
      ? http.get<History<Activity>>(api + gym + '/operations', { ...config, params: { ...config.params, box: box || undefined } })
        .then(result => { if (!controller.signal.aborted) setOperations(result) })
      : http.get<History<DeviceAudit>>(api + gym + '/audit', { ...config, params: { ...config.params, state: state || undefined } })
        .then(result => { if (!controller.signal.aborted) setAudit(result) })
    request.catch(() => {
      if (!controller.signal.aborted) setRecordError('操作记录加载失败')
    }).finally(() => {
      if (!controller.signal.aborted) setLoadingRecords(false)
    })
    return () => controller.abort()
  }, [selectedGym, gym, historyView, view, cabinet, box, state, page, version])

  useEffect(() => {
    if (!selectedGym || historyView) return
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') setVersion(value => value + 1)
    }, 20000)
    return () => window.clearInterval(interval)
  }, [selectedGym, historyView])

  function query(values: ReturnType<typeof readFilters>) {
    setPage(0)
    setOperations(noActivities)
    setAudit(noActivities)
    setVersion(value => value + 1)
    const params = new URLSearchParams()
    Object.entries(values).forEach(([key, value]) => { if (value.trim()) params.set(key, value.trim()) })
    setSearchParams(params, { replace: true })
  }

  async function mutate(action: () => Promise<unknown>, message: string, done: () => void) {
    setBusy(true)
    setNotice(undefined)
    try {
      await action()
      setNotice({ text: message, type: 'success' })
      done()
      setVersion(value => value + 1)
    } catch {
      // The common HTTP handler displays the server error.
    } finally {
      setBusy(false)
    }
  }

  function register() {
    if (!registration) return
    const { id, ...input } = registration
    const address = api + gym + '/cabinets'
    void mutate(() => id ? http.put(address + '/' + id, input) : http.post(address, input),
      id ? '修改已保存' : '设备已新增，可同步刷新箱格', () => setRegistration(undefined))
  }

  function editCabinet(item: Cabinet) {
    setRegistration({ id: item.id, name: item.name, deviceKey: item.device_key,
      freeState: item.free_state, contact: item.contact })
  }

  async function runBoxAction(row: Box, action: BoxAction) {
    if (commandPending.current) return
    commandPending.current = true
    setRunning({ id: row.id, action })
    setNotice(undefined)
    const label = boxActionLabels[action]
    try {
      const result = await http.post<DeviceActionResult>(api + gym + '/cabinets/' + row.cabinet_id + '/actions', {
        requestId: crypto.randomUUID(), action, locks: [row.lock_no], note: '箱格管理 · ' + label,
      })
      setNotice({ text: row.cabinet_name + ' · ' + row.lock_no + ' 号箱 · ' + label + ' · ' +
        (deviceResultLabels[result.state] || result.state), type: result.state === 'acknowledged' ? 'success' : 'warning' })
    } catch {
      // The common HTTP handler displays the server error.
    } finally {
      commandPending.current = false
      setRunning(undefined)
      setVersion(value => value + 1)
    }
  }

  async function sync(item: Cabinet) {
    setBusy(true)
    setNotice(undefined)
    try {
      const result = await http.post<SyncResult>(api + gym + '/cabinets/' + item.id + '/sync', undefined, { timeout: 45000 })
      const checks = [result.boxes && '箱格', result.locks && '锁状态', result.state && '柜机状态',
        result.records && '柜机记录'].filter(Boolean)
      setNotice({ text: result.connected ? '已收到柜机回包' + (checks.length ? '，已同步 ' + checks.join('、') : '，请查看同步状态')
        : '柜机暂未回包，请查看各项同步状态', type: result.connected ? 'success' : 'warning' })
      setVersion(value => value + 1)
    } catch {
      // The common HTTP handler displays the server error.
    } finally {
      setBusy(false)
    }
  }

  async function syncHistory() {
    if (!recordSync) return
    const { cabinet, ...range } = recordSync
    setBusy(true)
    setNotice(undefined)
    try {
      const result = await http.post<RecordsResult>(api + gym + '/cabinets/' + cabinet.id + '/records/sync',
        { ...range, start: range.start || null, end: range.end || null }, { timeout: 45000 })
      setNotice({ text: '本轮收到 ' + result.received + ' 条柜机记录' + (result.error ? '，' + result.error : ''),
        type: result.error ? 'warning' : 'success' })
      setRecordSync(result.nextPage == null ? undefined : { ...recordSync, page: result.nextPage })
      setVersion(value => value + 1)
    } catch {
      // The common HTTP handler displays the server error.
    } finally {
      setBusy(false)
    }
  }

  const observation = (at: string | null, issue: string | null) => <>
    {time(at)}
    {issue && <><br /><Tag color="orange">{issue}</Tag></>}
  </>
  const rowActions = (row: Box) => {
    const owner = data?.cabinets.find(item => item.id === row.cabinet_id)
    const available = owner?.availableActions || []
    return <Space wrap size={4} className="admin-door-commands">
      {canConfigure && (Object.entries(boxActionLabels) as [BoxAction, string][]).map(([action, label]) =>
        <Button key={action} type="link" size="small" loading={running?.id === row.id && running.action === action}
          disabled={Boolean(running) || busy || !row.present || !data?.mqttConfigured || !available.includes(action)}
          onClick={() => void runBoxAction(row, action)}>{label}</Button>)}
      <Link to={lockerLink('operations', gym, row.cabinet_id, row.lock_no)}>日志</Link>
      {canConfigure && available.some(action => !Object.hasOwn(boxActionLabels, action)) &&
        <Button type="link" size="small" disabled={busy || !!running || !row.present || !data?.mqttConfigured}
          onClick={() => setControlBox(row)}>设备操作</Button>}
      {row.use_id && <Button type="link" size="small" disabled={busy || !!running} onClick={() =>
        setAssistance({ box: row, note: '', verified: false, release: false })}>登记现场处置</Button>}
    </Space>
  }

  const boxColumns: TableColumnsType<Box> = [
    { title: '柜机', dataIndex: 'cabinet_name' },
    { title: '箱格', render: (_, row) => row.vendor_box_name ? row.lock_no + ' · ' + row.vendor_box_name : row.lock_no },
    { title: '使用状态', render: (_, row) => row.use_id ? <Tag color="blue">使用中</Tag> :
      !row.present ? <Tag color="orange">清单未发现</Tag> : !row.dedicated ? <Tag>仅监控</Tag> :
      row.ready && row.enabled && row.verified ? <Tag color="green">空闲</Tag> : <Tag>暂不可分配</Tag> },
    { title: '使用人', render: (_, row) => row.use_id ? row.nickname || '训练用户' : '—' },
    { title: '柜机状态', render: (_, row) => row.online ? <>
      {row.vendor_state || '未知'}{row.vendor_occupied ? ' · 柜机占用' : ''}
    </> : '离线或数据过期' },
    ...(showLockTelemetry ? [{ title: '门 / 锁', render: (_: unknown, row: Box) =>
      !reportsLockTelemetry(row.cabinet_id) ? '—' :
      !row.lock_observed_at ? '待核实' : [
      row.door_closed == null ? '门位未知' : row.door_closed ? '已关门' : '门未关',
      row.unlocked == null ? '锁状态未知' : row.unlocked ? '已解锁' : '已锁定',
    ].join(' / ') + ' · ' + time(row.lock_observed_at) }] : []),
    { title: '最近存取', render: (_, row) => row.last_kind && row.last_result ?
      <Tag color={row.last_result === 'unknown' ? 'orange' : undefined}>{kindLabels[row.last_kind]} · {resultLabels[row.last_result]}</Tag> : '—' },
    { title: '最近同步', render: (_, row) => time(row.observed_at) },
    { title: '操作', fixed: 'right', width: canConfigure ? 224 : 118, render: (_, row) => rowActions(row) },
  ]

  const operationColumns: TableColumnsType<Activity> = [
    { title: '操作时间', dataIndex: 'occurred_at', width: 176, render: value => value || '—' },
    { title: '柜机', dataIndex: 'cabinet_name' },
    { title: '箱格', dataIndex: 'box_no', render: value => value || '—' },
    { title: '操作', render: (_, row) => row.kind ? kindLabels[row.kind] || deviceActionLabels[row.kind] || row.kind : '—' },
    { title: '结果', render: (_, row) => <Tag color={row.state === 'unknown' ? 'orange' : row.state === 'rejected' ? 'red' : undefined}>
      {row.source === 'control' ? deviceResultLabels[row.state] || row.state : row.source === 'device' ? '已记录' : resultLabels[row.state] || row.state}
    </Tag> },
    { title: '来源', render: (_, row) => sources[row.source] },
    { title: '使用人 / 操作人', render: (_, row) => row.actor || row.admin_id || '—' },
    { title: '说明 / 核验方式', dataIndex: 'detail', render: value => value || '—' },
    { title: '记录号', dataIndex: 'record_id', ellipsis: true, width: 150 },
  ]

  const boxQuery = filters.box.toLowerCase()
  const cabinets = (data?.cabinets || []).filter(item => (!cabinet || item.id === cabinet)
    && item.device_key.toLowerCase().includes(filters.deviceKey.toLowerCase()))
  const boxes = (data?.boxes || []).filter(row => (!cabinet || row.cabinet_id === cabinet)
    && (!boxQuery || String(row.lock_no) === boxQuery || row.vendor_box_name?.toLowerCase().includes(boxQuery)))
  const hasMore = view === 'audit' ? audit.hasMore : operations.hasMore
  const listLoading = loadingGyms || (historyView ? loadingRecords : loading)
  const unavailable = loadingGyms || busy || !!running
  const choices = draftGym === gym ? data?.cabinets : draftCabinets?.gym === draftGym ? draftCabinets?.cabinets : undefined
  const cabinetChoices = (choices || []).map(item => ({ label: item.name, value: item.id }))

  return <div className="admin-view-body">
    <form className="admin-filters" onSubmit={event => { event.preventDefault(); query({ ...draft, gym: draftGym || '' }) }}>
      <div className="admin-filter-field">
        <label htmlFor="locker-gym">门店</label>
        <Select id="locker-gym" value={draftGym} options={gyms.map(item => ({ label: item.orgName + ' · ' + item.name, value: item.id }))}
          style={{ width: 220 }} placeholder="选择门店" showSearch optionFilterProp="label" disabled={unavailable}
          onChange={value => setDraft({ ...draft, gym: value, cabinet: '', box: '' })} />
      </div>
      <div className="admin-filter-field">
        <label htmlFor="locker-cabinet">柜机</label>
        <Select id="locker-cabinet" value={draft.cabinet || undefined} options={cabinetChoices} style={{ width: 160 }}
          disabled={unavailable || !draftGym} allowClear showSearch optionFilterProp="label" placeholder="全部柜机"
          onChange={value => setDraft({ ...draft, cabinet: value || '', box: '' })} />
      </div>
      {view === 'cabinets' && <div className="admin-filter-field">
        <label htmlFor="locker-device">设备标识</label>
        <Input id="locker-device" style={{ width: 160 }} allowClear placeholder="输入设备标识" value={draft.deviceKey}
          onChange={event => setDraft({ ...draft, deviceKey: event.target.value })} />
      </div>}
      {(view === 'boxes' || view === 'operations') && <div className="admin-filter-field">
        <label htmlFor="locker-box">箱格</label>
        <Input id="locker-box" style={{ width: 145 }} allowClear value={draft.box} maxLength={view === 'operations' ? 9 : 120}
          placeholder={view === 'operations' ? '输入箱号' : '输入箱号或名称'}
          inputMode={view === 'operations' ? 'numeric' : undefined} pattern={view === 'operations' ? '[1-9][0-9]{0,8}' : undefined}
          onChange={event => setDraft({ ...draft, box: event.target.value })} />
      </div>}
      {view === 'audit' && <div className="admin-filter-field">
        <label htmlFor="locker-state">结果</label>
        <Select id="locker-state" style={{ width: 148 }} allowClear value={draft.state || undefined} placeholder="全部结果"
          options={Object.entries(deviceResultLabels).map(([value, label]) => ({ value, label }))}
          onChange={value => setDraft({ ...draft, state: value || '' })} />
      </div>}
      <div className="admin-filter-actions">
        <Button type="primary" htmlType="submit" loading={listLoading} disabled={!draftGym || unavailable}>查询</Button>
        <Button disabled={unavailable} onClick={() => query(readFilters(new URLSearchParams()))}>重置</Button>
      </div>
    </form>
    {error && <Alert type="error" title={error} />}
    {!loadingGyms && filters.gym && !selectedGym && <Alert type="error" title="该门店不可访问，请重新选择门店" />}
    {recordError && <Alert type="error" title={recordError} />}
    {notice && <Alert type={notice.type} title={notice.text} />}
    {data && !data.mqttConfigured && !historyView && <Alert type="warning" title="尚未配置储物柜 MQTT 连接" />}
    {view === 'cabinets' && canConfigure && <div className="admin-actions">
      <Button type="primary" disabled={!selectedGym || unavailable} onClick={() => setRegistration(blank)}>新增设备</Button>
    </div>}
    {view === 'cabinets' && <Table<Cabinet> aria-label="柜机列表" rowKey="id" loading={listLoading} dataSource={cabinets}
      size="middle" pagination={{ pageSize: 20, hideOnSinglePage: true }} scroll={{ x: 1340 }} locale={{ emptyText: '暂无匹配柜机' }} columns={[
        { title: '柜机', dataIndex: 'name' },
        { title: '设备标识', dataIndex: 'device_key' },
        { title: '在线状态', render: (_, item) => <Tag color={item.online ? 'green' : undefined}>{item.online ? '在线' : '离线或数据过期'}</Tag> },
        { title: '存物服务', render: (_, item) => item.enabled ? '已开放' : item.verified ? '已暂停' : '待联调' },
        { title: '最后回包', render: (_, item) => time(item.last_seen_at) },
        { title: '柜机工作状态', render: (_, item) => <>{item.device_state || '未知'}<br />
          {observation(item.device_state_at, item.device_state_error)}</> },
        { title: '箱格同步', render: (_, item) => observation(item.inventory_at, item.inventory_error) },
        ...(showLockTelemetry ? [{ title: '锁状态', render: (_: unknown, item: Cabinet) => item.lockTelemetry !== false
          ? observation(item.lock_state_at, item.lock_state_error) : '—' }] : []),
        { title: '记录同步', render: (_, item) => observation(item.records_at, item.records_error) },
        { title: '操作', fixed: 'right', width: 224, render: (_, item) => <Space wrap size={4} className="admin-door-commands">
          <Button type="link" size="small" disabled={busy || !data?.mqttConfigured} onClick={() => void sync(item)}>同步刷新</Button>
          {canConfigure && <Button type="link" size="small" disabled={busy} onClick={() => editCabinet(item)}>修改</Button>}
          {canConfigure && <Button type="link" size="small" disabled={busy || !item.enabled && !data?.writesConfigured}
            onClick={() => setMode({ cabinet: item, enabled: !item.enabled })}>
            {item.enabled ? '暂停' : '确认并开放存物'}
          </Button>}
          <Link to={lockerLink('boxes', gym, item.id)}>箱格管理</Link>
          {data?.vendorProtocol && <Button type="link" size="small" disabled={busy || !data.mqttConfigured}
            onClick={() => setRecordSync({ cabinet: item, start: '', end: '', page: 0 })}>补同步记录</Button>}
        </Space> },
      ]} />}
    {view === 'boxes' && <Table<Box> aria-label="箱格管理" rowKey="id" loading={listLoading} dataSource={boxes}
      columns={boxColumns} size="middle" scroll={{ x: showLockTelemetry ? 1100 : 850 }}
      pagination={{ pageSize: 20, hideOnSinglePage: true }} locale={{ emptyText: '暂无匹配箱格' }} />}
    {view === 'operations' && <Table<Activity> aria-label="柜机操作记录"
      rowKey={row => row.source + '/' + row.cabinet_id + '/' + row.record_id} loading={listLoading}
      dataSource={selectedGym && !recordError ? operations.items : []} columns={operationColumns} size="middle" scroll={{ x: 1160 }}
      pagination={false} locale={{ emptyText: '暂无柜机操作记录' }} />}
    {view === 'audit' && <DeviceAuditTable rows={selectedGym && !recordError ? audit.items : []}
      loading={listLoading} canConfigure={canConfigure} base={api + gym} onChanged={() => setVersion(value => value + 1)} />}
    {historyView && (page > 0 || hasMore) && <div className="admin-filter-actions">
      <Button disabled={page === 0 || listLoading} onClick={() => setPage(value => value - 1)}>上一页</Button>
      <span>第 {page + 1} 页</span>
      <Button disabled={!hasMore || listLoading || !!recordError} onClick={() => setPage(value => value + 1)}>下一页</Button>
    </div>}
    {controlBox && <DeviceActionsDialog cabinet={controlBox.cabinet_name}
      initialLock={controlBox.lock_no}
      endpoint={api + gym + '/cabinets/' + controlBox.cabinet_id + '/actions'}
      boxes={(data?.boxes || []).filter(row => row.cabinet_id === controlBox.cabinet_id && row.present)
        .map(row => ({ value: row.lock_no, label: row.lock_no + ' · ' + (row.vendor_box_name || '箱格') }))}
      onClose={() => setControlBox(undefined)} onChanged={() => setVersion(value => value + 1)} />}
    {recordSync && <Modal open title={'补同步柜机记录 · ' + recordSync.cabinet.name}
      onCancel={() => setRecordSync(undefined)} onOk={() => void syncHistory()} confirmLoading={busy}
      okText={recordSync.page ? '继续下一批' : '开始同步'}
      okButtonProps={{ disabled: Boolean(recordSync.start) !== Boolean(recordSync.end) || recordSync.start > recordSync.end }}>
      <p>日期留空时从柜机现有历史记录开始读取。</p>
      <label style={field}>开始日期<Input type="date" value={recordSync.start}
        onChange={event => setRecordSync({ ...recordSync, start: event.target.value, page: 0 })} /></label>
      <label style={field}>结束日期<Input type="date" value={recordSync.end}
        onChange={event => setRecordSync({ ...recordSync, end: event.target.value, page: 0 })} /></label>
      {recordSync.page > 0 && <p>将从柜机记录第 {recordSync.page + 1} 页继续读取。</p>}
    </Modal>}
    {registration && <Modal open title={registration.id ? '修改柜机' : '新增设备'}
      onCancel={() => setRegistration(undefined)} onOk={register}
      confirmLoading={busy} okText={registration.id ? '保存' : '新增'}
      okButtonProps={{ disabled: ![registration.name, registration.deviceKey, registration.freeState, registration.contact].every(value => value.trim()) }}>
      <label style={field}>门店<Input value={selectedGym?.name || ''} readOnly /></label>
      <label style={field}>柜机名称<Input value={registration.name} maxLength={100} onChange={e => setRegistration({ ...registration, name: e.target.value })} /></label>
      <label style={field}>MQTT 设备标识<Input value={registration.deviceKey} maxLength={80} onChange={e => setRegistration({ ...registration, deviceKey: e.target.value })} /></label>
      <label style={field}>厂家确认的空闲状态值<Input value={registration.freeState} maxLength={40} onChange={e => setRegistration({ ...registration, freeState: e.target.value })} /></label>
      <label style={field}>门店协助联系方式<Input value={registration.contact} maxLength={160} onChange={e => setRegistration({ ...registration, contact: e.target.value })} /></label>
    </Modal>}
    {mode && <Modal open title={mode.enabled ? '确认联调并开放存物' : '暂停存物'} onCancel={() => setMode(undefined)}
      confirmLoading={busy} okText={mode.enabled ? '确认并开放' : '暂停存物'} onOk={() => void mutate(
        () => http.put(api + gym + '/cabinets/' + mode.cabinet.id + '/mode', { verified: true, enabled: mode.enabled }),
        mode.enabled ? '已开放存物' : '已暂停存物', () => setMode(undefined))}>
      {mode.enabled
        ? <p>{mode.cabinet.lockTelemetry === false
          ? '请确认 ' + mode.cabinet.name + ' 已通过单格开箱和空闲归还验收，且柜机自助入口不会分配 Fitbest 专用箱格。'
          : '请确认 ' + mode.cabinet.name + ' 已通过指定单格开箱、门位、过期指令和现场入口隔离验收。'}</p>
        : <p>暂停 {mode.cabinet.name} 的新箱格分配。正在使用的用户仍可取物。</p>}
    </Modal>}
    {assistance && <Modal open title="登记现场处置" onCancel={() => setAssistance(undefined)} confirmLoading={busy}
      okText="保存" okButtonProps={{ disabled: !assistance.verified || !assistance.note.trim() }}
      onOk={() => void mutate(() => http.post(api + gym + '/uses/' + assistance.box.use_id + '/assist', {
        note: assistance.note, identityVerified: assistance.verified, release: assistance.release,
      }), '现场处置已登记', () => setAssistance(undefined))}>
      <p>{assistance.box.cabinet_name} · {assistance.box.lock_no} 号 · {assistance.box.nickname || '训练用户'}</p>
      <div style={{ display: 'grid', gap: 12 }}>
        <Checkbox checked={assistance.verified} onChange={e => setAssistance({ ...assistance, verified: e.target.checked })}>已核对使用人身份和箱格</Checkbox>
        <Checkbox checked={assistance.release} onChange={e => setAssistance({ ...assistance, release: e.target.checked })}>
          {reportsLockTelemetry(assistance.box.cabinet_id) ? '已现场确认箱格清空且关门，释放箱格' : '已现场确认箱格清空，释放箱格'}
        </Checkbox>
        <label style={field}>处置说明<Input.TextArea maxLength={300} value={assistance.note} onChange={e => setAssistance({ ...assistance, note: e.target.value })} /></label>
      </div>
    </Modal>}
  </div>
}
