import { useEffect, useState } from 'react'
import { Alert, Button, Checkbox, Input, Modal, Select, Table, Tag } from 'antd'
import type { TableColumnsType } from 'antd'
import http from '@/api/http'
import { adminApi } from '@/api/admin'
import { useAdminStore } from '@/store/admin'

const api = '/admin/lockers/gyms/'
const kindLabels: Record<string, string> = { deposit: '存物', add: '补放', pickup: '取物', finish: '确认取完', assist: '现场处置' }
const resultLabels: Record<string, string> = { pending: '确认中', opened: '已开柜', not_opened: '未开柜', unknown: '待核实', recorded: '已登记' }
const toolbar = { display: 'flex', flexWrap: 'wrap' as const, gap: 12, alignItems: 'center' as const }
const field = { display: 'grid', gap: 4, marginBottom: 12 }
const time = (value: string | null) => value ? new Date(value).toLocaleString() : '—'
const blank = { name: '', deviceKey: '', freeState: '', contact: '', locks: '' }

type Gym = { id: string; name: string; orgName: string }
type Cabinet = { id: string; name: string; device_key: string; enabled: boolean; verified: boolean; last_seen_at: string | null; online: boolean }
type Box = {
  id: string; cabinet_name: string; lock_no: number; use_id: string | null; user_id: string | null; nickname: string | null
  vendor_state: string | null; vendor_occupied: boolean | null; unlocked: boolean | null; door_closed: boolean | null
  enabled: boolean; verified: boolean; online: boolean; ready: boolean; observed_at: string | null
  last_kind: string | null; last_result: string | null; started_at: string | null
}
type Operation = {
  id: string; cabinet_name: string; lock_no: number; nickname: string | null; kind: string; state: string
  started_at: string; completed_at: string | null; admin_id: string | null; note: string | null
}
type Overview = { mqttConfigured: boolean; cabinets: Cabinet[]; boxes: Box[]; operations: Operation[] }

