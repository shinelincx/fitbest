import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Button, Card, Checkbox, Input, Modal, Select, Space, Table, Typography } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import http from '@/api/http'
import { useAdminStore } from '@/store/admin'
import { canManageDoorAccess } from '@/utils/adminPermissions'

export const doorOperations = '/admin/door-access/operations'
export type DoorDevice = {
  id: string; gym_id: string; org_id: string; gym_name: string; serial: string
  name: string; enabled: boolean; managed: boolean; team_active: boolean; points?: Point[]; gym_timezone?: string
}
type Team = { id: string; name: string; auth_team_no?: string; department_no?: string; enabled?: boolean; internal?: boolean }
type Gym = { id: string; name: string; org_id: string }
type Point = { id: string; door_no: number; channel_no: number; name: string; enabled: boolean; archived?: boolean }
type VendorDevice = { serial: string; name: string; model: string; online: number }
type App = { configured: boolean; enabled?: boolean; encrypted?: boolean; internal?: boolean; appKeyHint?: string; appNo?: string }
type Row = { id: string; [column: string]: unknown }
const controls = [
  { value: 'open', label: '开门' }, { value: 'close', label: '关门' },
  { value: 'alwaysOpen', label: '常开' }, { value: 'alwaysClose', label: '常关' },
]
const outcome: Record<string, string> = {
  accepted: '海康已接收', unknown: '待核实', failed: '失败', active: '已生效',
  revoked: '已撤销', revoking: '待撤销', syncing: '下发中', partial: '部分生效',
}

function useAction() {
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  async function run(work: () => Promise<void>, success = '') {
    setBusy(true)
    setNotice('')
    try {
      await work()
      if (success) setNotice(success)
    } catch {
      setNotice('操作未完成，请查看提示后重试')
    } finally {
      setBusy(false)
    }
  }
  return { busy, notice, setNotice, run }
}

