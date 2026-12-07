import { useEffect, useState } from 'react'
import { Button, Checkbox, DatePicker, Form, Image, Input, Modal, message, Radio, Select, Space, Table, Tag, Typography } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import dayjs, { type Dayjs } from 'dayjs'
import http from '@/api/http'
import AdminFilePicker from '@/components/AdminFilePicker'
import { useAdminStore } from '@/store/admin'
import LinkedDoorUser, { type LinkedDoorAccount } from './LinkedDoorUser'

const path = '/admin/door-access'
const pageSize = 20
const dateFormat = 'YYYY-MM-DD HH:mm'
type Device = { id: string; name: string; min_lead_minutes?: number | null }
type Gym = { id: string; name: string; timezone: string; configured: boolean; devices: Device[] }
type Grant = {
  id: string; nickname: string; gym_name: string; device_name?: string; allowed: boolean; state: string
  face_state?: string; card_state?: string; card_hint?: string; timezone: string
  grant_type: 'regular' | 'window' | 'reservation'; temporary_from?: string; expires_at?: string
}
type Mode = 'new' | 'temporary'
type UserFilters = { gymId?: string; deviceId?: string }

const statuses: Record<string, { label: string; color: string }> = {
  queued: { label: '等待下发', color: 'default' },
  syncing: { label: '下发中', color: 'processing' },
  active: { label: '已生效', color: 'success' },
  partial: { label: '部分生效', color: 'warning' },
  failed: { label: '下发失败', color: 'error' },
  revoking: { label: '待撤销', color: 'warning' },
  revoked: { label: '已撤销', color: 'default' },
}

function statusLabel(state: string) {
  return statuses[state]?.label ?? state
}

