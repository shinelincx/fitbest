import { useEffect, useState } from 'react'
import { Alert, Button, Checkbox, DatePicker, Form, Input, Modal, Select, Space, Table, Tag, Typography } from 'antd'
import type { TableColumnsType } from 'antd'
import dayjs from 'dayjs'
import http from '@/api/http'
import { adminApi } from '@/api/admin'
import './storeReservationSettings.css'

const api = '/admin/store-reservations'
const pageSize = 100
const bookingStatus = { confirmed: '已确认', cancel_pending: '取消待核实', cancelled: '已取消', finished: '已结束' }
const doorStatus = {
  queued: '等待下发', syncing: '下发中', active: '已生效', partial: '部分生效',
  failed: '下发失败', revoking: '待确认撤权', revoked: '已撤权',
}
const statusColors: Record<string, string> = {
  confirmed: 'success', cancel_pending: 'warning', active: 'success',
  queued: 'processing', syncing: 'processing', partial: 'warning', failed: 'error', revoking: 'warning',
}
const options = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }))
const bookingOptions = options(bookingStatus)
const doorOptions = options(doorStatus)

type Filters = { gym: string; date?: string; state?: string; door?: string }
type Booking = {
  id: string; starts_at: string; ends_at: string; entered_at: string | null
  timezone: string; entrance_name: string; state: keyof typeof bookingStatus; door_state: keyof typeof doorStatus
  face_state: string | null; card_state: string | null; failure: string | null
  notified_at: string | null; nickname?: string; phone_hint?: string
}

function local(value: string, timeZone: string) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(value))
}

function bookingTime(item: Booking) {
  const start = local(item.starts_at, item.timezone)
  const end = local(item.ends_at, item.timezone)
  return start + ' – ' + (end.slice(0, 10) === start.slice(0, 10) ? end.slice(11) : end)
}

function bookingPerson(item: Booking) {
  return [item.nickname, item.phone_hint].filter(Boolean).join(' · ') || '—'
}