export function HikConfiguration() {
  const admin = useAdminStore(state => state.admin)
  const role = admin?.role
  const orgId = admin?.orgId
  const [app, setApp] = useState<App>()
  const [teams, setTeams] = useState<Team[]>([])
  const [org, setOrg] = useState<Team>()
  const action = useAction()

  const refresh = useCallback(async () => {
    const next = await http.get<Team[]>(doorOperations + '/teams')
    setTeams(next)
    setOrg(previous => next.find(team => team.id === (previous?.id || orgId)) ?? next[0])
    if (role === 'super') setApp(await http.get<App>(doorOperations + '/application'))
  }, [role, orgId])
  useEffect(() => { void refresh().catch(() => {}) }, [refresh])

  function writeApp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    void action.run(async () => {
      await http.put(`${doorOperations}/application`, {
        appKey: values.get('appKey'), appSecret: values.get('appSecret'), developerToken: values.get('developerToken'), appNo: values.get('appNo'),
        enabled: values.has('enabled'), encrypted: values.has('encrypted'), internal: values.has('internal'),
      })
      form.reset()
      await refresh()
    }, '海康应用配置已保存')
  }

  function writeTeam(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!org) return
    const values = new FormData(event.currentTarget)
    void action.run(async () => {
      await http.put(`${doorOperations}/teams/${org.id}`, {
        authTeamNo: values.get('authTeamNo'), departmentNo: values.get('departmentNo'), enabled: values.has('teamEnabled'),
      })
      await refresh()
    }, '组织海康授权已保存')
  }
  return <div className="admin-view-body admin-door-section">
    {action.notice && <p role="status">{action.notice}</p>}
    {app && <Card title="应用配置">
      <form className="admin-view-body admin-door-section" onSubmit={writeApp}
        key={JSON.stringify([app.configured, app.enabled, app.encrypted, app.internal, app.appNo])}>
        <div className="admin-door-fields">
          <div className="admin-filter-field">
            <label htmlFor="hik-key">应用 Key</label>
            <Input id="hik-key" name="appKey" placeholder={app.appKeyHint} required={!app.configured} autoComplete="off" />
          </div>
          <div className="admin-filter-field">
            <label htmlFor="hik-secret">应用密钥</label>
            <Input.Password id="hik-secret" name="appSecret" placeholder={app.configured ? '••••••••' : undefined}
              required={!app.configured} autoComplete="new-password" />
          </div>
          <div className="admin-filter-field">
            <label htmlFor="hik-token">海康用户访问凭证</label>
            <Input.Password id="hik-token" name="developerToken" placeholder={app.configured ? '••••••••' : undefined}
              required={!app.configured} autoComplete="new-password" />
          </div>
          <div className="admin-filter-field">
            <label htmlFor="hik-app-no">海康应用编号</label>
            <Input id="hik-app-no" name="appNo" defaultValue={app.appNo} maxLength={64} autoComplete="off" />
          </div>
        </div>
        {app.configured && <Typography.Text type="secondary">留空保留已有应用 Key、密钥和访问凭证。</Typography.Text>}
        <Space wrap>
          <Checkbox name="internal" defaultChecked={app.internal ?? false}>内部自建应用</Checkbox>
          <Checkbox name="encrypted" defaultChecked={app.encrypted ?? true}>接口加密</Checkbox>
          <Checkbox name="enabled" defaultChecked={app.enabled ?? false}>启用应用</Checkbox>
          <Button type="primary" htmlType="submit" loading={action.busy}>保存应用配置</Button>
        </Space>
      </form>
    </Card>}
    <Card title="团队配置">
      <form className="admin-view-body admin-door-section" key={JSON.stringify([org?.id, org?.auth_team_no, org?.department_no, org?.enabled])}
        onSubmit={writeTeam}>
        <div className="admin-door-fields">
          <div className="admin-filter-field">
            <label htmlFor="hik-org">组织</label>
            <Select id="hik-org" aria-label="配置授权的组织" placeholder="选择组织" options={teams.map(team => ({
              value: team.id, label: [team.name, !team.auth_team_no ? '未配置' : team.enabled ? '已启用' : '已停用'].join(' · '),
            }))} value={org?.id} onChange={id => setOrg(teams.find(team => team.id === id))} style={{ width: 200 }} />
          </div>
          <div className="admin-filter-field">
            <label htmlFor="hik-team">授权团队编号</label>
            <Input id="hik-team" name="authTeamNo" required defaultValue={org?.auth_team_no} disabled={!org} />
          </div>
          <div className="admin-filter-field">
            <label htmlFor="hik-dept">部门编号</label>
            <Input id="hik-dept" name="departmentNo" required={!org?.internal} disabled={!org}
              placeholder={org?.internal ? '启用时留空自动获取根部门' : undefined} defaultValue={org?.department_no} />
          </div>
        </div>
        <Space wrap>
          <Checkbox name="teamEnabled" defaultChecked={org?.enabled ?? true} disabled={!org}>启用团队</Checkbox>
          <Button type="primary" htmlType="submit" loading={action.busy} disabled={!org}>校验并保存</Button>
        </Space>
      </form>
    </Card>
  </div>
}

const deviceFilters = [
  { key: 'name', label: '设备名称' }, { key: 'serial', label: '序列号' }, { key: 'point', label: '门点名称' },
] as const
const emptyDeviceFilters = { name: '', serial: '', point: '' }
type DeviceConnectivity = { online: number; model: string; firmware: string }

function DevicePointFields({ prefix, point }: { prefix: string; point?: Point }) {
  return <div className="admin-door-fields">
    <div className="admin-filter-field">
      <label htmlFor={prefix + '-name'}>门点名称</label>
      <Input id={prefix + '-name'} name="pointName" required maxLength={100} defaultValue={point?.name ?? '入口'} />
    </div>
    <div className="admin-filter-field">
      <label htmlFor={prefix + '-number'}>门号</label>
      <Input id={prefix + '-number'} name="doorNo" type="number" min={1} step={1} required
        defaultValue={point?.door_no ?? 1} readOnly={!!point} />
    </div>
    <div className="admin-filter-field">
      <label htmlFor={prefix + '-channel'}>通道号</label>
      <Input id={prefix + '-channel'} name="channelNo" type="number" min={1} step={1} required defaultValue={point?.channel_no ?? 1} />
    </div>
    <Checkbox name="pointEnabled" defaultChecked={point?.enabled ?? true}>启用门点</Checkbox>
  </div>
}