function localTime(value: string, timeZone: string) {
  return new Intl.DateTimeFormat('zh-CN', { timeZone, dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23' })
    .format(new Date(value))
}

export default function DoorUsers() {
  const [modal, confirmDialogs] = Modal.useModal()
  const [gyms, setGyms] = useState<Gym[]>([])
  const [draft, setDraft] = useState<UserFilters>({})
  const [filters, setFilters] = useState<UserFilters>({})
  const [rows, setRows] = useState<Grant[]>([])
  const [offset, setOffset] = useState(0)
  const [refresh, setRefresh] = useState(0)
  const [loading, setLoading] = useState(true)
  const [dialog, setDialog] = useState<Mode>()

  useEffect(() => {
    const controller = new AbortController()
    void http.get<Gym[]>(path + '/gyms', { signal: controller.signal }).then(setGyms).catch(() => {})
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void http.get<Grant[]>(path + '/users', { signal: controller.signal, params: { ...filters, offset } })
      .then(setRows)
      .catch(() => { if (!controller.signal.aborted) setRows([]) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [filters, offset, refresh])

  function reload() {
    setLoading(true)
    setRefresh(value => value + 1)
  }

  function applyFilters(next: UserFilters) {
    setFilters(next)
    setOffset(0)
    reload()
  }

  return <div className="admin-view-body">
    {confirmDialogs}
    <form className="admin-filters" onSubmit={event => { event.preventDefault(); applyFilters(draft) }}>
      <div className="admin-filter-field">
        <label htmlFor="door-users-gym">门店</label>
        <Select id="door-users-gym" allowClear value={draft.gymId} placeholder="全部门店" style={{ width: 175 }}
          options={gyms.map(gym => ({ value: gym.id, label: gym.name }))}
          onChange={gymId => setDraft({ gymId })} />
      </div>
      <div className="admin-filter-field">
        <label htmlFor="door-users-device">门禁设备</label>
        <Select id="door-users-device" allowClear value={draft.deviceId} placeholder="全部设备" style={{ width: 175 }}
          options={gyms.find(gym => gym.id === draft.gymId)?.devices.map(device => ({ value: device.id, label: device.name }))}
          disabled={!draft.gymId} onChange={deviceId => setDraft({ ...draft, deviceId })} />
      </div>
      <div className="admin-filter-actions">
        <Button type="primary" htmlType="submit" loading={loading}>查询</Button>
        <Button onClick={() => { setDraft({}); applyFilters({}) }}>重置</Button>
      </div>
    </form>
    <div className="admin-actions">
      <Button type="primary" icon={<PlusOutlined aria-hidden="true" />} onClick={() => setDialog('new')}>新增用户</Button>
      <Button onClick={() => setDialog('temporary')}>临时授权</Button>
      <Button onClick={reload} loading={loading}>刷新</Button>
    </div>
    <Table<Grant> rowKey="id" size="small" loading={loading} scroll={{ x: 900 }} pagination={false}
      locale={{ emptyText: '暂无门禁用户' }} dataSource={rows.slice(0, pageSize)} columns={[
        { title: '用户', dataIndex: 'nickname' },
        { title: '门店', dataIndex: 'gym_name' },
        { title: '门禁设备', dataIndex: 'device_name', render: value => value || '门店旧授权' },
        { title: '通行凭证', render: (_, row) => <Space orientation="vertical" size={0}>
          {row.face_state && <span>人脸 · {statusLabel(row.face_state)}</span>}
          {row.card_state && <span>NFC 卡 {row.card_hint} · {statusLabel(row.card_state)}</span>}
          {!row.face_state && !row.card_state && '—'}
        </Space> },
        { title: '授权类型', render: (_, row) => ({ regular: '常规授权', window: '时间段授权', reservation: '预约授权' })[row.grant_type] },
        { title: '有效时间', render: (_, row) => <Space orientation="vertical" size={0}>
          {row.temporary_from && <span>{localTime(row.temporary_from, row.timezone)} 起</span>}
          {row.expires_at ? <span>{localTime(row.expires_at, row.timezone)} 止</span> : <span>长期</span>}
        </Space> },
        { title: '状态', render: (_, row) => <Tag color={statuses[row.state]?.color}>{statusLabel(row.state)}</Tag> },
        { title: '操作', render: (_, row) => row.allowed && row.grant_type !== 'reservation' ? <Button type="link" danger
          onClick={() => modal.confirm({
            title: '撤销该设备的授权？', content: [row.nickname, row.gym_name, row.device_name].filter(Boolean).join(' · '),
            okText: '撤销授权', okButtonProps: { danger: true },
            onOk: async () => {
              await http.delete(path + '/grants/' + row.id)
              message.success('已提交撤销')
              reload()
            },
          })}>撤销授权</Button> : '—' },
      ]} />
    {(offset > 0 || rows.length > pageSize) && <Space>
      <Button disabled={offset === 0 || loading} onClick={() => { setOffset(offset - pageSize); reload() }}>上一页</Button>
      <span>第 {offset / pageSize + 1} 页</span>
      <Button disabled={rows.length <= pageSize || loading} onClick={() => { setOffset(offset + pageSize); reload() }}>下一页</Button>
    </Space>}
    {dialog && <UserDialog mode={dialog} gyms={gyms} startGym={filters.gymId}
      onClose={() => setDialog(undefined)} onSaved={() => { setDialog(undefined); setOffset(0); reload() }} />}
  </div>
}

function UserDialog({ mode, gyms, startGym, onClose, onSaved }: {
  mode: Mode; gyms: Gym[]; startGym?: string; onClose: () => void; onSaved: () => void
}) {
  const role = useAdminStore(state => state.admin?.role)
  const temporary = mode === 'temporary'
  const title = temporary ? '临时授权' : '新增用户'
  const [gymId, setGymId] = useState(startGym)
  const [deviceIds, setDeviceIds] = useState<string[]>([])
  const [account, setAccount] = useState<LinkedDoorAccount>()
  const [photo, setPhoto] = useState<File>()
  const [photoUrl, setPhotoUrl] = useState('')
  const [preview, setPreview] = useState(false)
  const [consent, setConsent] = useState(false)
  const [card, setCard] = useState('')
  const [window, setWindow] = useState<[Dayjs | null, Dayjs | null]>()
  const [busy, setBusy] = useState(false)
  const gym = gyms.find(item => item.id === gymId)
  const device = gym?.devices.find(item => item.id === deviceIds[0])
  const ready = !!account && !!deviceIds.length && (temporary
    ? device?.min_lead_minutes != null && !!window?.[0] && !!window?.[1]
    : (!photo || consent) && (!card || /^[A-Za-z0-9]{1,20}$/.test(card)))
  const canEnrollFace = role === 'super' || role === 'org_admin'

  useEffect(() => {
    if (!photo) return
    const url = URL.createObjectURL(photo)
    setPhotoUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [photo])

  function changeUser(next?: LinkedDoorAccount) {
    setAccount(next)
    setPhoto(undefined)
    setPhotoUrl('')
    setConsent(false)
    setCard('')
  }

  async function save() {
    if (!ready || !gymId || !account || busy) return
    setBusy(true)
    try {
      if (temporary) {
        await http.post(path + '/temporary-grants', {
          gymId, userId: account.userId, phone: account.phone, deviceId: deviceIds[0], mode: 'window',
          startsAt: window?.[0]?.format('YYYY-MM-DDTHH:mm:ss'), endsAt: window?.[1]?.format('YYYY-MM-DDTHH:mm:ss'),
        })
      } else {
        const body = new FormData()
        body.set('gymId', gymId)
        body.set('userId', account.userId)
        if (account.phone) body.set('phone', account.phone)
        deviceIds.forEach(id => body.append('deviceIds', id))
        if (photo) {
          body.set('photo', photo)
          body.set('consent', String(consent))
        }
        if (card) body.set('cardNo', card)
        await http.post(path + '/users', body)
      }
      message.success('已提交，等待设备下发')
      onSaved()
    } catch {
      // Keep the submitted fields available after the request client displays the error.
    } finally {
      setBusy(false)
    }
  }

  return <Modal open title={title} width={660} okText={temporary ? '提交授权' : '添加用户'}
    onCancel={busy ? undefined : onClose} closable={!busy} mask={{ closable: !busy }}
    cancelButtonProps={{ disabled: !!busy }} confirmLoading={busy}
    okButtonProps={{ disabled: !ready || !!busy }} onOk={() => void save()}>
    <Form layout="horizontal" colon={false} labelCol={{ xs: { span: 24 }, sm: { span: 6 } }}
      wrapperCol={{ xs: { span: 24 }, sm: { span: 18 } }} disabled={!!busy}>
      <Form.Item label="门店" htmlFor="door-user-gym" required>
        <Select id="door-user-gym" aria-label="门店" placeholder="选择门店" value={gymId}
          options={gyms.map(item => ({ value: item.id, label: item.name, disabled: !item.configured || !item.devices.length }))}
          onChange={id => {
            setGymId(id); setDeviceIds([]); changeUser(); setWindow(undefined)
          }} />
      </Form.Item>
      <Form.Item label="关联用户" htmlFor="door-user-account" required>
        <LinkedDoorUser id="door-user-account" gymId={gymId} value={account} disabled={busy} onChange={changeUser} />
        {(account?.faceBound || account?.cardHint) && <Space wrap style={{ marginBlockStart: 8 }}>
          {account.faceBound && <Tag>已绑人脸</Tag>}
          {account.cardHint && <Tag>NFC 卡 {account.cardHint}</Tag>}
        </Space>}
      </Form.Item>
      <Form.Item label="门禁设备" htmlFor="door-user-device" required>
        {temporary ? <Select id="door-user-device" aria-label="门禁设备" placeholder="选择支持时间段授权的设备" value={deviceIds[0]}
          disabled={!gymId}
          options={gym?.devices.map(item => ({
            value: item.id, label: item.min_lead_minutes == null ? item.name + '（时间段授权待验证）' : item.name,
            disabled: item.min_lead_minutes == null,
          }))} onChange={id => setDeviceIds([id])} /> : <Select mode="multiple" id="door-user-device" aria-label="门禁设备" placeholder="选择设备"
          value={deviceIds} disabled={!gymId} options={gym?.devices.map(item => ({ value: item.id, label: item.name }))}
          onChange={setDeviceIds} />}
      </Form.Item>
      {temporary ? <>
        <Form.Item label="授权方式" required extra="一次性授权待设备验证。">
          <Radio.Group value="window" options={[{ value: 'window', label: '时间段授权' }, { value: 'once', label: '一次性授权', disabled: true }]} />
        </Form.Item>
        <Form.Item label="授权时间" required extra={gym && !busy
          ? [gym.timezone, '最长 24 小时', device?.min_lead_minutes != null ? '至少提前 ' + device.min_lead_minutes + ' 分钟' : ''].filter(Boolean).join(' · ') : undefined}>
          <DatePicker.RangePicker style={{ width: '100%' }} value={window} format={dateFormat}
            showTime={{ format: 'HH:mm' }} placeholder={['开始时间', '结束时间']} onChange={value => setWindow(value ?? undefined)} />
        </Form.Item>
      </> : <>
        <Form.Item label="人脸照片" extra={!canEnrollFace ? '由组织管理员录入，或使用用户已录入的人脸。' : undefined}>
          {canEnrollFace && <AdminFilePicker id="door-user-face" label={photo ? '更换人脸照片' : '添加人脸照片'}
            kind="image" disabled={!account || !!busy} onSelect={file => { setPhoto(file); setConsent(false) }}
            attachment={photo ? {
              url: photoUrl, previewLabel: '查看人脸照片', removeLabel: '删除人脸照片', onPreview: () => setPreview(true),
              removeDisabled: !!busy, onRemove: () => { setPhoto(undefined); setPhotoUrl(''); setConsent(false) },
            } : undefined} />}
          {photo && <Checkbox checked={consent} onChange={event => setConsent(event.target.checked)}>
            用户已单独同意采集并使用人脸信息
          </Checkbox>}
          {photo && photoUrl && <Image src={photoUrl} alt="人脸照片" style={{ display: 'none' }}
            preview={{ open: preview, onOpenChange: setPreview }} />}
        </Form.Item>
        <Form.Item label="NFC 卡号" htmlFor="door-user-card"
          validateStatus={card && !/^[A-Za-z0-9]{1,20}$/.test(card) ? 'error' : undefined}>
          <Input id="door-user-card" value={card} disabled={!account} autoComplete="off" maxLength={20}
            placeholder="刷卡或输入卡号" onChange={event => setCard(event.target.value.trim())} />
        </Form.Item>
      </>}
      {!temporary && account && <Typography.Text type="secondary">留空沿用已有凭证，至少需要一项可用凭证。</Typography.Text>}
    </Form>
  </Modal>
}
