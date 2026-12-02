import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Button, Checkbox, Input, Select, Space, Table, Typography } from 'antd'
import http from '@/api/http'
import { useAdminStore } from '@/store/admin'

export const doorOperations = '/admin/door-access/operations'
export type DoorDevice = {
  id: string; gym_id: string; org_id: string; gym_name: string; serial: string
  name: string; enabled: boolean; managed: boolean; team_active: boolean
}
type Team = { id: string; name: string; auth_team_no?: string; department_no?: string; enabled?: boolean; internal?: boolean }
type Gym = { id: string; name: string; org_id: string }
type Point = { id: string; door_no: number; channel_no: number; name: string; enabled: boolean }
type VendorDevice = { serial: string; name: string; model: string; online: number }
type App = { configured: boolean; enabled?: boolean; encrypted?: boolean; internal?: boolean; appKeyHint?: string; appNo?: string }
type Operator = { id: string; name: string; org_name: string; gym_name: string; granted: boolean }
type Row = { id: string; [column: string]: unknown }
const controls = [
  { value: 'open', label: '开门' }, { value: 'close', label: '关门（恢复受控）' },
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
  const role = useAdminStore(state => state.admin?.role)
  const [app, setApp] = useState<App>()
  const [teams, setTeams] = useState<Team[]>([])
  const [operators, setOperators] = useState<Operator[]>([])
  const [org, setOrg] = useState<Team>()
  const action = useAction()

  const refresh = useCallback(async () => {
    const next = await http.get<Team[]>(`${doorOperations}/teams`)
    setTeams(next)
    setOrg(previous => next.find(team => team.id === previous?.id))
    if (role === 'super') {
      const [application, people] = await Promise.all([
        http.get<App>(`${doorOperations}/application`), http.get<Operator[]>(`${doorOperations}/operators`),
      ])
      setApp(application)
      setOperators(people)
    }
  }, [role])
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
      setOrg(undefined)
      await refresh()
    }, '组织海康授权已保存')
  }
  return <div className="admin-view-body">
    {action.notice && <p role="status">{action.notice}</p>}
    {role === 'super' && app && <section aria-labelledby="hik-app-title">
      <Typography.Title level={4} id="hik-app-title">海康应用配置</Typography.Title>
      <p>{app.configured ? `应用 ${app.appKeyHint} · ${app.enabled ? '已启用' : '已停用'}。留空保留现有凭据。` : '应用尚未配置'}</p>
      <form onSubmit={writeApp} key={`${app.configured}:${app.enabled}:${app.encrypted}:${app.internal}:${app.appNo}`}>
        <Space wrap>
          <label htmlFor="hik-key">应用 Key</label><Input id="hik-key" name="appKey" required={!app.configured} autoComplete="off" />
          <label htmlFor="hik-app-no">海康应用编号</label><Input id="hik-app-no" name="appNo" defaultValue={app.appNo}
            placeholder="用于门禁权限组查询" maxLength={64} autoComplete="off" />
          <label htmlFor="hik-secret">应用密钥</label><Input.Password id="hik-secret" name="appSecret" required={!app.configured} autoComplete="new-password" />
          <label htmlFor="hik-token">海康用户访问凭证</label><Input.Password id="hik-token" name="developerToken" required={!app.configured} autoComplete="new-password" />
          <Checkbox name="internal" defaultChecked={app.internal ?? false}>内部自建应用（取消勾选使用 SaaS）</Checkbox>
          <Checkbox name="encrypted" defaultChecked={app.encrypted ?? true}>接口加密</Checkbox>
          <Checkbox name="enabled" defaultChecked={app.enabled ?? false}>启用应用</Checkbox>
          <Button type="primary" htmlType="submit" loading={action.busy}>保存应用配置</Button>
        </Space>
      </form>
    </section>}
    <section aria-labelledby="hik-team-title">
      <Typography.Title level={4} id="hik-team-title">海康团队授权</Typography.Title>
      <Select aria-label="配置授权的组织" placeholder="选择组织" options={teams.map(team => ({
        value: team.id, label: `${team.name} · ${!team.auth_team_no ? '未配置' : team.enabled ? '已启用' : '已停用'}`,
      }))}
        value={org?.id} onChange={id => setOrg(teams.find(team => team.id === id))} style={{ minWidth: 200 }} />
      {org && <form key={org.id} onSubmit={writeTeam} style={{ marginTop: 12 }}><Space wrap>
        <label htmlFor="hik-team">授权团队编号</label><Input id="hik-team" name="authTeamNo" required defaultValue={org.auth_team_no} />
        <label htmlFor="hik-dept">部门编号</label><Input id="hik-dept" name="departmentNo"
          required={!org.internal} placeholder={org.internal ? '启用时留空自动获取根部门' : undefined} defaultValue={org.department_no} />
        <Checkbox name="teamEnabled" defaultChecked={org.enabled ?? true}>启用团队</Checkbox>
        <Button type="primary" htmlType="submit" loading={action.busy}>校验并保存</Button>
      </Space></form>}
    </section>
    {role === 'super' && <section aria-labelledby="hik-ops-title">
      <Typography.Title level={4} id="hik-ops-title">远程控门权限</Typography.Title>
      <Table<Operator> rowKey="id" size="small" dataSource={operators} columns={[
        { title: '管理账号', dataIndex: 'name' }, { title: '组织', dataIndex: 'org_name' }, { title: '门店', dataIndex: 'gym_name' },
        { title: '控门权限', render: (_, item) => <Checkbox checked={item.granted} disabled={action.busy}
          onChange={event => void action.run(async () => {
            await http.put(`${doorOperations}/operators/${item.id}`, { granted: event.target.checked })
            await refresh()
          }, '控门权限已更新')}>允许</Checkbox> },
      ]} />
    </section>}
  </div>
}

