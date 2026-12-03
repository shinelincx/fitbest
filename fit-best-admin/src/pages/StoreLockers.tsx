import { useEffect, useState } from 'react'
import { Alert, Button, Checkbox, Input, Modal, Select, Table, Tag } from 'antd'
import type { TableColumnsType } from 'antd'
import http from '@/api/http'
import { adminApi } from '@/api/admin'
import { useAdminStore } from '@/store/admin'
import { DeviceActionsDialog, DeviceAuditTable } from './LockerDeviceOperations'
import type { DeviceAudit } from './LockerDeviceOperations'

const api = '/admin/lockers/gyms/'
const kindLabels: Record<string, string> = { deposit: '存物', add: '补放', pickup: '取物', finish: '确认取完', assist: '现场处置' }
const resultLabels: Record<string, string> = {
  pending: '确认中', opened: '已开柜', acknowledged: '柜机已受理', not_opened: '未开柜', unknown: '待核实', recorded: '已登记',
}
const toolbar = { display: 'flex', flexWrap: 'wrap' as const, gap: 12, alignItems: 'center' as const }
const field = { display: 'grid', gap: 4, marginBottom: 12 }
const time = (value: string | null) => value ? new Date(value).toLocaleString() : '—'
const blank = { name: '', deviceKey: '', freeState: '', contact: '', locks: '' }

