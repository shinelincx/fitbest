import { useState, type FormEvent } from 'react'
import { Button, Input, Modal, Space, Table } from 'antd'
import http from '@/api/http'

type AccountOption = { userId: string; nickname: string; phoneHint: string; faceBound?: boolean; cardHint?: string }
export type LinkedDoorAccount = AccountOption & { phone?: string }
type Filters = { nickname: string; phone: string }

const pageSize = 20
const emptyFilters: Filters = { nickname: '', phone: '' }
const validPhone = /^1[3-9]\d{9}$/

export default function LinkedDoorUser({ id, gymId, value, disabled, onChange }: {
  id: string; gymId?: string; value?: LinkedDoorAccount; disabled?: boolean
  onChange: (account?: LinkedDoorAccount) => void
}) {
  const [open, setOpen] = useState(false)
  return <>
    <Space wrap>
      {value && <span>{value.nickname} · {value.phoneHint}</span>}
      <Button id={id} aria-label={value ? "更换用户" : "选择用户"} disabled={disabled || !gymId} onClick={() => setOpen(true)}>
        {value ? '更换用户' : '选择用户'}
      </Button>
      {value && <Button type="link" disabled={disabled} onClick={() => onChange()}>清除关联</Button>}
    </Space>
    {open && gymId && <AccountPicker gymId={gymId} onClose={() => setOpen(false)} onSelect={account => {
      onChange(account)
      setOpen(false)
    }} />}
  </>
}

function AccountPicker({ gymId, onClose, onSelect }: {
  gymId: string; onClose: () => void; onSelect: (account: LinkedDoorAccount) => void
}) {
  const [draft, setDraft] = useState<Filters>(emptyFilters)
  const [searched, setSearched] = useState<Filters>()
  const [rows, setRows] = useState<AccountOption[]>([])
  const [offset, setOffset] = useState(0)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const searchValid = Boolean(draft.nickname.trim() || draft.phone.trim())
    && (!draft.phone.trim() || validPhone.test(draft.phone.trim()))

  async function search(filters: Filters, from: number) {
    setLoading(true)
    setFailed(false)
    try {
      const results = await http.post<AccountOption[]>('/admin/door-access/user-options', {
        gymId, nickname: filters.nickname.trim(), phone: filters.phone.trim(), offset: from,
      })
      setRows(results)
      setSearched(filters)
      setOffset(from)
    } catch {
      setRows([])
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    event.stopPropagation()
    if (searchValid && !loading) void search(draft, 0)
  }

  return <Modal open title="关联用户" width={680} footer={null} onCancel={onClose}>
    <form className="admin-filters" onSubmit={submit}>
      <div className="admin-filter-field">
        <label htmlFor="door-picker-nickname">用户名</label>
        <Input id="door-picker-nickname" placeholder="昵称" maxLength={64} value={draft.nickname} allowClear
          onChange={event => setDraft({ ...draft, nickname: event.target.value })} />
      </div>
      <div className="admin-filter-field">
        <label htmlFor="door-picker-phone">手机号</label>
        <Input id="door-picker-phone" placeholder="完整手机号" inputMode="numeric" autoComplete="off" maxLength={11}
          value={draft.phone} allowClear onChange={event => setDraft({ ...draft, phone: event.target.value })} />
      </div>
      <Button type="primary" htmlType="submit" disabled={!searchValid} loading={loading}>查询</Button>
    </form>
    <Table<AccountOption> rowKey="userId" size="small" pagination={false} loading={loading} dataSource={rows.slice(0, pageSize)}
      locale={{ emptyText: failed ? '查询失败，请重试' : searched ? '未找到匹配的用户' : '请输入用户名或手机号' }}
      columns={[
        { title: '用户名', dataIndex: 'nickname' },
        { title: '手机号', dataIndex: 'phoneHint' },
        { title: '操作', width: 90, render: (_, account) => <Button type="link" disabled={loading}
          onClick={() => onSelect({ ...account, phone: searched?.phone.trim() || undefined })}>选择</Button> },
      ]} />
    {searched && (offset > 0 || rows.length > pageSize) && <Space style={{ marginTop: 12 }}>
      <Button disabled={loading || offset === 0} onClick={() => void search(searched, offset - pageSize)}>上一页</Button>
      <span>第 {offset / pageSize + 1} 页</span>
      <Button disabled={loading || rows.length <= pageSize} onClick={() => void search(searched, offset + pageSize)}>下一页</Button>
    </Space>}
  </Modal>
}