export default function StoreLockers() {
  const role = useAdminStore(s => s.admin?.role)
  const canConfigure = role === 'super' || role === 'org_admin'
  const [gyms, setGyms] = useState<Gym[]>([])
  const [gym, selectGym] = useState('')
  const [overview, setOverview] = useState<{ gym: string; data: Overview }>()
  const [page, setPage] = useState(0)
  const [view, setView] = useState<'boxes' | 'operations'>('boxes')
  const [version, setVersion] = useState(0)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [registration, setRegistration] = useState<typeof blank>()
  const [assistance, setAssistance] = useState<{ box: Box; note: string; verified: boolean; release: boolean }>()
  const [mode, setMode] = useState<{ cabinet: Cabinet; enabled: boolean }>()
  const data = overview?.gym === gym ? overview.data : undefined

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
    http.get<Overview>(api + gym, { params: { offset: page * 30 }, signal: controller.signal }).then(result => {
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
  }, [gym, page, version])

  useEffect(() => {
    if (!gym || page > 0) return
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') setVersion(value => value + 1)
    }, 20000)
    return () => window.clearInterval(interval)
  }, [gym, page])

  async function mutate(action: () => Promise<unknown>, message: string, done: () => void) {
    setBusy(true)
    setNotice('')
    try {
      await action()
      setNotice(message)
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
    const { locks, ...rest } = registration
    const numbers = locks.trim().split(/[\s,，、]+/)
    if (numbers.some(value => !/^[1-9][0-9]{0,8}$/.test(value))) {
      setError('请输入以逗号或空格分隔的正整数锁号')
      return
    }
    void mutate(() => http.post(api + gym + '/cabinets', { ...rest, locks: numbers.map(Number) }),
      '柜机已登记，等待联调确认', () => setRegistration(undefined))
  }

  const boxColumns: TableColumnsType<Box> = [
    { title: '柜机 / 箱格', render: (_, box) => box.cabinet_name + ' / ' + box.lock_no },
    { title: '使用状态', render: (_, box) => box.use_id ? <Tag color="blue">使用中</Tag> :
      box.ready && box.enabled && box.verified ? <Tag color="green">空闲</Tag> : <Tag>暂不可用</Tag> },
    { title: '使用人', render: (_, box) => box.use_id ? <>{box.nickname || '训练用户'}<br /><small>{box.user_id}</small></> : '—' },
    { title: '柜机状态', render: (_, box) => box.online ? <>
      {box.vendor_state || '未知'}{box.vendor_occupied ? ' · 柜机占用' : ''}
    </> : '离线或数据过期' },
    { title: '门 / 锁', render: (_, box) => !box.online ? '待同步' : [
      box.door_closed == null ? '门位未知' : box.door_closed ? '已关门' : '门未关',
      box.unlocked == null ? '锁状态未知' : box.unlocked ? '已解锁' : '已锁定',
    ].join(' / ') },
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

  return <div style={{ display: 'grid', minWidth: 0, gap: 16 }}>
    <div style={toolbar}>
      <label htmlFor="locker-gym">门店</label>
      <Select id="locker-gym" value={gym || undefined} style={{ minWidth: 200 }} onChange={value => {
        selectGym(value)
        setPage(0)
        setNotice('')
      }} options={gyms.map(item => ({ label: item.orgName + ' · ' + item.name, value: item.id }))} />
      <Button loading={loading} disabled={!gym} onClick={() => setVersion(value => value + 1)}>刷新状态</Button>
      {canConfigure && <Button type="primary" disabled={!gym} onClick={() => setRegistration(blank)}>登记柜机</Button>}
    </div>
    {error && <Alert type="error" title={error} />}
    {notice && <Alert type="success" title={notice} />}
    {data && !data.mqttConfigured && <Alert type="warning" title="尚未配置储物柜 MQTT 连接" />}
    <Table<Cabinet> aria-label="柜机列表" rowKey="id" loading={loading} dataSource={data?.cabinets || []}
      size="small" pagination={false} scroll={{ x: 680 }} columns={[
        { title: '柜机', dataIndex: 'name' },
        { title: '设备标识', dataIndex: 'device_key' },
        { title: '在线状态', render: (_, cabinet) => <Tag color={cabinet.online ? 'green' : undefined}>{cabinet.online ? '在线' : '离线或数据过期'}</Tag> },
        { title: '存物服务', render: (_, cabinet) => cabinet.enabled ? '已开放' : cabinet.verified ? '已暂停' : '待联调' },
        { title: '最后同步', render: (_, cabinet) => time(cabinet.last_seen_at) },
        { title: '操作', render: (_, cabinet) => canConfigure && <Button
          disabled={!cabinet.enabled && !data?.mqttConfigured}
          onClick={() => setMode({ cabinet, enabled: !cabinet.enabled })}>
          {cabinet.enabled ? '暂停存物' : '确认并开放存物'}
        </Button> },
      ]} />
    <div style={toolbar} aria-label="储物柜数据">
      <Button type={view === 'boxes' ? 'primary' : 'default'} onClick={() => setView('boxes')}>箱格监控</Button>
      <Button type={view === 'operations' ? 'primary' : 'default'} onClick={() => setView('operations')}>开柜与处置记录</Button>
    </div>
    {view === 'boxes' ? <Table<Box> aria-label="箱格监控" rowKey="id" loading={loading}
      dataSource={data?.boxes || []} columns={boxColumns} scroll={{ x: 940 }} pagination={{ pageSize: 20 }} />
      : <>
        <Table<Operation> aria-label="开柜与处置记录" rowKey="id" loading={loading} dataSource={data?.operations || []}
          columns={operationColumns} scroll={{ x: 860 }} pagination={false} />
        <div style={toolbar}>
          <Button disabled={page === 0 || loading} onClick={() => setPage(value => value - 1)}>上一页</Button>
          <Button disabled={data?.operations.length !== 30 || loading} onClick={() => setPage(value => value + 1)}>下一页</Button>
        </div>
      </>}
    {registration && <Modal open title="登记柜机" onCancel={() => setRegistration(undefined)} onOk={register}
      confirmLoading={busy} okText="登记">
      <label style={field}>柜机名称<Input value={registration.name} maxLength={100} onChange={e => setRegistration({ ...registration, name: e.target.value })} /></label>
      <label style={field}>MQTT 设备标识<Input value={registration.deviceKey} maxLength={80} onChange={e => setRegistration({ ...registration, deviceKey: e.target.value })} /></label>
      <label style={field}>厂家确认的空闲状态值<Input value={registration.freeState} maxLength={40} onChange={e => setRegistration({ ...registration, freeState: e.target.value })} /></label>
      <label style={field}>门店协助联系方式<Input value={registration.contact} maxLength={160} onChange={e => setRegistration({ ...registration, contact: e.target.value })} /></label>
      <label style={field}>Fitbest 专用锁号<Input value={registration.locks} placeholder="例如 1, 2, 3" onChange={e => setRegistration({ ...registration, locks: e.target.value })} /></label>
    </Modal>}
    {mode && <Modal open title={mode.enabled ? '确认联调并开放存物' : '暂停存物'} onCancel={() => setMode(undefined)}
      confirmLoading={busy} okText={mode.enabled ? '确认并开放' : '暂停存物'} onOk={() => void mutate(
        () => http.put(api + gym + '/cabinets/' + mode.cabinet.id + '/mode', { verified: true, enabled: mode.enabled }),
        mode.enabled ? '已开放存物' : '已暂停存物', () => setMode(undefined))}>
      {mode.enabled
        ? <p>请确认 {mode.cabinet.name} 已通过指定单格开箱、门位、过期指令和现场入口隔离验收。</p>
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
        <Checkbox checked={assistance.release} onChange={e => setAssistance({ ...assistance, release: e.target.checked })}>已现场确认箱格清空且关门，释放箱格</Checkbox>
        <label style={field}>处置说明<Input.TextArea maxLength={300} value={assistance.note} onChange={e => setAssistance({ ...assistance, note: e.target.value })} /></label>
      </div>
    </Modal>}
  </div>
}