type Gym = { id: string; name: string; orgName: string }
type Cabinet = {
  id: string; name: string; device_key: string; free_state: string; contact: string
  enabled: boolean; verified: boolean; last_seen_at: string | null; online: boolean
  inventory_at: string | null; inventory_error: string | null
  device_state: string | null; device_state_at: string | null; device_state_error: string | null
  lockTelemetry?: boolean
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
type Operation = {
  id: string; cabinet_name: string; lock_no: number; nickname: string | null; kind: string; state: string
  started_at: string; completed_at: string | null; admin_id: string | null; note: string | null
}
type DeviceRecord = {
  record_id: string; cabinet_id: string; cabinet_name: string; lock_no: number | null; box_name: string | null
  vendor_box_id: string | null; kind: string | null; verification: string | null
  vendor_user_name: string | null; reported_time: string | null; imported_at: string
}
type Overview = {
  mqttConfigured: boolean; vendorProtocol: boolean; writesConfigured: boolean
  cabinets: Cabinet[]; boxes: Box[]; operations: Operation[]; deviceRecords: DeviceRecord[]; controlAudit: DeviceAudit[]
}
type CabinetForm = typeof blank & { id?: string }
type SyncResult = { connected: boolean; boxes: boolean; locks: boolean; state: boolean; records: boolean }
type RecordsResult = { received: number; nextPage: number | null; error: string | null }

export default function StoreLockers() {
  const role = useAdminStore(s => s.admin?.role)
  const canConfigure = role === 'super' || role === 'org_admin'
  const [gyms, setGyms] = useState<Gym[]>([])
  const [gym, selectGym] = useState('')
  const [overview, setOverview] = useState<{ gym: string; data: Overview }>()
  const [page, setPage] = useState(0)
  const [devicePage, setDevicePage] = useState(0)
  const [auditPage, setAuditPage] = useState(0)
  const [view, setView] = useState<'boxes' | 'operations'>('boxes')
  const [version, setVersion] = useState(0)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState<{ text: string; type: 'success' | 'warning' }>()
  const [registration, setRegistration] = useState<CabinetForm>()
  const [assistance, setAssistance] = useState<{ box: Box; note: string; verified: boolean; release: boolean }>()
  const [mode, setMode] = useState<{ cabinet: Cabinet; enabled: boolean }>()
  const [controlCabinet, setControlCabinet] = useState<Cabinet>()
  const [recordSync, setRecordSync] = useState<{ cabinet: Cabinet; start: string; end: string; page: number }>()
  const data = overview?.gym === gym ? overview.data : undefined
  const showLockTelemetry = data?.cabinets.some(cabinet => cabinet.lockTelemetry !== false) ?? true
  const reportsLockTelemetry = (cabinetId: string) => data?.cabinets.find(cabinet => cabinet.id === cabinetId)?.lockTelemetry !== false

  useEffect(() => {
    let disposed = false
    adminApi.gyms().then(result => {
      if (disposed) return
      setGyms(result)
      selectGym(result[0]?.id || '')
      if (!result.length) setLoading(false)
    }).catch(() => {
      if (!disposed) {
        setError('门店加载失败')
        setLoading(false)
      }
    })
    return () => { disposed = true }
  }, [])

  useEffect(() => {
    if (!gym) return
    const controller = new AbortController()
    setLoading(true)
    http.get<Overview>(api + gym, { params: { offset: page * 30, deviceOffset: devicePage * 30, auditOffset: auditPage * 30 },
      signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) {
        setOverview({ gym, data: result })
        setError('')
      }
    }).catch(() => {
      if (!controller.signal.aborted) setError('储物柜状态加载失败')
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [gym, page, devicePage, auditPage, version])

  useEffect(() => {
    if (!gym || page > 0 || devicePage > 0 || auditPage > 0) return
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') setVersion(value => value + 1)
    }, 20000)
    return () => window.clearInterval(interval)
  }, [gym, page, devicePage, auditPage])

  async function mutate(action: () => Promise<unknown>, message: string, done: () => void) {
    setBusy(true)
    setNotice(undefined)
    try {
      await action()
      setNotice({ text: message, type: 'success' })
      done()
      setVersion(value => value + 1)
    } catch {
      // The existing HTTP client displays the server error.
    } finally {
      setBusy(false)
    }
  }

  function register() {
    if (!registration) return
    const { locks, id, ...rest } = registration
    const numbers = locks.trim().split(/[\s,，、]+/).filter(Boolean)
    if (numbers.some(value => !/^[1-9][0-9]{0,8}$/.test(value))) {
      setError('请输入以逗号或空格分隔的正整数锁号')
      return
    }
    const input = { ...rest, locks: numbers.map(Number) }
    const address = api + gym + '/cabinets'
    void mutate(() => id ? http.put(address + '/' + id, input) : http.post(address, input),
      id ? '柜机配置已保存' : '柜机已登记，可测试连接并同步箱格', () => setRegistration(undefined))
  }

  function editCabinet(cabinet: Cabinet) {
    const locks = data?.boxes.filter(box => box.cabinet_id === cabinet.id && box.dedicated)
      .map(box => box.lock_no).join(', ') || ''
    setRegistration({ id: cabinet.id, name: cabinet.name, deviceKey: cabinet.device_key,
      freeState: cabinet.free_state, contact: cabinet.contact, locks })
  }

  async function sync(cabinet: Cabinet) {
    setBusy(true)
    setNotice(undefined)
    try {
      const result = await http.post<SyncResult>(api + gym + '/cabinets/' + cabinet.id + '/sync', undefined, { timeout: 45000 })
      const checks = [result.boxes && '箱格', result.locks && '锁状态', result.state && '柜机状态',
        result.records && '柜机记录'].filter(Boolean)
      setNotice({ text: result.connected ? '已收到柜机回包' + (checks.length ? '，已同步 ' + checks.join('、') : '，请查看同步状态')
        : '柜机暂未回包，请查看各项同步状态', type: result.connected ? 'success' : 'warning' })
      setVersion(value => value + 1)
    } catch {
      // The HTTP client reports transport errors.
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
      // The HTTP client reports transport errors.
    } finally {
      setBusy(false)
    }
  }

  const observation = (at: string | null, issue: string | null) => <>
    {time(at)}
    {issue && <><br /><Tag color="orange">{issue}</Tag></>}
  </>

  const boxColumns: TableColumnsType<Box> = [
    { title: '柜机 / 箱格', render: (_, box) => <>{box.cabinet_name} / {box.lock_no}
      {box.vendor_box_name && <><br />{box.vendor_box_name}</>}</> },
    { title: '使用状态', render: (_, box) => box.use_id ? <Tag color="blue">使用中</Tag> :
      !box.present ? <Tag color="orange">清单未发现</Tag> : !box.dedicated ? <Tag>仅监控</Tag> :
      box.ready && box.enabled && box.verified ? <Tag color="green">空闲</Tag> : <Tag>暂不可分配</Tag> },
    { title: '使用人', render: (_, box) => box.use_id ? <>{box.nickname || '训练用户'}<br /><small>{box.user_id}</small></> : '—' },
    { title: '柜机状态', render: (_, box) => box.online ? <>
      {box.vendor_state || '未知'}{box.vendor_occupied ? ' · 柜机占用' : ''}
    </> : '离线或数据过期' },
    ...(showLockTelemetry ? [{ title: '门 / 锁', render: (_: unknown, box: Box) =>
      !reportsLockTelemetry(box.cabinet_id) ? '—' :
      !box.lock_observed_at ? '待核实' : [
      box.door_closed == null ? '门位未知' : box.door_closed ? '已关门' : '门未关',
      box.unlocked == null ? '锁状态未知' : box.unlocked ? '已解锁' : '已锁定',
    ].join(' / ') + ' · ' + time(box.lock_observed_at) }] : []),
    { title: '最近操作', render: (_, box) => box.last_kind && box.last_result ?
      <Tag color={box.last_result === 'unknown' ? 'orange' : undefined}>{kindLabels[box.last_kind]} · {resultLabels[box.last_result]}</Tag> : '—' },
    { title: '最近同步', render: (_, box) => time(box.observed_at) },
    { title: '操作', render: (_, box) => box.use_id && <Button onClick={() =>
      setAssistance({ box, note: '', verified: false, release: false })}>登记现场处置</Button> },
  ]

  const operationColumns: TableColumnsType<Operation> = [
    { title: '操作时间', render: (_, row) => time(row.started_at) },
    { title: '柜机 / 箱格', render: (_, row) => row.cabinet_name + ' / ' + row.lock_no },
    { title: '使用人', render: (_, row) => row.nickname || '训练用户' },
    { title: '操作', render: (_, row) => kindLabels[row.kind] },
    { title: '结果', render: (_, row) => <Tag color={row.state === 'unknown' ? 'orange' : undefined}>{resultLabels[row.state]}</Tag> },
    { title: '记录说明', render: (_, row) => row.note || '—' },
    { title: '处置人', render: (_, row) => row.admin_id || '—' },
  ]

  const deviceColumns: TableColumnsType<DeviceRecord> = [
    { title: '设备记录时间', dataIndex: 'reported_time', render: value => value || '—' },
    { title: '柜机 / 箱格', render: (_, row) => row.cabinet_name + ' / ' + (row.lock_no ?? row.box_name ?? row.vendor_box_id ?? '—') },
    { title: '设备使用人', dataIndex: 'vendor_user_name', render: value => value || '—' },
    { title: '操作', dataIndex: 'kind', render: value => value || '—' },
    { title: '核验方式', dataIndex: 'verification', render: value => value || '—' },
    { title: '设备记录号', dataIndex: 'record_id' },
  ]

  return <div style={{ display: 'grid', minWidth: 0, gap: 16 }}>
    <div style={toolbar}>
      <label htmlFor="locker-gym">门店</label>
      <Select id="locker-gym" value={gym || undefined} style={{ minWidth: 200 }} onChange={value => {
        selectGym(value)
        setPage(0)
        setDevicePage(0)
        setAuditPage(0)
        setNotice(undefined)
        setControlCabinet(undefined)
        setRecordSync(undefined)
      }} options={gyms.map(item => ({ label: item.orgName + ' · ' + item.name, value: item.id }))} />
      <Button loading={loading} disabled={!gym} onClick={() => setVersion(value => value + 1)}>刷新状态</Button>
      {canConfigure && <Button type="primary" disabled={!gym} onClick={() => setRegistration(blank)}>登记柜机</Button>}
    </div>
    {error && <Alert type="error" title={error} />}
    {notice && <Alert type={notice.type} title={notice.text} />}
    {data && !data.mqttConfigured && <Alert type="warning" title="尚未配置储物柜 MQTT 连接" />}
    <Table<Cabinet> aria-label="柜机列表" rowKey="id" loading={loading} dataSource={data?.cabinets || []}
      size="small" pagination={false} scroll={{ x: 1130 }} columns={[
        { title: '柜机', dataIndex: 'name' },
        { title: '设备标识', dataIndex: 'device_key' },
        { title: '在线状态', render: (_, cabinet) => <Tag color={cabinet.online ? 'green' : undefined}>{cabinet.online ? '在线' : '离线或数据过期'}</Tag> },
        { title: '存物服务', render: (_, cabinet) => cabinet.enabled ? '已开放' : cabinet.verified ? '已暂停' : '待联调' },
        { title: '最后回包', render: (_, cabinet) => time(cabinet.last_seen_at) },
        { title: '柜机工作状态', render: (_, cabinet) => <>{cabinet.device_state || '未知'}<br />
          {observation(cabinet.device_state_at, cabinet.device_state_error)}</> },
        { title: '箱格同步', render: (_, cabinet) => observation(cabinet.inventory_at, cabinet.inventory_error) },
        ...(showLockTelemetry ? [{ title: '锁状态', render: (_: unknown, cabinet: Cabinet) => cabinet.lockTelemetry !== false
          ? observation(cabinet.lock_state_at, cabinet.lock_state_error) : '—' }] : []),
        { title: '记录同步', render: (_, cabinet) => observation(cabinet.records_at, cabinet.records_error) },
        { title: '操作', render: (_, cabinet) => <div style={toolbar}>
          <Button disabled={busy || !data?.mqttConfigured} onClick={() => void sync(cabinet)}>测试连接并同步</Button>
          {data?.vendorProtocol && <Button disabled={busy || !data.mqttConfigured}
            onClick={() => setRecordSync({ cabinet, start: '', end: '', page: 0 })}>补同步记录</Button>}
          {canConfigure && <Button disabled={busy} onClick={() => editCabinet(cabinet)}>配置</Button>}
          {canConfigure && data?.vendorProtocol && <Button disabled={busy || !data.mqttConfigured}
            onClick={() => setControlCabinet(cabinet)}>设备操作</Button>}
          {canConfigure && <Button disabled={busy || !cabinet.enabled && !data?.writesConfigured}
            onClick={() => setMode({ cabinet, enabled: !cabinet.enabled })}>
            {cabinet.enabled ? '暂停存物' : '确认并开放存物'}
          </Button>}
        </div> },
      ]} />
    <div style={toolbar} aria-label="储物柜数据">
      <Button type={view === 'boxes' ? 'primary' : 'default'} onClick={() => setView('boxes')}>箱格监控</Button>
      <Button type={view === 'operations' ? 'primary' : 'default'} onClick={() => setView('operations')}>开柜与处置记录</Button>
    </div>
    {view === 'boxes' ? <Table<Box> aria-label="箱格监控" rowKey="id" loading={loading}
      dataSource={data?.boxes || []} columns={boxColumns} scroll={{ x: 940 }} pagination={{ pageSize: 20 }} />
      : <>
        <h3>Fitbest 存取与处置记录</h3>
        <Table<Operation> aria-label="Fitbest 存取与处置记录" rowKey="id" loading={loading} dataSource={data?.operations || []}
          columns={operationColumns} scroll={{ x: 860 }} pagination={false} />
        <div style={toolbar}>
          <Button disabled={page === 0 || loading} onClick={() => setPage(value => value - 1)}>上一页</Button>
          <Button disabled={data?.operations.length !== 30 || loading} onClick={() => setPage(value => value + 1)}>下一页</Button>
        </div>
        <h3>柜机开箱记录</h3>
        <Table<DeviceRecord> aria-label="柜机开箱记录" rowKey={row => row.cabinet_id + '/' + row.record_id} loading={loading}
          dataSource={data?.deviceRecords || []} columns={deviceColumns} scroll={{ x: 840 }} pagination={false} />
        <div style={toolbar}>
          <Button disabled={devicePage === 0 || loading} onClick={() => setDevicePage(value => value - 1)}>上一页柜机记录</Button>
          <Button disabled={data?.deviceRecords?.length !== 30 || loading} onClick={() => setDevicePage(value => value + 1)}>下一页柜机记录</Button>
        </div>
        <h3>后台设备操作审计</h3>
        <DeviceAuditTable rows={data?.controlAudit || []} loading={loading} canConfigure={canConfigure}
          base={api + gym} onChanged={() => setVersion(value => value + 1)} />
        <div style={toolbar}>
          <Button disabled={auditPage === 0 || loading} onClick={() => setAuditPage(value => value - 1)}>上一页设备审计</Button>
          <Button disabled={data?.controlAudit?.length !== 30 || loading} onClick={() => setAuditPage(value => value + 1)}>下一页设备审计</Button>
        </div>
      </>}
    {controlCabinet && <DeviceActionsDialog cabinet={controlCabinet.name}
      singleBox={controlCabinet.lockTelemetry === false}
      endpoint={api + gym + '/cabinets/' + controlCabinet.id + '/actions'}
      boxes={(data?.boxes || []).filter(box => box.cabinet_id === controlCabinet.id && box.present)
        .map(box => ({ value: box.lock_no, label: box.lock_no + ' · ' + (box.vendor_box_name || '箱格') }))}
      onClose={() => setControlCabinet(undefined)} onChanged={() => setVersion(value => value + 1)} />}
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
    {registration && <Modal open title={registration.id ? '编辑柜机配置' : '登记柜机'}
      onCancel={() => setRegistration(undefined)} onOk={register}
      confirmLoading={busy} okText={registration.id ? '保存' : '登记'}>
      <label style={field}>柜机名称<Input value={registration.name} maxLength={100} onChange={e => setRegistration({ ...registration, name: e.target.value })} /></label>
      <label style={field}>MQTT 设备标识<Input value={registration.deviceKey} maxLength={80} onChange={e => setRegistration({ ...registration, deviceKey: e.target.value })} /></label>
      <label style={field}>厂家确认的空闲状态值<Input value={registration.freeState} maxLength={40} onChange={e => setRegistration({ ...registration, freeState: e.target.value })} /></label>
      <label style={field}>门店协助联系方式<Input value={registration.contact} maxLength={160} onChange={e => setRegistration({ ...registration, contact: e.target.value })} /></label>
      <label style={field}>Fitbest 专用锁号<Input value={registration.locks} placeholder="可先留空，测试连接后再划定" onChange={e => setRegistration({ ...registration, locks: e.target.value })} /></label>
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