export function DoorDevices({ gyms }: { gyms: Gym[] }) {
  const role = useAdminStore(state => state.admin?.role)
  const manage = role === 'super' || role === 'org_admin'
  const [devices, setDevices] = useState<DoorDevice[]>([])
  const [selected, setSelected] = useState<DoorDevice>()
  const [points, setPoints] = useState<Point[]>([])
  const [point, setPoint] = useState<Point>()
  const [gym, setGym] = useState('')
  const [vendor, setVendor] = useState<VendorDevice[]>([])
  const [vendorPage, setVendorPage] = useState(1)
  const [vendorCount, setVendorCount] = useState(0)
  const [serial, setSerial] = useState<string>()
  const [canControl, setCanControl] = useState(false)
  const [controlType, setControlType] = useState<string>()
  const [connectivity, setConnectivity] = useState<{ online: number; model: string; firmware: string }>()
  const action = useAction()

  const refresh = useCallback(async () => {
    const [list, permissions] = await Promise.all([
      http.get<DoorDevice[]>(`${doorOperations}/devices`), http.get<{ canControl: boolean }>(`${doorOperations}/permissions`),
    ])
    setDevices(list)
    setCanControl(permissions.canControl)
    setSelected(old => list.find(item => item.id === old?.id))
  }, [])
  useEffect(() => { void refresh().catch(() => {}) }, [refresh])
  async function inspect(device: DoorDevice) {
    setSelected(device)
    setPoint(undefined)
    setPoints([])
    setConnectivity(undefined)
    setPoints(await http.get<Point[]>(`${doorOperations}/devices/${device.id}/points`))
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
      enabled: data.has('enabled'), managed: data.has('managed'),
    }
    if (!input.serial) return
    void action.run(async () => {
      if (existing) await http.put(`${doorOperations}/devices/${existing.id}`, input)
      else await http.post(`${doorOperations}/devices`, input)
      setSerial(undefined)
      await refresh()
    }, '设备配置已保存')
  }
  function savePoint(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selected) return
    const data = new FormData(event.currentTarget)
    const input = { doorNo: Number(data.get('door')), channelNo: Number(data.get('channel')), name: data.get('name'), enabled: data.has('enabled') }
    const base = `${doorOperations}/devices/${selected.id}/points`
    void action.run(async () => {
      if (point) await http.put(`${base}/${point.id}`, input)
      else await http.post(base, input)
      await inspect(selected)
    }, '门点已保存')
  }
  return <div className="admin-view-body">
    {action.notice && <p role="status">{action.notice}</p>}
    {manage && <form onSubmit={event => saveDevice(event)}><Space wrap>
      <Select aria-label="绑定门店" placeholder="绑定门店" value={gym || undefined} options={gyms.map(item => ({ value: item.id, label: item.name }))}
        onChange={id => { setGym(id); setVendor([]); setVendorCount(0); setSerial(undefined) }} style={{ minWidth: 140 }} />
      <Button disabled={!gym} loading={action.busy} onClick={() => void action.run(() => loadVendor(1))}>查询已授权设备</Button>
      {vendorPage > 1 && <Button onClick={() => void action.run(() => loadVendor(vendorPage - 1))}>上一页</Button>}
      {vendorPage * 50 < vendorCount && <Button onClick={() => void action.run(() => loadVendor(vendorPage + 1))}>下一页</Button>}
      <Select aria-label="海康设备" placeholder="选择海康设备" value={serial} onChange={setSerial} style={{ minWidth: 180 }}
        options={vendor.map(item => ({ value: item.serial, label: `${item.name || item.serial} · ${item.model} · ${item.online === 1 ? '在线' : item.online === 0 ? '离线' : '状态未知'}` }))} />
      <label htmlFor="door-device-name">设备名称</label><Input id="door-device-name" name="name" required maxLength={100} />
      <Checkbox name="enabled" defaultChecked>启用</Checkbox><Checkbox name="managed">由 Fitbest 管理授权和控门</Checkbox>
      <Button htmlType="submit" type="primary" disabled={!serial || !gym} loading={action.busy}>绑定设备</Button>
    </Space></form>}
    <Table<DoorDevice> rowKey="id" size="small" dataSource={devices} columns={[
      { title: '门店', dataIndex: 'gym_name' }, { title: '设备', dataIndex: 'name' },
      { title: '序列号', dataIndex: 'serial' },
      { title: '配置状态', render: (_, item) => !item.team_active ? '团队未启用' : item.enabled ? '已启用' : '已停用' },
      { title: '门点', render: (_, item) => <Button disabled={action.busy} onClick={() => void action.run(() => inspect(item))}>查看门点</Button> },
    ]} />
    {selected && <>
      <Space wrap>
        <Typography.Text>{selected.gym_name} · {selected.name}</Typography.Text>
        <Button disabled={!selected.team_active} loading={action.busy} onClick={() => void action.run(async () => {
          setConnectivity(await http.get<NonNullable<typeof connectivity>>(`${doorOperations}/devices/${selected.id}/connectivity`))
        })}>查询设备在线状态</Button>
        {connectivity && <Typography.Text>
          {connectivity.online === 1 ? '在线' : connectivity.online === 0 ? '离线' : '在线状态未知'}
          {connectivity.model && ` · ${connectivity.model}`}{connectivity.firmware && ` · ${connectivity.firmware}`}
        </Typography.Text>}
      </Space>
      {manage && <form key={selected.id} onSubmit={event => saveDevice(event, selected)}><Space wrap>
        <label htmlFor="door-device-edit">设备名称</label><Input id="door-device-edit" name="name" defaultValue={selected.name} required maxLength={100} />
        <Checkbox name="enabled" defaultChecked={selected.enabled}>启用</Checkbox>
        <Checkbox name="managed" defaultChecked={selected.managed}>由 Fitbest 管理授权和控门</Checkbox>
        <Button htmlType="submit" loading={action.busy}>保存设备</Button>
      </Space></form>}
      {manage && <form key={point?.id ?? 'new-point'} onSubmit={savePoint}><Space wrap>
        <label htmlFor="door-point-name">门点名称</label><Input id="door-point-name" name="name" required defaultValue={point?.name} />
        <label htmlFor="door-point-number">门号</label><Input id="door-point-number" name="door" type="number" min={1} required defaultValue={point?.door_no ?? 1} readOnly={!!point} />
        <label htmlFor="door-point-channel">通道号</label><Input id="door-point-channel" name="channel" type="number" min={1} required defaultValue={point?.channel_no ?? 1} />
        <Checkbox name="enabled" defaultChecked={point?.enabled ?? true}>启用</Checkbox>
        <Button htmlType="submit" loading={action.busy}>{point ? '保存门点' : '添加门点'}</Button>
        {point && <Button onClick={() => setPoint(undefined)}>新增另一门点</Button>}
      </Space></form>}
      {canControl && <Select aria-label="控门类型" allowClear placeholder="控门类型（可选）" value={controlType} onChange={setControlType}
        style={{ width: 180 }} options={[{ value: 'monitor', label: '监控' }, { value: 'calling', label: '呼叫' }]} />}
      <Table<Point> rowKey="id" size="small" dataSource={points} columns={[
        { title: '门点', dataIndex: 'name' }, { title: '门号', dataIndex: 'door_no' }, { title: '通道', dataIndex: 'channel_no' },
        { title: '操作', render: (_, item) => <Space wrap>
          {manage && <Button onClick={() => setPoint(item)}>配置</Button>}
          {canControl && controls.map(command => <Button key={command.value} autoInsertSpace={false}
            disabled={action.busy || !item.enabled || !selected.enabled || !selected.managed || !selected.team_active}
            onClick={() => void action.run(async () => {
              const result = await http.post<{ status: string; reference?: string }>(
                `${doorOperations}/devices/${selected.id}/points/${item.id}/control`, { command: command.value, controlType },
              )
              action.setNotice(`${selected.gym_name} · ${item.name} · ${command.label} · ${outcome[result.status] || result.status}${result.reference ? ` · ${result.reference}` : ''}`)
            })}>{command.label}</Button>)}
        </Space> },
      ]} />
    </>}
  </div>
}

