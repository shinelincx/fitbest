import { useEffect, useState } from 'react'
import { Alert, Button, DatePicker, Input, InputNumber, Modal, Select, Switch, Table, TimePicker } from 'antd'
import dayjs from 'dayjs'
import http from '@/api/http'
import { adminApi } from '@/api/admin'

const api = '/admin/store-reservations'
const weekdays = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'].map((label, i) => ({ label, value: i + 1 }))
const status: Record<string, string> = {
  confirmed: '已确认', cancel_pending: '取消待核实', cancelled: '已取消', finished: '已结束',
  queued: '等待下发', syncing: '下发中', active: '已生效', partial: '部分生效',
  failed: '下发失败', revoking: '待确认撤权', revoked: '已撤权',
}
type Period = { start: string; end: string; capacity: number }
type Week = Period & { day: number }
type Exception = { date: string; periods: Period[] }
type Rule = {
  enabled: boolean; deviceId: string | null; daysAhead: number; cutoffMinutes: number | null
  earlyMinutes: number; weekly: Week[]; exceptions: Exception[]
}
type Device = { id: string; name: string; min_lead_minutes: number | null; early_entry_verified: boolean | null }
type Booking = {
  id: string; starts_at: string; ends_at: string; opens_at: string; entered_at: string | null
  timezone: string; entrance_name: string; state: string; door_state: string
  face_state: string | null; card_state: string | null; failure: string | null
  notified_at: string | null; cancel_reason: string | null; nickname?: string; phone_hint?: string
}

const defaultPeriod = (): Period => ({ start: '18:00', end: '19:00', capacity: 1 })
const flex = { display: 'flex', flexWrap: 'wrap' as const, gap: 12, alignItems: 'center' as const }
const field = { display: 'inline-flex', alignItems: 'center', gap: 8 }
const section = { display: 'grid', gap: 12 }
function local(value: string, timeZone: string) {
  return new Intl.DateTimeFormat('zh-CN', { timeZone, dateStyle: 'short', timeStyle: 'short' }).format(new Date(value))
}

function PeriodFields({ period, change, label }: { period: Period; change: (value: Period) => void; label: string }) {
  return <>
    <label style={field}>开始时间
      <TimePicker aria-label={label + '开始时间'} format="HH:mm" allowClear={false} value={dayjs('2000-01-01T' + period.start)} onChange={value => {
        if (value) change({ ...period, start: value.format('HH:mm') })
      }} />
    </label>
    <label style={field}>结束时间
      <TimePicker aria-label={label + '结束时间'} format="HH:mm" allowClear={false} value={dayjs('2000-01-01T' + period.end)} onChange={value => {
        if (value) change({ ...period, end: value.format('HH:mm') })
      }} />
    </label>
    <label style={field}>名额
      <InputNumber aria-label={label + '名额'} min={1} max={1000} value={period.capacity} onChange={value => change({ ...period, capacity: value ?? 1 })} />
    </label>
  </>
}