export function DoorDevices({ gyms }: { gyms: Gym[] }) {
  const admin = useAdminStore(state => state.admin)
  const role = admin?.role
  const manage = role === 'super' || role === 'org_admin'
  const [devices, setDevices] = useState<DoorDevice[]>([])
  const [draft, setDraft] = useState(emptyDeviceFilters)
  const [filters, setFilters] = useState(emptyDeviceFilters)
  const [page, setPage] = useState(1)
  const [editingDevice, setEditingDevice] = useState<DoorDevice>()
  const [editPointId, setEditPointId] = useState<string>()
  const [addOpen, setAddOpen] = useState(false)
  const [gym, setGym] = useState('')
  const [vendor, setVendor] = useState<VendorDevice[]>([])
  const [vendorPage, setVendorPage] = useState(1)
  const [vendorCount, setVendorCount] = useState(0)
  const [serial, setSerial] = useState<string>()
  const [deviceName, setDeviceName] = useState('')
  const [connectivity, setConnectivity] = useState<Record<string, DeviceConnectivity | 'loading' | 'failed'>>({})
  const action = useAction()
  const canControl = canManageDoorAccess(admin)
  const editPoint = editingDevice?.points?.find(point => point.id === editPointId)
  const needsPointChoice = (editingDevice?.points?.length ?? 0) > 1
  const query = Object.values(filters).some(Boolean)
  const filtered = devices.filter(device =>
    device.name.toLowerCase().includes(filters.name) && device.serial.toLowerCase().includes(filters.serial)
    && (!filters.point || device.points?.some(point => point.name.toLowerCase().includes(filters.point))))

  const refresh = useCallback(async () => {
    setDevices(await http.get<DoorDevice[]>(doorOperations + '/devices'))
  }, [])
  useEffect(() => { void refresh().catch(() => {}) }, [refresh])

  async function checkConnectivity(device: DoorDevice) {
    setConnectivity(current => ({ ...current, [device.id]: 'loading' }))
    try {
      const status = await http.get<DeviceConnectivity>(doorOperations + '/devices/' + device.id + '/connectivity')
      setConnectivity(current => ({ ...current, [device.id]: status }))
    } catch {
      setConnectivity(current => ({ ...current, [device.id]: 'failed' }))
    }
  }

  async function loadVendor(page: number) {
    const orgId = gyms.find(item => item.id === gym)?.org_id
    if (!orgId) return
    const result = await http.get<{ items: VendorDevice[]; count: number }>(`${doorOperations}/teams/${orgId}/devices`, { params: { page } })
    setVendor(result.items)
    setVendorPage(page)
    setVendorCount(result.count)
  }
  function saveDevice(event: FormEvent<HTMLFormElement>, existing?: DoorDevice) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const input = {
      gymId: existing?.gym_id ?? gym, serial: existing?.serial ?? serial, name: data.get('name'),
      enabled: data.has('enabled'), managed: data.has('managed'), pointId: existing ? editPointId : undefined,
      points: [{ name: data.get('pointName'), doorNo: Number(data.get('doorNo')),
        channelNo: Number(data.get('channelNo')), enabled: data.has('pointEnabled') }],
    }
    if (!input.serial || (existing && needsPointChoice && !editPointId)) return
    void action.run(async () => {
      if (existing) {
        await http.put([doorOperations, 'devices', existing.id].join('/'), input)
        setEditingDevice(undefined)
      } else {
        await http.post(doorOperations + '/devices', input)
        setAddOpen(false)
      }
      setSerial(undefined)
      await refresh()
    }, '设备配置已保存')
  }
  function commandDisabled(device: DoorDevice, point: Point) {
    return action.busy || !point.enabled || !device.enabled || !device.managed || !device.team_active
  }
  function control(device: DoorDevice, point: Point, command: (typeof controls)[number]) {
    void action.run(async () => {
      const result = await http.post<{ status: string; reference?: string }>(
        [doorOperations, 'devices', device.id, 'points', point.id, 'control'].join('/'),
        { command: command.value },
      )
      action.setNotice([device.gym_name, point.name, command.label, outcome[result.status] || result.status, result.reference]
        .filter(Boolean).join(' · '))
    })
  }
  return <div className="admin-view-body">
    <form className="admin-filters" onSubmit={event => {
      event.preventDefault()
      setFilters({ name: draft.name.trim().toLowerCase(), serial: draft.serial.trim().toLowerCase(),
        point: draft.point.trim().toLowerCase() })
      setPage(1)
    }}>
      {deviceFilters.map(({ key, label }) => <div className="admin-filter-field" key={key}>
        <label htmlFor={'door-filter-' + key}>{label}</label>
        <Input id={'door-filter-' + key} allowClear value={draft[key]} maxLength={100} style={{ width: 138 }}
          onChange={event => setDraft({ ...draft, [key]: event.target.value })} />
      </div>)}
      <div className="admin-filter-actions">
        <Button type="primary" htmlType="submit">查询</Button>
        <Button onClick={() => { setDraft(emptyDeviceFilters); setFilters(emptyDeviceFilters); setPage(1) }}>重置</Button>
      </div>
    </form>
    {action.notice && <p role="status">{action.notice}</p>}
    <div className="admin-actions">
      {manage && <Button type="primary" onClick={() => {
        setGym(''); setVendor([]); setVendorCount(0); setVendorPage(1); setSerial(undefined); setDeviceName(''); setAddOpen(true)
      }}>新增设备</Button>}
    </div>
    {addOpen && <Modal title="新增设备" open width={720} okText="新增设备" confirmLoading={action.busy}
      okButtonProps={{ htmlType: 'submit', form: 'door-add-device', disabled: !serial || !gym }}
      cancelButtonProps={{ disabled: action.busy }} onCancel={() => { if (!action.busy) setAddOpen(false) }}>
      <form id="door-add-device" className="admin-view-body admin-door-section" onSubmit={event => saveDevice(event)}>
        <div className="admin-filter-actions">
          <div className="admin-filter-field">
            <label htmlFor="door-device-gym">门店</label>
            <Select id="door-device-gym" value={gym || undefined} placeholder="选择门店" disabled={action.busy}
              options={gyms.map(item => ({ value: item.id, label: item.name }))} style={{ width: 185 }}
              onChange={id => { setGym(id); setVendor([]); setVendorPage(1); setVendorCount(0); setSerial(undefined); setDeviceName('') }} />
          </div>
          <Button disabled={!gym} loading={action.busy} onClick={() => void action.run(() => loadVendor(1))}>查询已授权设备</Button>
          {vendorPage > 1 && <Button disabled={action.busy} onClick={() => void action.run(() => loadVendor(vendorPage - 1))}>上一页</Button>}
          {vendorPage * 50 < vendorCount && <Button disabled={action.busy} onClick={() => void action.run(() => loadVendor(vendorPage + 1))}>下一页</Button>}
        </div>
        <div className="admin-filter-field">
          <label htmlFor="door-vendor-device">海康设备</label>
          <Select id="door-vendor-device" placeholder="选择已授权设备" value={serial} disabled={action.busy} onChange={value => {
            setSerial(value)
            setDeviceName(vendor.find(item => item.serial === value)?.name || value)
          }} options={vendor.map(item => ({
            value: item.serial, label: [item.name || item.serial, item.serial, item.model, item.online === 1 ? '在线' : item.online === 0 ? '离线' : '状态未知'].filter(Boolean).join(' · '),
            disabled: devices.some(device => device.serial === item.serial && device.org_id === gyms.find(row => row.id === gym)?.org_id),
          }))} />
        </div>
        <div className="admin-filter-field">
          <label htmlFor="door-device-name">设备名称</label>
          <Input id="door-device-name" name="name" required maxLength={100} value={deviceName} onChange={event => setDeviceName(event.target.value)} />
        </div>
        <Space wrap><Checkbox name="enabled" defaultChecked>启用设备</Checkbox><Checkbox name="managed">由 Fitbest 管理授权和控门</Checkbox></Space>
        <Card size="small" title="门点配置"><DevicePointFields prefix="door-add-point" /></Card>
      </form>
    </Modal>}
    <Table<DoorDevice> rowKey="id" size="small" scroll={{ x: 830 }} dataSource={filtered}
      pagination={{ current: page, pageSize: 10, hideOnSinglePage: true, showSizeChanger: false, onChange: setPage }}
      locale={{ emptyText: query ? '没有匹配的门禁设备' : '暂无门禁设备' }} columns={[
        { title: '门店', dataIndex: 'gym_name', width: 94 },
        { title: '设备名称', dataIndex: 'name', width: 96 },
        { title: '序列号', dataIndex: 'serial', width: 93 },
        { title: '门点名称', width: 94, render: (_, item) => {
          if ((item.points?.length ?? 0) > 1) return '待确认门点'
          const point = item.points?.[0]
          return point ? point.name + (point.enabled ? '' : '（停用）') : '未配置'
        } },
        { title: '门号', width: 52, render: (_, item) => item.points?.length === 1 ? item.points[0].door_no : '—' },
        { title: '通道号', width: 60, render: (_, item) => item.points?.length === 1 ? item.points[0].channel_no : '—' },
        { title: '启用状态', width: 73, render: (_, item) => item.enabled ? '已启用' : '已停用' },
        { title: '设备状态', width: 95, render: (_, item) => {
          const online = connectivity[item.id]
          const status = !item.team_active ? '团队未启用' : online == null ? '未查询' : online === 'loading' ? '查询中'
            : online === 'failed' ? '查询失败' : online.online === 1 ? '在线' : online.online === 0 ? '离线' : '状态未知'
          const details = online && typeof online !== 'string' ? [online.model, online.firmware].filter(Boolean).join(' · ') : undefined
          return <Space orientation="vertical" size={0}>
            <span role="status" title={details}>{status}</span>
            <Button type="link" size="small" disabled={!item.team_active} loading={online === 'loading'}
              aria-label={'刷新设备状态 · ' + item.name} onClick={() => void checkConnectivity(item)}>刷新</Button>
          </Space>
        } },
        { title: '操作', render: (_, item) => {
          const point = item.points?.length === 1 ? item.points[0] : undefined
          return <Space className="admin-door-commands" size={0} wrap>
            {manage && <Button size="small" type="link" aria-label={'编辑 · ' + item.name} disabled={action.busy}
              onClick={() => { setEditingDevice(item); setEditPointId(point?.id) }}>编辑</Button>}
            {canControl && controls.map(command => <Button key={command.value} type="link" size="small"
              aria-label={(point?.name ?? item.name) + ' · ' + command.label}
              disabled={!point || commandDisabled(item, point)}
              onClick={() => { if (point) control(item, point, command) }}>{command.label}</Button>)}
          </Space>
        } },
      ]} />
    {editingDevice && <Modal open title={'编辑设备 · ' + editingDevice.name} width={660} okText="保存" confirmLoading={action.busy}
      onCancel={() => { if (!action.busy) setEditingDevice(undefined) }}
      okButtonProps={{ htmlType: 'submit', form: 'door-edit-device', disabled: needsPointChoice && !editPointId }}>
      <form id="door-edit-device" className="admin-door-section" onSubmit={event => saveDevice(event, editingDevice)}>
        <div className="admin-filter-field">
          <label htmlFor="door-device-edit">设备名称</label>
          <Input id="door-device-edit" name="name" defaultValue={editingDevice.name} required maxLength={100} />
        </div>
        <Space wrap>
          <Checkbox name="enabled" defaultChecked={editingDevice.enabled}>启用设备</Checkbox>
          <Checkbox name="managed" defaultChecked={editingDevice.managed}>由 Fitbest 管理授权和控门</Checkbox>
        </Space>
        <Card size="small" title="门点配置">
          {needsPointChoice && <div className="admin-filter-field" style={{ marginBottom: 12 }}>
            <label htmlFor="door-edit-point-select">保留门点</label>
            <Select id="door-edit-point-select" placeholder="请选择要保留的门点" value={editPointId} onChange={setEditPointId}
              options={editingDevice.points?.map(point => ({
                value: point.id, label: point.name + ' · 门 ' + point.door_no + ' / 通道 ' + point.channel_no,
              }))} />
          </div>}
          {(!needsPointChoice || editPoint) && <DevicePointFields key={editPointId ?? 'new'} prefix="door-edit-point" point={editPoint} />}
        </Card>
      </form>
    </Modal>}
  </div>
}