export function DoorLogs() {
  const [devices, setDevices] = useState<DoorDevice[]>([])
  const [deviceId, setDeviceId] = useState<string>()
  const [points, setPoints] = useState<Point[]>([])
  const [pointId, setPointId] = useState<string>()
  const [category, setCategory] = useState('passage')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [rows, setRows] = useState<Row[]>([])
  const [page, setPage] = useState(1)
  const [hasNext, setHasNext] = useState(false)
  const action = useAction()
  const passages = category === 'passage'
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
  function load(target: number) {
    if (passages && (!deviceId || !from || !to)) return
    if (target === 1) resetRows()
    void action.run(async () => {
      const params = { deviceId, from: from || undefined, to: to || undefined, page: target }
      if (passages) {
        const result = await http.get<{ items: Row[]; count: number }>(`${doorOperations}/passages`, { params: { ...params, pointId } })
        setRows(result.items)
        setHasNext(target * 20 < result.count)
      } else {
        const result = await http.get<Row[]>(`${doorOperations}/activity`, { params: {
          ...params, category, from: from ? new Date(from).toISOString() : undefined, to: to ? new Date(to).toISOString() : undefined,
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
    <form onSubmit={event => { event.preventDefault(); load(1) }}>
      <Space wrap>
        <Select aria-label="门禁日志类型" value={category} disabled={action.busy} onChange={value => { setCategory(value); resetRows() }}
          options={[{ value: 'passage', label: '人员通行' }, { value: 'control', label: '控门操作' }, { value: 'audit', label: '后台操作' }, { value: 'delivery', label: '下发结果' }]} />
        <Select aria-label="日志设备" showSearch optionFilterProp="label" allowClear placeholder="门店 / 设备" style={{ minWidth: 180 }}
          disabled={action.busy} value={deviceId} onChange={id => { setDeviceId(id); setPoints([]); setPointId(undefined); resetRows() }}
          options={devices.map(item => ({ value: item.id, label: `${item.gym_name} · ${item.name}` }))} />
        {passages && <Select aria-label="日志门点" allowClear placeholder="全部门点" style={{ minWidth: 140 }}
          disabled={action.busy || !points.length} value={pointId} onChange={id => { setPointId(id); resetRows() }}
          options={points.map(item => ({ value: item.id, label: item.name }))} />}
        <label htmlFor="door-log-from">开始时间</label><Input id="door-log-from" type="datetime-local" value={from} onChange={event => setFrom(event.target.value)} required={passages} />
        <label htmlFor="door-log-to">结束时间</label><Input id="door-log-to" type="datetime-local" value={to} onChange={event => setTo(event.target.value)} required={passages} />
        <Button type="primary" htmlType="submit" loading={action.busy} disabled={passages && !deviceId}>查询日志</Button>
      </Space>
    </form>
    {action.notice && <p role="status">{action.notice}</p>}
    <Table<Row> rowKey="id" size="small" scroll={{ x: 650 }} pagination={false} dataSource={rows} columns={columns} />
    <Space><Button disabled={page === 1 || action.busy} onClick={() => load(page - 1)}>上一页</Button>
      <Button disabled={!hasNext || action.busy} onClick={() => load(page + 1)}>下一页</Button></Space>
  </div>
}