export default function StoreReservations() {
  const [gyms, setGyms] = useState<{ id: string; name: string; orgName: string }[]>([])
  const [draft, setDraft] = useState<Filters>({ gym: '' })
  const [filters, setFilters] = useState<Filters>({ gym: '' })
  const [rows, setRows] = useState<Booking[]>([])
  const [page, setPage] = useState(0)
  const [revision, setRevision] = useState(0)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [cancel, setCancel] = useState<Booking>()
  const [reason, setReason] = useState('')
  const [verifiedNoEntry, setVerifiedNoEntry] = useState(false)
  const [contact, setContact] = useState<string>()

  useEffect(() => {
    const controller = new AbortController()
    adminApi.gyms().then(data => {
      if (controller.signal.aborted) return
      setGyms(data)
      if (!data.length) return
      const first = { gym: data[0].id }
      setDraft(first)
      setFilters(first)
    }).catch(() => {
      if (!controller.signal.aborted) setError('门店加载失败')
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const { gym, ...query } = filters
    if (!gym) return
    const controller = new AbortController()
    const { signal } = controller
    setLoading(true)
    setError('')
    http.get<Booking[]>(api + '/gyms/' + gym + '/bookings', { signal, params: { ...query, offset: page * pageSize } })
      .then(data => { if (!signal.aborted) setRows(data) })
      .catch(() => {
        if (!signal.aborted) {
          setRows([])
          setError('预约记录加载失败，请重新查询')
        }
      }).finally(() => {
        if (!signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [filters, page, revision])

  function applyFilters(next: Filters) {
    setDraft(next)
    setRows([])
    setPage(0)
    setNotice('')
    setFilters({ ...next })
  }

  async function action(work: () => Promise<void>, success: string) {
    setBusy(true)
    setNotice('')
    setError('')
    try {
      await work()
      if (success) setNotice(success)
    } catch {
      setError('操作未完成，请查看请求提示')
    } finally {
      setBusy(false)
    }
  }

  const reload = () => setRevision(v => v + 1)
  const actionsDisabled = busy || loading
  const columns: TableColumnsType<Booking> = [
    { title: '预约人', key: 'person', width: 175, render: (_, item) => bookingPerson(item) },
    { title: '预约时段', key: 'time', width: 225, render: (_, item) => bookingTime(item) },
    { title: '入口设备', dataIndex: 'entrance_name' },
    { title: '预约状态', dataIndex: 'state', width: 125,
      render: (value: Booking['state']) => <Tag color={statusColors[value]}>{bookingStatus[value] || value}</Tag> },
    { title: '门禁状态', key: 'door', width: 230, render: (_, item) => <Space orientation="vertical" size={3}>
      <Tag color={statusColors[item.door_state]}>{doorStatus[item.door_state] || item.door_state}</Tag>
      {(item.face_state === 'active' || item.card_state === 'active') &&
        <Typography.Text type="secondary">{[item.face_state === 'active' && '刷脸', item.card_state === 'active' && '刷卡'].filter(Boolean).join('、')}可用</Typography.Text>}
      {item.entered_at && <Typography.Text type="secondary">已入场 · {local(item.entered_at, item.timezone)}</Typography.Text>}
      {item.notified_at && <Typography.Text type="secondary">已发异常通知</Typography.Text>}
      {item.failure && <Typography.Text type="danger">{item.failure}</Typography.Text>}
    </Space> },
    { title: '操作', key: 'actions', fixed: 'right', width: 225, render: (_, item) => <Space wrap size={4} className="admin-door-commands">
      {['queued', 'syncing', 'partial', 'failed', 'revoking'].includes(item.door_state) &&
        <Button type="link" size="small" disabled={actionsDisabled} onClick={() => void action(async () => {
          await http.post(api + '/' + item.id + '/retry')
          reload()
        }, '已登记重试')}>重试门禁</Button>}
      {(item.notified_at || item.state === 'cancelled') &&
        <Button type="link" size="small" disabled={actionsDisabled} onClick={() => void action(async () => {
          const result = await http.post<{ phone: string }>(api + '/' + item.id + '/contact')
          setContact(result.phone)
        }, '')}>联系预约人</Button>}
      {(['confirmed', 'cancel_pending'].includes(item.state)) &&
        <Button type="link" size="small" danger disabled={actionsDisabled || (item.state === 'cancel_pending' && item.door_state !== 'revoked')}
          onClick={() => { setError(''); setReason(''); setVerifiedNoEntry(false); setCancel(item) }}>
          {item.state === 'cancel_pending' ? '核实未入场并取消' : '取消预约'}
        </Button>}
    </Space> },
  ]

  return <div className="admin-view-body">
    {error && !cancel && <Alert type="error" showIcon title={error} />}
    {notice && <Alert type="success" showIcon title={notice} />}
    <section className="admin-list-panel" aria-label="预约记录">
      <form className="admin-filters" onSubmit={event => { event.preventDefault(); applyFilters(draft) }}>
        <div className="admin-filter-field">
          <label htmlFor="booking-gym">门店</label>
          <Select id="booking-gym" showSearch optionFilterProp="label" value={draft.gym || undefined}
            placeholder="选择门店" style={{ width: 200 }} disabled={busy}
            options={gyms.map(item => ({ value: item.id, label: item.name + ' · ' + item.orgName }))}
            onChange={gym => setDraft({ ...draft, gym })} />
        </div>
        <div className="admin-filter-field">
          <label htmlFor="booking-date">预约日期</label>
          <DatePicker id="booking-date" placeholder="选择日期" format="YYYY-MM-DD" disabled={busy}
            value={draft.date ? dayjs(draft.date) : null} onChange={value => setDraft({ ...draft, date: value?.format('YYYY-MM-DD') })} />
        </div>
        <div className="admin-filter-field">
          <label htmlFor="booking-state">预约状态</label>
          <Select id="booking-state" allowClear placeholder="全部状态" style={{ width: 125 }} value={draft.state}
            disabled={busy} options={bookingOptions} onChange={state => setDraft({ ...draft, state })} />
        </div>
        <div className="admin-filter-field">
          <label htmlFor="booking-door">门禁状态</label>
          <Select id="booking-door" allowClear placeholder="全部状态" style={{ width: 130 }} value={draft.door}
            disabled={busy} options={doorOptions} onChange={door => setDraft({ ...draft, door })} />
        </div>
        <div className="admin-filter-actions">
          <Button type="primary" htmlType="submit" disabled={!draft.gym || busy} loading={loading}>查询</Button>
          <Button disabled={!gyms.length || actionsDisabled} onClick={() => applyFilters({ gym: gyms[0].id })}>重置</Button>
        </div>
      </form>
      <Table rowKey="id" columns={columns} dataSource={rows} pagination={false} size="middle"
        loading={loading} scroll={{ x: 1070 }} locale={{ emptyText: gyms.length ? '暂无匹配的预约记录' : '暂无可管理门店' }} />
      {(page > 0 || rows.length === pageSize) && <div className="admin-filter-actions reservation-record-pages">
        <Button disabled={page === 0 || actionsDisabled} onClick={() => setPage(page - 1)}>上一页</Button>
        <span>第 {page + 1} 页</span>
        <Button disabled={rows.length < pageSize || actionsDisabled} onClick={() => setPage(page + 1)}>下一页</Button>
      </div>}
    </section>
    <Modal title="联系预约人" open={!!contact} onCancel={() => setContact(undefined)}
      footer={<Button onClick={() => setContact(undefined)}>关闭</Button>}>
      {contact && <Typography.Link href={'tel:' + contact}>{contact}</Typography.Link>}
    </Modal>
    <Modal title={cancel?.state === 'cancel_pending' ? '核实未入场并取消' : '取消预约'}
      open={!!cancel} width={520} onCancel={() => { if (!busy) { setCancel(undefined); setError('') } }}
      okText="确认取消" confirmLoading={busy}
      okButtonProps={{ danger: true, disabled: !reason.trim() || (cancel?.state === 'cancel_pending' && !verifiedNoEntry) }}
      onOk={() => void action(async () => {
        if (!cancel) return
        await http.post(api + '/' + cancel.id + '/cancel', { reason: reason.trim(), verifiedNoEntry })
        setCancel(undefined)
        reload()
      }, '已登记取消及撤权处置')}>
      {error && <Alert type="error" showIcon title={error} />}
      {cancel && <div className="reservation-booking-summary">
        <Typography.Text strong>{bookingPerson(cancel)}</Typography.Text>
        <Typography.Text type="secondary">{bookingTime(cancel)}</Typography.Text>
      </div>}
      <Form layout="vertical" disabled={busy}>
        <Form.Item label="处理理由" htmlFor="booking-cancel-reason" required>
          <Input.TextArea id="booking-cancel-reason" value={reason} rows={3} maxLength={240} showCount
            placeholder="请输入处理理由" onChange={event => setReason(event.target.value)} />
        </Form.Item>
        {cancel?.state === 'cancel_pending' && <Checkbox checked={verifiedNoEntry}
          onChange={event => setVerifiedNoEntry(event.target.checked)}>已通过现场记录核实未入场</Checkbox>}
      </Form>
    </Modal>
  </div>
}
