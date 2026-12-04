import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Button, Card, Checkbox, Input, Modal, Select, Space, Table, Tag, Typography } from 'antd'
import http from '@/api/http'
import AdminDateField from '@/components/AdminDateField'
import AdminFilePicker from '@/components/AdminFilePicker'
import { useAdminStore } from '@/store/admin'
import { DoorDevices } from './Operations'

const path = '/admin/door-access'
type Kind = 'face' | 'card'
type Application = { id: string; kind: Kind; card_no?: string; card_hint: string | null; nickname?: string; created_at: string }
type Gym = { id: string; name: string; org_id: string; configured: boolean; devices?: { id: string; name: string }[] }
type Grant = {
  id: string; gym_name: string; nickname: string; allowed: boolean; state: string; device_name?: string
  expires_at: string | null; face_state: string | null; card_state: string | null; failure: string | null
}
type Account = { userId: string; nickname: string; phoneHint: string; requests: Application[] }

const kindLabel: Record<Kind, string> = { card: '门禁卡', face: '人脸' }
const status: Record<string, string> = {
  queued: '等待下发', syncing: '下发中', active: '已生效', partial: '部分生效',
  failed: '下发失败', revoking: '待撤销', revoked: '已撤销',
}
const label = (state: string | null) => state ? status[state] ?? state : '—'