function logDateTime(date: Dayjs, timeZone?: string) {
  if (!timeZone) return date.format('YYYY-MM-DDTHH:mm')
  const formatter = new Intl.DateTimeFormat('en', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  })
  const { year, month, day, hour, minute } = Object.fromEntries(formatter.formatToParts(date.toDate()).map(part => [part.type, part.value]))
  return [year, month, day].join('-') + 'T' + hour + ':' + minute
}

function recentLogRange(timeZone?: string) {
  const now = dayjs()
  return { from: logDateTime(now.subtract(1, 'hour'), timeZone), to: logDateTime(now, timeZone) }
}

type LogFilters = { category: string; from: string; to: string; deviceId?: string; pointId?: string }

export function DoorLogs({ view }: { view: 'passages' | 'logs' }) {
  const [devices, setDevices] = useState<DoorDevice[]>([])
  const [draft, setDraft] = useState<LogFilters>(() => ({ category: 'control', ...recentLogRange() }))
  const [applied, setApplied] = useState<LogFilters>()
  const [points, setPoints] = useState<Point[]>([])
  const [rangeEdited, setRangeEdited] = useState(false)
  const [rows, setRows] = useState<Row[]>([])
  const [page, setPage] = useState(1)
  const [hasNext, setHasNext] = useState(false)
  const action = useAction()
  const passages = view === 'passages'
  const { category, deviceId, pointId, from, to } = draft
  const gymTimezone = passages ? devices.find(device => device.id === deviceId)?.gym_timezone : undefined
  useEffect(() => { void http.get<DoorDevice[]>(`${doorOperations}/devices`).then(setDevices).catch(() => {}) }, [])
  useEffect(() => {
    if (!passages || !deviceId) return
    let current = true
    void http.get<Point[]>(`${doorOperations}/devices/${deviceId}/points`).then(result => {
      if (current) setPoints(result)
    }).catch(() => {})
    return () => { current = false }
  }, [deviceId, passages])
  function resetRows() {
    setRows([])
    setPage(1)
    setHasNext(false)
  }
  function reset() {
    setDraft({ category: 'control', ...recentLogRange() })
    setApplied(undefined)
    setPoints([])
    setRangeEdited(false)
    action.setNotice('')
    resetRows()
  }

  function load(target: number, filters = applied) {
    if (!filters || (passages && (!filters.deviceId || !filters.from || !filters.to))) return
    if (target === 1) resetRows()
    setApplied(filters)
    void action.run(async () => {
      const params = { deviceId: filters.deviceId, from: filters.from || undefined, to: filters.to || undefined, page: target }
      if (passages) {
        const result = await http.get<{ items: Row[]; count: number }>(doorOperations + '/passages', {
          params: { ...params, pointId: filters.pointId },
        })
        setRows(result.items)
        setHasNext(target * 20 < result.count)
      } else {
        const result = await http.get<Row[]>(doorOperations + '/activity', { params: {
          ...params, category: filters.category,
          from: filters.from ? new Date(filters.from).toISOString() : undefined,
          to: filters.to ? new Date(filters.to).toISOString() : undefined,
        } })
        setRows(result)
        setHasNext(result.length === 50)
      }
      setPage(target)
    })
  }
  const columns = passages
    ? [{ title: '海康记录时间', dataIndex: 'time' }, { title: '门点', dataIndex: 'point' }, { title: '人员编号', dataIndex: 'person' },
      { title: '认证方式', dataIndex: 'method' }, { title: '结果', dataIndex: 'result' }]
    : [{ title: '时间', render: (_: unknown, item: Row) => item.created_at ? new Date(String(item.created_at)).toLocaleString() : '—' },
      { title: '门店', dataIndex: 'gym_name' }, { title: '设备', dataIndex: 'device_name' },
      { title: '操作者', dataIndex: 'actor' }, { title: '人员', dataIndex: 'person_name' }, { title: '动作', dataIndex: 'action' },
      { title: '目标', dataIndex: 'target' }, { title: '结果', render: (_: unknown, item: Row) => outcome[String(item.outcome)] || item.outcome || '已记录' },
      { title: '回执 / 批次', dataIndex: 'reference' }]
  return <div className="admin-view-body">
    <form className="admin-filters" onSubmit={event => { event.preventDefault(); load(1, draft) }}>
      {!passages && <div className="admin-filter-field">
        <label htmlFor="door-log-category">日志类型</label>
        <Select id="door-log-category" value={category} disabled={action.busy} style={{ width: 130 }}
          onChange={value => setDraft({ ...draft, category: value })}
          options={[{ value: 'control', label: '控门操作' }, { value: 'audit', label: '后台操作' }, { value: 'delivery', label: '下发结果' }]} />
      </div>}
      <div className="admin-filter-field">
        <label htmlFor="door-log-device">门禁设备</label>
        <Select id="door-log-device" showSearch optionFilterProp="label" allowClear placeholder={passages ? "选择门禁设备" : "全部设备"} style={{ width: 200 }}
          disabled={action.busy} value={deviceId} onChange={id => {
            setPoints([])
            const zone = devices.find(device => device.id === id)?.gym_timezone
            const range = passages && !rangeEdited ? recentLogRange(zone) : undefined
            setDraft({ ...draft, ...range, deviceId: id, pointId: undefined })
          }}
          options={devices.map(item => ({ value: item.id, label: [item.gym_name, item.name].join(' · ') }))} />
      </div>
      {passages && <div className="admin-filter-field">
        <label htmlFor="door-log-point">门点</label>
        <Select id="door-log-point" allowClear placeholder="全部门点" style={{ width: 140 }}
          disabled={action.busy || !points.length} value={pointId} onChange={id => setDraft({ ...draft, pointId: id })}
          options={points.map(item => ({ value: item.id, label: item.archived ? item.name + '（历史）' : item.name }))} />
      </div>}
      <div className="admin-filter-field">
        <label htmlFor="door-log-from">开始时间</label>
        <Input id="door-log-from" type="datetime-local" value={from} title={gymTimezone} disabled={action.busy}
          onChange={event => { setDraft({ ...draft, from: event.target.value }); setRangeEdited(true) }} required={passages} />
      </div>
      <div className="admin-filter-field">
        <label htmlFor="door-log-to">结束时间</label>
        <Input id="door-log-to" type="datetime-local" value={to} title={gymTimezone} disabled={action.busy}
          onChange={event => { setDraft({ ...draft, to: event.target.value }); setRangeEdited(true) }} required={passages} />
      </div>
      <div className="admin-filter-actions">
        <Button type="primary" htmlType="submit" loading={action.busy} disabled={passages && !deviceId}>查询</Button>
        <Button onClick={reset} disabled={action.busy}>重置</Button>
      </div>
    </form>
    {action.notice && <p role="status">{action.notice}</p>}
    <Table<Row> rowKey="id" size="small" scroll={{ x: 650 }} pagination={false} dataSource={rows} columns={columns} />
    <Space><Button disabled={page === 1 || action.busy} onClick={() => load(page - 1)}>上一页</Button>
      <Button disabled={!hasNext || action.busy} onClick={() => load(page + 1)}>下一页</Button></Space>
  </div>
}
