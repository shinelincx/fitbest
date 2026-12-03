import { useEffect, useState } from 'react'
import { Alert, Button, Checkbox, Input, Modal, Select, Table, Tag } from 'antd'
import type { TableColumnsType } from 'antd'
import http from '@/api/http'

type Action = {
  id: string; label: string; readOnly: boolean; lockSelection: boolean; photo: boolean
  example: string; enabled: boolean
}
type Result = { requestId: string; state: string; vendorCode: number | null; data: unknown }
type Choice = { value: number; label: string }
export type DeviceAudit = {
  id: string; cabinet_id: string; cabinet_name: string; kind: string; state: string; lock_numbers: string
  admin_id: string; note: string; started_at: string; completed_at: string | null
  vendor_code: number | null; reconciled_at: string | null; reconciliation_note: string | null
}

const labels: Record<string, string> = {
  pending: '待设备回包', acknowledged: '设备报告成功', rejected: '设备报告失败', unknown: '结果待核实',
}
const kinds: Record<string, string> = {
  OPEN: '开箱', LOCK: '锁定箱格', UNLOCK: '解锁箱格', CLEAR: '清箱', REBOOT: '重启柜机',
  CABINET_PROFILE: '设置柜机资料', CABINET_STATE: '启用或禁用柜机', SET_TIME: '校准时间',
  DEVICE_PASSWORD: '更改柜机本地登录凭据', ADD_HOURS: '增加柜机可用时间', DELETE_HOURS: '删除柜机可用时间',
  BOX_COUNT: '设置箱格数量', BOX_NAMES: '设置箱格名称及类型', ADD_USERS: '添加柜机本地用户',
  DELETE_USERS: '删除柜机本地用户', USER_FACE: '上传柜机用户头像', BIND_BOXES: '绑定柜机用户箱格',
  UNBIND_BOXES: '解除柜机用户箱格绑定',
}
const field = { display: 'grid', gap: 6, marginBottom: 14 }
const fieldLabels: Record<string, string> = {
  userId: '柜机用户 ID', username: '柜机登录用户名', password: '新密码', systemName: '柜机页面标题',
  cabinetName: '柜机名称', companyName: '公司名称', companyPhone: '联系电话', state: '工作状态',
  date: '设备时间戳（毫秒）', weekStr: '星期', startTime: '开始时间', endTime: '结束时间',
  isOpen: '可用状态', id: '可用时间 ID', boxCount: '箱格数量',
}

export function DeviceActionsDialog({ cabinet, endpoint, boxes, singleBox, onClose, onChanged }: {
  cabinet: string; endpoint: string; boxes: Choice[]; singleBox?: boolean; onClose: () => void; onChanged: () => void
}) {
  const [actions, setActions] = useState<Action[]>([])
  const [selected, select] = useState<Action>()
  const [targets, setTargets] = useState<number[]>([])
  const [payload, setPayload] = useState('')
  const [note, setNote] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [image, setImage] = useState<File>()
  const [requestId, setRequestId] = useState('')
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [result, setResult] = useState<Result>()

  useEffect(() => {
    const controller = new AbortController()
    http.get<Action[]>(endpoint, { signal: controller.signal }).then(setActions).catch(() => {
      if (!controller.signal.aborted) setError('设备操作加载失败')
    }).finally(() => {
      if (!controller.signal.aborted) setBusy(false)
    })
    return () => controller.abort()
  }, [endpoint])

  function changeAction(id: string) {
    const action = actions.find(item => item.id === id)
    select(action)
    setRequestId('')
    setTargets([])
    setPayload(action?.id === 'SET_TIME' ? JSON.stringify({ date: Date.now() }) : action?.example || '{}')
    setNote('')
    setConfirmed(false)
    setImage(undefined)
    setResult(undefined)
    setError('')
  }

  const objectPayload = selected?.example.startsWith('{') && !selected.example.includes('[')
    ? JSON.parse(payload || '{}') as Record<string, string | number> : undefined
  function fieldValue(key: string, value: string | number) {
    setPayload(JSON.stringify({ ...objectPayload, [key]: value }))
    setRequestId('')
  }

  async function submit() {
    if (!selected?.enabled) return
    let args: unknown
    try {
      args = JSON.parse(payload)
    } catch {
      setError('请核对设备参数的 JSON 格式')
      return
    }
    if (selected.photo && !image) {
      setError('请选择 PNG 或 JPEG 文件')
      return
    }
    setError('')
    setBusy(true)
    const id = requestId || crypto.randomUUID()
    setRequestId(id)
    const input = { requestId: id, action: selected.id, payload: args, locks: targets, note }
    try {
      if (selected.photo && image) {
        const body = new FormData()
        body.append('input', new Blob([JSON.stringify(input)], { type: 'application/json' }))
        body.append('file', image)
        setResult(await http.post<Result>(endpoint + '/photo', body))
      } else {
        setResult(await http.post<Result>(endpoint, input))
      }
      onChanged()
    } catch {
      onChanged()
    } finally {
      setBusy(false)
    }
  }

  const invalid = !selected?.enabled || Boolean(result) || selected.lockSelection && !targets.length
    || !selected.readOnly && (!confirmed || !note.trim())

  return <Modal open title={'设备操作 · ' + cabinet} onCancel={onClose} onOk={() => void submit()} width={600}
    confirmLoading={busy} okText={selected?.readOnly ? '查询' : '提交指令'} okButtonProps={{ disabled: invalid }}>
    <label style={field}>
      操作
      <Select value={selected?.id} onChange={changeAction} disabled={busy} placeholder="选择操作" options={actions.map(action => ({
        value: action.id, label: action.label + (action.enabled ? '' : ' · 待验收或配置'),
      }))} />
    </label>
    {selected?.lockSelection && <label style={field}>目标锁号
      {singleBox ? <Select options={boxes} value={targets[0]} disabled={busy || Boolean(result)}
        onChange={value => { setTargets([value]); setConfirmed(false); setRequestId('') }} />
        : <Select mode="multiple" options={boxes} value={targets} disabled={busy || Boolean(result)}
          onChange={value => { setTargets(value); setConfirmed(false); setRequestId('') }} />}
    </label>}
    {objectPayload && Object.entries(objectPayload).map(([key, value]) => <label key={key} style={field}>
      {fieldLabels[key] || key}
      {key === 'state' || key === 'isOpen'
        ? <Select value={String(value)} disabled={busy || !!result || !selected?.enabled}
          options={[{ value: '0', label: '开启' }, { value: '1', label: '关闭' }]}
          onChange={next => fieldValue(key, next)} />
        : <Input type={key === 'password' ? 'password' : typeof value === 'number' ? 'number' : key.endsWith('Time') ? 'time' : 'text'}
          value={value} disabled={busy || !!result || !selected?.enabled}
          onChange={event => fieldValue(key, typeof value === 'number' ? Number(event.target.value) : event.target.value)} />}
    </label>)}
    {selected && !objectPayload && !selected.lockSelection && selected.example !== '{}' && <label style={field}>设备参数
      <Input.TextArea value={payload} autoSize={{ minRows: 3, maxRows: 10 }}
        disabled={busy || Boolean(result) || !selected.enabled}
        onChange={event => { setPayload(event.target.value); setRequestId('') }} />
    </label>}
    {selected?.photo && <label style={field}>头像文件
      <input key={selected.id} type="file" accept="image/png,image/jpeg" disabled={busy || !selected.enabled || Boolean(result)}
        onChange={event => { setImage(event.target.files?.[0]); setRequestId('') }} />
    </label>}
    {selected && !selected.readOnly && <>
      <label style={field}>操作原因
        <Input.TextArea maxLength={300} value={note} disabled={busy || !selected.enabled || Boolean(result)}
          onChange={event => { setNote(event.target.value); setRequestId('') }} />
      </label>
      <Checkbox checked={confirmed} disabled={busy || !selected.enabled || Boolean(result)}
        onChange={event => setConfirmed(event.target.checked)}>
        {singleBox ? '已核对柜机和锁号，并确认目标箱格空置' : '已核对柜机、目标和现场影响'}
      </Checkbox>
    </>}
    {error && <Alert type="error" title={error} />}
    {result && <div style={{ display: 'grid', gap: 8, marginTop: 12 }}>
      <Alert type={result.state === 'acknowledged' ? 'success' : 'warning'}
        title={labels[result.state] || result.state}
        description={result.vendorCode == null ? result.requestId : '设备结果码 ' + result.vendorCode + ' · ' + result.requestId} />
      {result.data != null && <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 260, overflow: 'auto' }}>
        {JSON.stringify(result.data, null, 2)}
      </pre>}
    </div>}
  </Modal>
}