export default function DoorAccess({ view }: { view: 'applications' | 'grants' | 'enrollment' | 'devices' }) {
  const role = useAdminStore(state => state.admin?.role)
  const [gyms, setGyms] = useState<Gym[]>([])
  const [queue, setQueue] = useState<Application[]>([])
  const [offset, setOffset] = useState(0)
  const [grants, setGrants] = useState<Grant[]>([])
  const [gym, setGym] = useState('')
  const [phone, setPhone] = useState('')
  const [account, setAccount] = useState<Account>()
  const [selected, setSelected] = useState<string[]>([])
  const [deviceIds, setDeviceIds] = useState<string[]>([])
  const [faceId, setFaceId] = useState<string>()
  const [cardId, setCardId] = useState<string>()
  const [endDate, setEndDate] = useState('')
  const [entryKind, setEntryKind] = useState<Kind>('card')
  const [entryCard, setEntryCard] = useState('')
  const [photo, setPhoto] = useState<File>()
  const [photoUrl, setPhotoUrl] = useState('')
  const [showPhoto, setShowPhoto] = useState(false)
  const [consent, setConsent] = useState(false)
  const [preview, setPreview] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [remotePerson, setRemotePerson] = useState('')
  const [confirm, setConfirm] = useState<{ title: string; run: () => Promise<unknown> }>()
  const org = gyms.find(item => item.id === gym)?.org_id
  const canRemove = role === 'super' || role === 'org_admin'
  const targetGyms = gyms.filter(item => selected.includes(item.id))
  const targetDevices = targetGyms.flatMap(item =>
    (item.devices ?? []).map(device => ({ value: device.id, label: `${item.name} · ${device.name}` })))
  const mixedTargets = targetDevices.length > 0 && targetGyms.some(item => !item.devices?.length)

  const reload = useCallback(async (signal?: AbortSignal) => {
    const [available, records, applications] = await Promise.all([
      view === 'applications' ? Promise.resolve([]) : http.get<Gym[]>(`${path}/gyms`, { signal }),
      view === 'grants' ? http.get<Grant[]>(`${path}/grants`, { signal }) : Promise.resolve([]),
      view === 'applications' && role === 'super' ? http.get<Application[]>(`${path}/queue`, { signal, params: { offset } }) : Promise.resolve([]),
    ])
    if (signal?.aborted) return
    setGyms(available)
    setGrants(records)
    setQueue(applications)
  }, [view, role, offset])

  useEffect(() => {
    const controller = new AbortController()
    void reload(controller.signal).catch(() => {})
    return () => controller.abort()
  }, [reload])

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  useEffect(() => {
    if (!photo) return
    const url = URL.createObjectURL(photo)
    setPhotoUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [photo])

  async function run(operation: () => Promise<unknown>, success: string) {
    setBusy(true)
    setNotice('')
    try {
      await operation()
      setNotice(success)
      await reload()
      return true
    } catch {
      return false
    } finally {
      setBusy(false)
    }
  }

  function clearAccount() {
    setAccount(undefined)
    setSelected([])
    setDeviceIds([])
    setFaceId(undefined)
    setCardId(undefined)
    setPhoto(undefined)
    setConsent(false)
    setEntryCard('')
    setRemotePerson('')
  }

  async function locate() {
    const result = await http.post<Account>(`${path}/lookup`, { gymId: gym, phone })
    setAccount(result)
    setSelected(gyms.find(item => item.id === gym)?.configured ? [gym] : [])
    setDeviceIds([])
  }

  function submitEnrollment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const body = new FormData()
    body.set('gymId', gym)
    body.set('phone', phone)
    body.set('kind', entryKind)
    if (entryKind === 'card') body.set('cardNo', entryCard)
    if (entryKind === 'face' && photo) {
      body.set('photo', photo)
      body.set('consent', String(consent))
    }
    const form = event.currentTarget
    void run(async () => {
      await http.post(`${path}/enroll`, body)
      form.reset()
      setPhoto(undefined)
      setConsent(false)
      setEntryCard('')
      await locate()
    }, '已代录凭证，可选择门店下发')
  }

  function remove(kind: Kind) {
    if (!account) return
    setConfirm({
      title: kind === 'face' ? '删除本组织的人脸凭证？' : '解绑本组织的门禁卡？',
      run: () => http.post(`${path}/remove`, { userId: account.userId, gymId: gym, kind }),
    })
  }

  const approved = (kind: Kind) => (account?.requests ?? []).filter(item => item.kind === kind)
    .map(item => ({ value: item.id, label: `${kindLabel[kind]} ${item.card_hint ?? ''} · ${new Date(item.created_at).toLocaleString()}` }))

  return (
    <Space orientation="vertical" size="middle" style={{ display: 'flex' }}>
      {view === 'devices' ? <DoorDevices gyms={gyms} /> : <>
      <div className="admin-actions">
        <Button loading={busy} onClick={() => void run(() => Promise.resolve(), '已刷新')}>刷新状态</Button>
      </div>
      {notice && <Typography.Text role="status" type="success">{notice}</Typography.Text>}
      {view === 'applications' && <Card size="small">
        <Table<Application> rowKey="id" dataSource={queue} pagination={false} size="small" scroll={{ x: 570 }}
          locale={{ emptyText: '暂无待审核申请' }} columns={[
            { title: '账号', dataIndex: 'nickname' },
            { title: '凭证', render: (_, item) => item.kind === 'card' ? `门禁卡 · ${item.card_no}` : '人脸' },
            { title: '提交时间', render: (_, item) => new Date(item.created_at).toLocaleString() },
            { title: '操作', render: (_, item) => <Space wrap>
              {item.kind === 'face' && <Button disabled={busy} onClick={() => void run(async () => {
                const blob = await http.get<Blob>(`${path}/requests/${item.id}/photo`, { responseType: 'blob' })
                setPreview(URL.createObjectURL(blob))
              }, '已打开人脸审核照片')}>查看照片</Button>}
              <Button disabled={busy} type="primary" autoInsertSpace={false} onClick={() => void run(() =>
                http.post(`${path}/requests/${item.id}/review`, { approve: true }), '审核已通过')}>通过</Button>
              <Button disabled={busy} autoInsertSpace={false} onClick={() => setConfirm({
                title: '拒绝这条申请？',
                run: () => http.post(`${path}/requests/${item.id}/review`, { approve: false }),
              })}>拒绝</Button>
            </Space> },
          ]} />
        {(offset > 0 || queue.length === 50) && <Space style={{ marginTop: 12 }}>
          <Button disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))}>上一页</Button>
          <Button disabled={queue.length < 50} onClick={() => setOffset(offset + 50)}>下一页</Button>
        </Space>}
      </Card>}

      {(view === 'grants' || view === 'enrollment') && <Card size="small">
        <Space orientation="vertical" size="middle" style={{ display: 'flex' }}>
          <form onSubmit={event => { event.preventDefault(); void run(locate, '已找到训练账号') }}>
            <Space wrap>
              <label htmlFor="door-scope">管理门店</label>
              <Select id="door-scope" aria-label="管理门店" style={{ minWidth: 180 }} value={gym || undefined}
                placeholder="选择门店" options={gyms.map(item => ({ value: item.id, label: item.name }))}
                onChange={value => { setGym(value); clearAccount() }} disabled={busy} />
              <label htmlFor="door-lookup">已验证手机号</label>
              <Input id="door-lookup" value={phone} onChange={event => { setPhone(event.target.value); clearAccount() }}
                inputMode="numeric" autoComplete="off" maxLength={11} disabled={busy} />
              <Button htmlType="submit" loading={busy} disabled={!gym || !/^1[3-9][0-9]{9}$/.test(phone)}>查询账号</Button>
            </Space>
          </form>
          {account && <>
            <Typography.Text strong>{account.nickname} · {account.phoneHint}</Typography.Text>
            {view === 'grants' && <form onSubmit={event => {
              event.preventDefault()
              void run(() => http.post(`${path}/grants`, {
                userId: account.userId, gymIds: selected, deviceIds, faceId, cardId, endDate: endDate || undefined,
              }), deviceIds.length ? '已提交设备授权，等待海康确认' : '已提交门店授权，等待设备确认')
            }}>
              <Space wrap>
                <label htmlFor="door-target">授权门店</label>
                <Select id="door-target" aria-label="授权门店" style={{ minWidth: 200 }} mode="multiple" value={selected}
                  options={gyms.filter(item => item.org_id === org).map(item => ({
                    value: item.id, label: item.configured ? item.name : `${item.name}（设备未配置）`, disabled: !item.configured,
                  }))} onChange={ids => { setSelected(ids); setDeviceIds([]) }} disabled={busy} />
                {targetDevices.length > 0 && <>
                  <label htmlFor="door-target-devices">下发设备</label>
                  <Select id="door-target-devices" aria-label="下发设备" mode="multiple" value={deviceIds} style={{ minWidth: 200 }}
                    options={targetDevices} onChange={setDeviceIds} disabled={busy} />
                </>}
                <label htmlFor="door-face">人脸</label>
                <Select id="door-face" aria-label="人脸凭证" style={{ minWidth: 160 }} value={faceId}
                  allowClear placeholder="沿用已有凭证" options={approved('face')} onChange={setFaceId} disabled={busy} />
                <label htmlFor="door-card">门禁卡</label>
                <Select id="door-card" aria-label="门禁卡凭证" style={{ minWidth: 160 }} value={cardId}
                  allowClear placeholder="沿用已有凭证" options={approved('card')} onChange={setCardId} disabled={busy} />
                <label htmlFor="door-end">结束日期（留空长期有效）</label>
                <AdminDateField id="door-end" value={endDate} disabled={busy} onChange={setEndDate} />
                <Button htmlType="submit" type="primary" loading={busy}
                  disabled={!selected.length || mixedTargets || (targetDevices.length > 0 && !deviceIds.length)}>下发门禁</Button>
                {mixedTargets && <Typography.Text type="secondary">已绑定设备和既有门店设备请分次下发</Typography.Text>}
              </Space>
            </form>}
            {view === 'enrollment' && <><form onSubmit={submitEnrollment}>
              <Space wrap>
                <label htmlFor="door-entry-kind">代录凭证</label>
                <Select id="door-entry-kind" aria-label="代录凭证类型" options={[
                  { value: 'card', label: '门禁卡' }, { value: 'face', label: '人脸' },
                ]} value={entryKind} onChange={setEntryKind} disabled={busy} />
                {entryKind === 'card' ? <>
                  <label htmlFor="door-entry-card">卡号</label>
                  <Input id="door-entry-card" maxLength={20} pattern="[A-Za-z0-9]{1,20}" required
                    value={entryCard} onChange={event => setEntryCard(event.target.value)} disabled={busy} />
                </> : <>
                  <label htmlFor="door-entry-photo">人脸照片</label>
                  <AdminFilePicker id="door-entry-photo" label={photo ? '更换照片' : '选择照片'} kind="image" disabled={busy}
                    onSelect={file => { setPhoto(file); setConsent(false) }}
                    attachment={photo ? {
                      url: photoUrl, previewLabel: '查看照片', removeLabel: '删除照片',
                      onPreview: () => setShowPhoto(true), onRemove: () => { setPhoto(undefined); setConsent(false) },
                    } : undefined} />
                  <Checkbox checked={consent} disabled={busy} onChange={event => setConsent(event.target.checked)}>
                    已向用户告知并取得向海康传输人脸的单独同意
                  </Checkbox>
                </>}
                <Button htmlType="submit" disabled={busy || (entryKind === 'face' && (!photo || !consent))}>保存代录</Button>
              </Space>
            </form>
            {canRemove && <Space wrap>
              <Button danger disabled={busy} onClick={() => remove('card')}>解绑卡</Button>
              <Button danger disabled={busy} onClick={() => remove('face')}>删除人脸</Button>
            </Space>}
            {canRemove && <details>
              <summary>处理已存在的海康人员</summary>
              <form onSubmit={event => {
                event.preventDefault()
                void run(() => http.post(`${path}/person-link`, {
                  userId: account.userId, gymId: gym, personNo: remotePerson.trim(),
                }), '已核对并关联海康人员')
              }} style={{ marginTop: 8 }}>
                <Space wrap>
                  <label htmlFor="door-person-link">海康人员编号</label>
                  <Input id="door-person-link" value={remotePerson} maxLength={64} required disabled={busy}
                    onChange={event => setRemotePerson(event.target.value)} />
                  <Button htmlType="submit" disabled={busy || !remotePerson.trim()}>核对并关联</Button>
                </Space>
              </form>
            </details>}
            </>}
          </>}
        </Space>
      </Card>}

      {view === 'grants' && <Card size="small">
        <Table<Grant> rowKey="id" dataSource={grants} size="small" scroll={{ x: 800 }}
          locale={{ emptyText: '暂无门店授权' }} columns={[
            { title: '账号', dataIndex: 'nickname' },
            { title: '门店', dataIndex: 'gym_name' },
            { title: '设备', render: (_, item) => item.device_name || '既有门店设备' },
            { title: '结果', render: (_, item) => <><Tag>{label(item.state)}</Tag>{item.failure && <div>{item.failure}</div>}</> },
            { title: '人脸', render: (_, item) => label(item.face_state) },
            { title: '门禁卡', render: (_, item) => label(item.card_state) },
            { title: '截止', render: (_, item) => item.expires_at ? new Date(item.expires_at).toLocaleString() : '长期' },
            { title: '操作', render: (_, item) => item.allowed && <Button danger disabled={busy} onClick={() => setConfirm({
              title: `撤销 ${item.nickname} 在 ${item.gym_name}${item.device_name ? ` · ${item.device_name}` : ''} 的通行权限？`,
              run: () => http.delete(`${path}/grants/${item.id}`),
            })}>{item.device_name ? '撤销设备授权' : '撤销本店授权'}</Button> },
          ]} />
      </Card>}
      {showPhoto && photo && <Modal title="人脸照片预览" open footer={null} onCancel={() => setShowPhoto(false)}>
        <img className="admin-media-preview" src={photoUrl} alt="待保存的人脸照片" />
      </Modal>}
      <Modal title="审核人脸照片" open={Boolean(preview)} onCancel={() => setPreview('')} footer={null}>
        {preview && <img src={preview} alt="待审核的人脸照片" style={{ maxWidth: '100%', maxHeight: 420 }} />}
      </Modal>
      <Modal title={confirm?.title} open={Boolean(confirm)} onCancel={() => setConfirm(undefined)}
        okText="确认" cancelText="取消" confirmLoading={busy}
        onOk={async () => { if (confirm && await run(confirm.run, '操作已提交')) setConfirm(undefined) }} />
      </>}
    </Space>
  )
}