export default function StoreReservations({ view = 'bookings' }: { view?: 'bookings' | 'rules' | 'schedule' | 'exceptions' | 'closures' | 'verification' }) {
  const [gyms, setGyms] = useState<{ id: string; name: string; orgName: string }[]>([])
  const [gym, setGym] = useState('')
  const [rule, setRule] = useState<Rule>()
  const [devices, setDevices] = useState<Device[]>([])
  const [rows, setRows] = useState<Booking[]>([])
  const [date, setDate] = useState<string>()
  const [state, setState] = useState<string>()
  const [door, setDoor] = useState<string>()
  const [page, setPage] = useState(0)
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [affected, setAffected] = useState<Booking[] | null>(null)
  const [closureDate, setClosureDate] = useState<string>()
  const [cancel, setCancel] = useState<Booking>()
  const [reason, setReason] = useState('')
  const [verifiedNoEntry, setVerifiedNoEntry] = useState(false)
  const [contact, setContact] = useState<string>()
  const [proof, setProof] = useState('')
  const [lead, setLead] = useState<number | null>(null)
  const [early, setEarly] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    adminApi.gyms().then(data => {
      if (!controller.signal.aborted) {
        setGyms(data)
        setGym(previous => previous || data[0]?.id || '')
      }
    }).catch(() => setError('门店加载失败'))
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (!gym || view === 'closures') return
    const controller = new AbortController()
    const signal = controller.signal
    const path = api + '/gyms/' + gym
    const work = view === 'rules' || view === 'verification'
      ? Promise.all([http.get<Rule>(path, { signal }), http.get<Device[]>(path + '/devices', { signal })])
          .then(([settings, targets]) => {
            if (!signal.aborted) { setRule(settings); setDevices(targets) }
          })
      : view !== 'bookings'
        ? http.get<Rule>(path, { signal }).then(settings => { if (!signal.aborted) setRule(settings) })
        : http.get<Booking[]>(path + '/bookings', { signal, params: { date, state, door, offset: page * 100 } })
          .then(data => { if (!signal.aborted) setRows(data) })
    work.catch(() => { if (!signal.aborted) setError('加载失败，请刷新后重试') })
    return () => controller.abort()
  }, [gym, view, date, state, door, page, revision])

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

  const path = api + '/gyms/' + gym
  const reload = () => setRevision(v => v + 1)
  const changeRule = (patch: Partial<Rule>) => setRule(previous => previous ? { ...previous, ...patch } : previous)
  const bookingRows = [
    { title: '预约人', key: 'person', render: (_: unknown, item: Booking) => [item.nickname, item.phone_hint].filter(Boolean).join(' · ') || '—' },
    { title: '预约时段', key: 'time', render: (_: unknown, item: Booking) => local(item.starts_at, item.timezone) + ' – ' + local(item.ends_at, item.timezone) },
    { title: '入口', dataIndex: 'entrance_name' },
    { title: '预约', dataIndex: 'state', render: (value: string) => status[value] || value },
    { title: '门禁', key: 'door', render: (_: unknown, item: Booking) => <div>
      <div>{status[item.door_state] || item.door_state}</div>
      {item.face_state === 'active' && <div>刷脸可用</div>}
      {item.card_state === 'active' && <div>刷卡可用</div>}
      {item.entered_at && <div>已入场 · {local(item.entered_at, item.timezone)}</div>}
      {item.notified_at && <div>已发异常通知</div>}
      {item.failure && <div>{item.failure}</div>}
    </div> },
    { title: '处理', key: 'actions', render: (_: unknown, item: Booking) => <div style={flex}>
      {['queued', 'syncing', 'partial', 'failed', 'revoking'].includes(item.door_state) &&
        <Button disabled={busy} onClick={() => void action(async () => { await http.post(api + '/' + item.id + '/retry'); reload() }, '已登记重试')}>重试门禁</Button>}
      {(item.notified_at || item.state === 'cancelled') &&
        <Button disabled={busy} onClick={() => void action(async () => {
          const result = await http.post<{ phone: string }>(api + '/' + item.id + '/contact')
          setContact(result.phone)
        }, '')}>联系预约人</Button>}
      {(['confirmed', 'cancel_pending'].includes(item.state)) &&
        <Button danger disabled={busy || (item.state === 'cancel_pending' && item.door_state !== 'revoked')}
          onClick={() => { setReason(''); setVerifiedNoEntry(false); setCancel(item) }}>
          {item.state === 'cancel_pending' ? '核实未入场并取消' : '取消预约'}
        </Button>}
    </div> },
  ]

  return <div style={section}>
    <div style={flex}>
      <label style={field}>门店
        <Select aria-label="门店" value={gym || undefined} style={{ minWidth: 160 }} disabled={busy} options={gyms.map(item => ({ value: item.id, label: item.name + ' · ' + item.orgName }))}
          onChange={value => { setGym(value); setRule(undefined); setDevices([]); setRows([]); setPage(0); setProof(''); setLead(null); setEarly(false); setClosureDate(undefined); setAffected(null); setNotice(''); setError('') }} />
      </label>
      <Button disabled={!gym || busy} onClick={reload}>刷新</Button>
    </div>
    {error && <Alert type="error" showIcon title={error} />}
    {notice && <Alert type="success" showIcon title={notice} />}
    {!gyms.length && !error && <p>暂无可管理门店</p>}
    {gym && view === 'bookings' && <>
      <div style={flex}>
        <label style={field}>预约日期
          <DatePicker aria-label="预约日期" value={date ? dayjs(date) : undefined} onChange={value => { setPage(0); setDate(value?.format('YYYY-MM-DD')) }} />
        </label>
        <label style={field}>预约状态
          <Select allowClear aria-label="预约状态" style={{ minWidth: 140 }} value={state} onChange={value => { setPage(0); setState(value) }}
            options={['confirmed', 'cancel_pending', 'cancelled', 'finished'].map(value => ({ value, label: status[value] }))} />
        </label>
        <label style={field}>门禁状态
          <Select allowClear aria-label="门禁状态" style={{ minWidth: 140 }} value={door} onChange={value => { setPage(0); setDoor(value) }}
            options={['queued', 'syncing', 'active', 'partial', 'failed', 'revoking', 'revoked'].map(value => ({ value, label: status[value] }))} />
        </label>
      </div>
      <Table rowKey="id" columns={bookingRows} dataSource={rows} pagination={false} scroll={{ x: 710 }} />
      <div style={flex}>
        <Button disabled={page === 0} onClick={() => setPage(page - 1)}>上一页</Button>
        <Button disabled={rows.length < 100} onClick={() => setPage(page + 1)}>下一页</Button>
      </div>
    </>}
    {gym && rule && (view === 'rules' || view === 'schedule' || view === 'exceptions') && (
      <section className="admin-list-panel" style={section}>
        {view === 'rules' && <div style={flex}>
          <label style={field}>开放预约
            <Switch aria-label="开放预约" checked={rule.enabled} onChange={enabled => changeRule({ enabled })} />
          </label>
          <label style={field}>预约入口设备
            <Select aria-label="预约入口设备" allowClear style={{ minWidth: 180 }} value={rule.deviceId ?? undefined}
              onChange={(value: string | undefined) => { changeRule({ deviceId: value ?? null }); setProof(''); setLead(null); setEarly(false) }}
              options={devices.map(item => ({ value: item.id, label: item.name + (item.min_lead_minutes ? ' · 已登记验收' : ' · 待验收') }))} />
          </label>
          <label style={field}>可预约天数
            <InputNumber aria-label="可预约天数" min={1} max={31} value={rule.daysAhead} onChange={value => changeRule({ daysAhead: value ?? 7 })} />
          </label>
          <label style={field}>最晚预约提前分钟数
            <InputNumber aria-label="最晚预约提前分钟数" min={0} max={1440} value={rule.cutoffMinutes} onChange={cutoffMinutes => changeRule({ cutoffMinutes })} />
          </label>
          <label style={field}>提前入场分钟数
            <InputNumber aria-label="提前入场分钟数" min={0} max={120} value={rule.earlyMinutes} onChange={value => changeRule({ earlyMinutes: value ?? 0 })} />
          </label>
        </div>}
        {view === 'schedule' && <>
        {rule.weekly.map((period, index) => <div key={index} style={flex}>
          <label style={field}>星期
            <Select aria-label={'排班星期 ' + (index + 1)} style={{ minWidth: 90 }} value={period.day} options={weekdays}
              onChange={day => changeRule({ weekly: rule.weekly.map((item, i) => i === index ? { ...item, day } : item) })} />
          </label>
          <PeriodFields label={'排班 ' + (index + 1)} period={period}
            change={value => changeRule({ weekly: rule.weekly.map((item, i) => i === index ? { ...value, day: period.day } : item) })} />
          <Button onClick={() => changeRule({ weekly: rule.weekly.filter((_, i) => i !== index) })}>移除</Button>
        </div>)}
        <div><Button onClick={() => changeRule({ weekly: [...rule.weekly, { ...defaultPeriod(), day: 1 }] })}>添加每周时段</Button></div>
        </>}
        {view === 'exceptions' && <>
        {rule.exceptions.map((item, index) => {
          const update = (value: Exception) => changeRule({ exceptions: rule.exceptions.map((other, i) => i === index ? value : other) })
          return <div style={section} key={index}>
            <div style={flex}>
              <label style={field}>例外日期
                <DatePicker aria-label={'例外日期 ' + (index + 1)} value={item.date ? dayjs(item.date) : undefined} onChange={value => update({ ...item, date: value?.format('YYYY-MM-DD') || '' })} />
              </label>
              <Button onClick={() => update({ ...item, periods: [...item.periods, defaultPeriod()] })}>添加时段</Button>
              <Button onClick={() => changeRule({ exceptions: rule.exceptions.filter((_, i) => i !== index) })}>移除日期</Button>
              {item.periods.length === 0 && <span>当天暂停受理</span>}
            </div>
            {item.periods.map((period, j) => <div key={j} style={flex}>
              <PeriodFields label={'例外 ' + (index + 1) + ' 时段 ' + (j + 1)} period={period}
                change={value => update({ ...item, periods: item.periods.map((other, k) => j === k ? value : other) })} />
              <Button onClick={() => update({ ...item, periods: item.periods.filter((_, k) => j !== k) })}>移除时段</Button>
            </div>)}
          </div>
        })}
        <div><Button onClick={() => changeRule({ exceptions: [...rule.exceptions, { date: '', periods: [] }] })}>添加日期例外</Button></div>
        </>}
        <div><Button type="primary" loading={busy}
          onClick={() => void action(async () => { setRule(await http.put<Rule>(path, rule, { params: { section: view } })) }, '已保存')}>
          {view === 'rules' ? '保存预约规则' : view === 'schedule' ? '保存排班' : '保存日期例外'}
        </Button></div>
      </section>
    )}
    {gym && view === 'verification' && rule && !rule.deviceId && <Alert type="info" title="请先在预约规则中选择入口设备" />}
    {gym && view === 'verification' && rule?.deviceId && <section aria-label="门禁验收" className="admin-list-panel" style={section}>
        <div style={flex}>
          <label style={field}>实测最短准备时间
            <InputNumber aria-label="实测最短准备时间" min={1} max={1440} value={lead} onChange={setLead} />
          </label>
          <label style={field}>提前入场已验证
            <Switch aria-label="提前入场已验证" checked={early} onChange={setEarly} />
          </label>
          <label style={field}>验收记录
            <Input aria-label="验收记录" value={proof} maxLength={240} onChange={event => setProof(event.target.value)} />
          </label>
          <Button loading={busy} disabled={!lead || !proof.trim()} onClick={() => void action(async () => {
            await http.post(path + '/devices/verification', { deviceId: rule.deviceId, minLeadMinutes: lead, earlyEntryVerified: early, evidence: proof })
            reload()
          }, '设备验收已登记')}>登记真机验收</Button>
        </div>
      </section>}
    {gym && view === 'closures' && <section aria-label="临时闭店" className="admin-list-panel" style={section}>
        <div style={flex}>
          <label style={field}>闭店日期
            <DatePicker aria-label="闭店日期" value={closureDate ? dayjs(closureDate) : undefined} onChange={value => setClosureDate(value?.format('YYYY-MM-DD'))} />
          </label>
          <Button disabled={!closureDate} loading={busy} onClick={() => void action(async () => {
            setReason('')
            setAffected(await http.get<Booking[]>(path + '/closure', { params: { date: closureDate } }))
          }, '')}>预览受影响预约</Button>
        </div>
      </section>}
    <Modal title="联系预约人" open={!!contact} onCancel={() => setContact(undefined)}
      footer={<Button onClick={() => setContact(undefined)}>关闭</Button>}>
      {contact && <a href={'tel:' + contact}>{contact}</a>}
    </Modal>
    <Modal title={cancel ? '取消预约' : '确认临时闭店'} open={affected !== null || !!cancel}
      onCancel={() => { if (!busy) { setAffected(null); setCancel(undefined) } }}
      okText={cancel ? '确认取消' : '确认闭店并取消'}
      confirmLoading={busy} okButtonProps={{ danger: true, disabled: !reason.trim() || (cancel?.state === 'cancel_pending' && !verifiedNoEntry) }}
      onOk={() => void action(async () => {
        if (cancel) await http.post(api + '/' + cancel.id + '/cancel', { reason, verifiedNoEntry })
        else await http.post(path + '/closure', { date: closureDate, reason })
        setAffected(null)
        setCancel(undefined)
        reload()
      }, '已登记取消及撤权处置')}>
      {affected !== null && <>
        <p>{closureDate} · 受影响 {affected.length} 笔预约</p>
        <ul>{affected.map(item => <li key={item.id}>{item.nickname || item.id} · {local(item.starts_at, item.timezone)}</li>)}</ul>
      </>}
      {cancel?.state === 'cancel_pending' && <label style={flex}>
        <Switch aria-label="已通过现场记录核实未入场" checked={verifiedNoEntry} onChange={setVerifiedNoEntry} />
        已通过现场记录核实未入场
      </label>}
      <label style={field}>处理理由
        <Input.TextArea aria-label="处理理由" value={reason} maxLength={240} onChange={event => setReason(event.target.value)} />
      </label>
    </Modal>
  </div>
}
