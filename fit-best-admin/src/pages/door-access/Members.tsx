import { useEffect, useState } from 'react'
import { Button, Checkbox, Form, Input, Modal, Popconfirm, Select, Space, Table, Tag } from 'antd'
import http from '@/api/http'
import { useAdminStore } from '@/store/admin'
import LinkedDoorUser, { type LinkedDoorAccount } from './LinkedDoorUser'

const prefix = '/admin/door-access'
type Gym = { id: string; name: string }
type Member = {
  id: string
  name: string
  enabled: boolean
  card_no: string | null
  user_id: string | null
  nickname: string | null
  contact_phone: string | null
  sport_preferences: string | null
  habit_sessions: number | null
  habit_minutes: number | null
  phone_hint: string | null
  face_id: string | null
}
type MemberInput = { name: string; cardNo?: string; contactPhone?: string }

export default function DoorMembers() {
  const role = useAdminStore(state => state.admin?.role)
  const canEnrollFace = role === 'super' || role === 'org_admin'
  const writable = canEnrollFace || role === 'gym_admin'
  const [gyms, setGyms] = useState<Gym[]>([])
  const [gym, setGym] = useState('')
  const [members, setMembers] = useState<Member[]>([])
  const [offset, setOffset] = useState(0)
  const [refresh, setRefresh] = useState(0)
  const [edit, setEdit] = useState<Member | 'new'>()
  const [photoMember, setPhotoMember] = useState<Member>()
  const [photoUrl, setPhotoUrl] = useState('')
  const [file, setFile] = useState<File>()
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [changingStatus, setChangingStatus] = useState<string>()
  const [loading, setLoading] = useState(false)
  const [account, setAccount] = useState<LinkedDoorAccount>()
  const [message, setMessage] = useState('')
  const path = prefix + '/gyms/' + gym + '/members'

  useEffect(() => {
    const controller = new AbortController()
    void http.get<Gym[]>(prefix + '/gyms', { signal: controller.signal }).then(rows => {
      if (controller.signal.aborted) return
      setGyms(rows)
      setGym(rows[0]?.id ?? '')
    }).catch(() => {})
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (!gym) return
    const controller = new AbortController()
    setLoading(true)
    void http.get<Member[]>(path, { params: { offset }, signal: controller.signal }).then(rows => {
      if (!controller.signal.aborted) setMembers(rows)
    }).catch(() => {}).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [gym, path, offset, refresh])

  useEffect(() => () => { if (photoUrl) URL.revokeObjectURL(photoUrl) }, [photoUrl])

  useEffect(() => {
    if (!photoMember?.face_id) return
    const controller = new AbortController()
    void http.get<Blob>(path + '/' + photoMember.id + '/face', {
      responseType: 'blob', signal: controller.signal,
    }).then(photo => {
      if (!controller.signal.aborted) setPhotoUrl(URL.createObjectURL(photo))
    }).catch(() => {})
    return () => controller.abort()
  }, [path, photoMember])

  function openEdit(row: Member | 'new') {
    setAccount(undefined)
    setMessage('')
    setEdit(row)
  }

  async function save(input: MemberInput) {
    if (!edit || busy) return
    const payload = { ...input, contactPhone: input.contactPhone?.trim() ?? '', cardNo: input.cardNo?.trim() ?? '', phone: account?.phone, accountId: account?.userId }
    setBusy(true)
    try {
      if (edit === 'new') await http.post(path, payload)
      else await http.put(path + '/' + edit.id, payload)
      setMessage('会员资料已保存')
      setEdit(undefined)
      setRefresh(value => value + 1)
    } catch {
      // The API client displays the server error.
    } finally {
      setBusy(false)
    }
  }

  async function setStatus(row: Member, enabled: boolean) {
    if (changingStatus) return
    setChangingStatus(row.id)
    setMessage('')
    try {
      await http.put(path + '/' + row.id + '/status', { enabled })
      setMessage(enabled ? '会员已启用' : '会员已禁用')
      setRefresh(value => value + 1)
    } catch {
      // The API client displays the server error.
    } finally {
      setChangingStatus(undefined)
    }
  }

  function openPhoto(row: Member) {
    setFile(undefined)
    setConsent(false)
    setPhotoUrl('')
    setPhotoMember(row)
  }

  async function savePhoto() {
    if (!photoMember || !file || !consent) return
    setBusy(true)
    try {
      const body = new FormData()
      body.set('photo', file)
      body.set('consent', 'true')
      await http.post(path + '/' + photoMember.id + '/face', body)
      setMessage('人脸照片已保存')
      setPhotoMember(undefined)
      setPhotoUrl('')
      setRefresh(value => value + 1)
    } catch {
      // The API client displays the server error.
    } finally {
      setBusy(false)
    }
  }

  const editing = edit && edit !== 'new' ? edit : undefined
  return <Space orientation="vertical" size="middle" style={{ display: 'flex' }}>
    <Space wrap>
      <label htmlFor="member-gym">管理门店</label>
      <Select id="member-gym" aria-label="管理门店" style={{ minWidth: 180 }} value={gym || undefined}
        onChange={value => { setMembers([]); setGym(value); setOffset(0) }}
        options={gyms.map(item => ({ label: item.name, value: item.id }))} />
      {writable && <Button type="primary" disabled={!gym} onClick={() => openEdit('new')}>新建会员</Button>}
      <Button disabled={!gym} onClick={() => setRefresh(value => value + 1)}>刷新</Button>
    </Space>
    {message && <span role="status">{message}</span>}
    <Table<Member> rowKey="id" loading={loading} dataSource={members} pagination={false} scroll={{ x: 970 }}
      locale={{ emptyText: '暂无会员资料' }} columns={[
        { title: '姓名', dataIndex: 'name' },
        { title: '状态', render: (_, row) => row.enabled === false ? <Tag>已禁用</Tag> : <Tag color="success">已启用</Tag> },
        { title: '联系电话', dataIndex: 'contact_phone', render: value => value || '未录入' },
        { title: '卡号', render: (_, row) => row.card_no || '未录入' },
        { title: '健身资料', render: (_, row) => [
          row.sport_preferences,
          row.habit_sessions != null && `每周 ${row.habit_sessions} 次`,
          row.habit_minutes != null && `每次 ${row.habit_minutes} 分钟`,
        ].filter(Boolean).join(' · ') || '未填写' },
        { title: '人脸照片', render: (_, row) => row.face_id || (canEnrollFace && row.user_id)
          ? <Button onClick={() => openPhoto(row)}>{row.face_id ? '查看照片' : '代录人脸'}</Button>
          : '未录入' },
        { title: '关联账号', render: (_, row) => row.user_id ? [row.nickname, row.phone_hint].filter(Boolean).join(' · ') : '未关联' },
        ...(writable ? [{
          title: '操作',
          render: (_: unknown, row: Member) => {
            const enabling = row.enabled === false
            const action = enabling ? '启用' : '禁用'
            return <Space>
              <Button onClick={() => openEdit(row)}>编辑</Button>
              <Popconfirm title={action + '会员「' + row.name + '」？'}
                description={enabling ? undefined : '禁用后，该会员无法办理会员卡或自助操作预约。'}
                okText={'确认' + action} cancelText="取消" okButtonProps={{ danger: !enabling }}
                onConfirm={() => setStatus(row, enabling)}>
                <Button danger={!enabling} loading={changingStatus === row.id} disabled={Boolean(changingStatus)}>{action}</Button>
              </Popconfirm>
            </Space>
          },
        }] : []),
      ]} />
    <Space>
      <Button disabled={loading || offset === 0} onClick={() => setOffset(offset - 100)}>上一页</Button>
      <Button disabled={loading || members.length < 100} onClick={() => setOffset(offset + 100)}>下一页</Button>
    </Space>
    <Modal title={editing ? '编辑会员' : '新建会员'} open={Boolean(edit)} footer={null} destroyOnHidden
      closable={!busy} maskClosable={!busy} onCancel={() => { if (!busy) setEdit(undefined) }}>
      {edit && <Form<MemberInput> layout="vertical" onFinish={save} initialValues={{
        name: editing?.name ?? '', contactPhone: editing?.contact_phone ?? '', cardNo: editing?.card_no ?? '',
      }}>
        <Form.Item name="name" label="会员姓名" rules={[{ required: true, whitespace: true, message: '请输入会员姓名' }]}>
          <Input maxLength={120} disabled={busy} />
        </Form.Item>
        <Form.Item name="contactPhone" label="联系电话" rules={[{ pattern: /^[+0-9][0-9 ()-]{2,31}$/, message: '请输入有效的联系电话' }]}>
          <Input type="tel" maxLength={32} disabled={busy} />
        </Form.Item>
        <Form.Item name="cardNo" label="门禁卡号">
          <Input maxLength={20} autoComplete="off" disabled={busy} />
        </Form.Item>
        <Form.Item label="关联用户" htmlFor={editing?.user_id ? undefined : 'member-linked-user'}>
          {editing?.user_id ? <span>{editing.nickname} · {editing.phone_hint}</span>
            : <LinkedDoorUser id="member-linked-user" gymId={gym} value={account} disabled={busy} onChange={setAccount} />}
        </Form.Item>
        <Button type="primary" htmlType="submit" loading={busy}>保存会员</Button>
      </Form>}
    </Modal>
    <Modal title={photoMember ? photoMember.name + ' · 人脸照片' : '人脸照片'} open={Boolean(photoMember)} footer={null}
      closable={!busy} maskClosable={!busy} onCancel={() => {
        if (!busy) { setPhotoMember(undefined); setPhotoUrl('') }
      }}>
      <Space orientation="vertical" size="middle">
        {photoUrl && <img src={photoUrl} alt="当前人脸认证照片" style={{ maxWidth: '100%', maxHeight: 320 }} />}
        {!photoMember?.face_id && <p>尚未录入人脸照片</p>}
        {canEnrollFace && <>
          <input type="file" accept="image/*" aria-label="上传人脸照片" disabled={busy}
            onChange={event => setFile(event.target.files?.[0])} />
          <Checkbox checked={consent} disabled={busy} onChange={event => setConsent(event.target.checked)}>会员已同意人脸用于门禁</Checkbox>
          <Button type="primary" disabled={!file || !consent} loading={busy}
            onClick={() => void savePhoto()}>{photoMember?.face_id ? '替换并删除旧照片' : '保存照片'}</Button>
        </>}
      </Space>
    </Modal>
  </Space>
}