export function DeviceAuditTable({ rows, loading, canConfigure, base, onChanged }: {
  rows: DeviceAudit[]; loading: boolean; canConfigure: boolean; base: string; onChanged: () => void
}) {
  const [reconciling, setReconciling] = useState<DeviceAudit>()
  const [note, setNote] = useState('')
  const [verified, setVerified] = useState(false)
  const [busy, setBusy] = useState(false)

  async function reconcile() {
    if (!reconciling) return
    setBusy(true)
    try {
      await http.post(base + '/cabinets/' + reconciling.cabinet_id + '/actions/' + reconciling.id + '/reconcile',
        { onsiteVerified: verified, note })
      setReconciling(undefined)
      onChanged()
    } catch {
      // The common HTTP handler displays the error.
    } finally {
      setBusy(false)
    }
  }

  const columns: TableColumnsType<DeviceAudit> = [
    { title: '时间', render: (_, row) => new Date(row.started_at).toLocaleString() },
    { title: '柜机 / 锁号', render: (_, row) => row.cabinet_name + (row.lock_numbers ? ' / ' + row.lock_numbers : '') },
    { title: '操作', render: (_, row) => kinds[row.kind] || row.kind },
    { title: '结果', render: (_, row) => <Tag color={row.state === 'unknown' ? 'orange' : undefined}>
      {labels[row.state] || row.state}{row.reconciled_at ? ' · 已现场核实' : ''}
    </Tag> },
    { title: '原因', dataIndex: 'note' },
    { title: '操作者', dataIndex: 'admin_id' },
    { title: '核实说明', render: (_, row) => row.reconciliation_note || '—' },
    { title: '处置', render: (_, row) => canConfigure && row.state === 'unknown' && !row.reconciled_at &&
      <Button onClick={() => { setReconciling(row); setNote(''); setVerified(false) }}>登记核实</Button> },
  ]

  return <>
    <Table<DeviceAudit> aria-label="后台设备操作审计" columns={columns} rowKey="id" loading={loading}
      dataSource={rows} scroll={{ x: 1050 }} pagination={false} />
    {reconciling && <Modal title="登记设备操作核实结果" open onCancel={() => setReconciling(undefined)}
      okText="保存" confirmLoading={busy} okButtonProps={{ disabled: !verified || !note.trim() }}
      onOk={() => void reconcile()}>
      <p>{reconciling.cabinet_name} · {kinds[reconciling.kind] || reconciling.kind}</p>
      <label style={field}>核实说明<Input.TextArea maxLength={300} value={note} onChange={event => setNote(event.target.value)} /></label>
      <Checkbox checked={verified} onChange={event => setVerified(event.target.checked)}>已现场核实设备状态和影响范围</Checkbox>
    </Modal>}
  </>
}
