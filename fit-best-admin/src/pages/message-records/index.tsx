import { useEffect, useState } from 'react'
import { Alert, Button, Descriptions, Drawer, Form, Input, Select, Table, Tag } from 'antd'
import type { TableColumnsType } from 'antd'
import http from '@/api/http'

type Row = {
  id: string
  userId: string
  nickname: string
  type: string
  title: string
  createdAt: string
  readAt: string | null
}
type Page = { items: Row[]; total: number }
type Detail = { record: Row; body: string | null; contacts: string[] }
type Filters = { keyword?: string; recipient?: string; type?: string; read?: string; from?: string; to?: string }

const api = '/admin/notifications'
const types: Record<string, string> = { store_reservation: '门店预约', membership: '会员卡' }
const utc = (value: string) => value.slice(0, 19).replace('T', ' ')

function RecordDetail({ id }: { id: string }) {
  const [data, setData] = useState<Detail>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    http.get<Detail>(`${api}/${id}`, { signal: controller.signal }).then(value => {
      if (!controller.signal.aborted) setData(value)
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true)
    })
    return () => controller.abort()
  }, [id, attempt])

  if (failed) return <Alert type="error" title="消息详情加载失败" action={<Button onClick={() => {
    setFailed(false)
    setAttempt(value => value + 1)
  }}>重试</Button>} />
  if (!data) return <p role="status">正在加载消息详情…</p>
  const { record, body, contacts } = data
  return <Descriptions size="small" column={1} styles={{ content: { overflowWrap: 'anywhere' } }} items={[
    { key: 'title', label: '标题', children: record.title },
    { key: 'type', label: '消息类型', children: types[record.type] ?? record.type },
    { key: 'recipient', label: '接收账号', children: <>{record.nickname}<br />{record.userId}</> },
    { key: 'contact', label: '当前联系方式', children: contacts.length ? contacts.join(' · ') : '—' },
    { key: 'created', label: '发出时间（UTC）', children: utc(record.createdAt) },
    { key: 'read', label: '首次已读时间（UTC）', children: record.readAt ? utc(record.readAt) : '未读' },
    { key: 'body', label: '正文', children: <span style={{ whiteSpace: 'pre-wrap' }}>{body || '—'}</span> },
  ]} />
}

export default function MessageRecords() {
  const [form] = Form.useForm<Filters>()
  const [query, setQuery] = useState({ filters: {} as Filters, page: 1, pageSize: 20 })
  const [state, setState] = useState<{ query: typeof query; data?: Page; failed?: boolean }>()
  const [detailId, setDetailId] = useState<string>()
  const current = state?.query === query ? state : undefined

  useEffect(() => {
    const controller = new AbortController()
    const { filters, page, pageSize } = query
    http.get<Page>(api, { params: { ...filters, page, pageSize }, signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setState({ query, data })
    }).catch(() => {
      if (!controller.signal.aborted) setState({ query, failed: true })
    })
    return () => controller.abort()
  }, [query])

  const columns: TableColumnsType<Row> = [
    { title: '标题', dataIndex: 'title', render: (title: string) => <span style={{ overflowWrap: 'anywhere' }}>{title}</span> },
    { title: '消息类型', width: 110, dataIndex: 'type', render: (type: string) => types[type] ?? type },
    { title: '接收账号', width: 190, render: (_, row) => <div style={{ overflowWrap: 'anywhere' }}>
      {row.nickname}<br /><small>{row.userId}</small>
    </div> },
    { title: '发出时间（UTC）', width: 170, dataIndex: 'createdAt', render: utc },
    { title: '状态', width: 78, render: (_, row) => <Tag color={row.readAt ? 'default' : 'blue'}>{row.readAt ? '已读' : '未读'}</Tag> },
    { title: '操作', width: 76, render: (_, row) => <Button type="link"
      aria-label={`查看消息详情 ${row.title}`} onClick={() => setDetailId(row.id)}>详情</Button> },
  ]

  return <section className="admin-list-panel" aria-label="消息记录">
    <Form form={form} layout="inline" className="admin-filters" aria-label="消息记录筛选"
      onFinish={filters => setQuery(prev => ({ ...prev, filters, page: 1 }))}>
      <Form.Item name="keyword" label="内容关键词"><Input allowClear maxLength={200} placeholder="标题或正文" /></Form.Item>
      <Form.Item name="recipient" label="接收账号">
        <Input allowClear maxLength={254} placeholder="用户 ID、昵称、手机号或邮箱" />
      </Form.Item>
      <Form.Item name="type" label="消息类型">
        <Select allowClear virtual={false} placeholder="全部" style={{ minWidth: 100 }}
          options={Object.entries(types).map(([value, label]) => ({ value, label }))} />
      </Form.Item>
      <Form.Item name="read" label="阅读状态">
        <Select allowClear virtual={false} placeholder="全部" style={{ minWidth: 90 }}
          options={[{ value: 'false', label: '未读' }, { value: 'true', label: '已读' }]} />
      </Form.Item>
      <Form.Item name="from" label="发出起始日（UTC）"><Input type="date" /></Form.Item>
      <Form.Item name="to" label="发出结束日（UTC）" dependencies={['from']} rules={[({ getFieldValue }) => ({
        validator: (_, value?: string) => value && getFieldValue('from') > value
          ? Promise.reject(new Error('结束日期不能早于起始日期')) : Promise.resolve(),
      })]}><Input type="date" /></Form.Item>
      <div className="admin-filter-actions">
        <Button htmlType="submit" type="primary">查询</Button>
        <Button onClick={() => {
          form.resetFields()
          setQuery(prev => ({ ...prev, filters: {}, page: 1 }))
        }}>重置</Button>
      </div>
    </Form>
    {current?.failed ? <Alert type="error" title="消息记录加载失败"
      action={<Button onClick={() => setQuery(prev => ({ ...prev }))}>重试</Button>} />
      : <Table rowKey="id" columns={columns} dataSource={current?.data?.items ?? []} loading={!current}
        scroll={{ x: 780 }} locale={{ emptyText: '暂无消息记录' }} pagination={{
          current: query.page,
          pageSize: query.pageSize,
          total: current?.data?.total ?? 0,
          showSizeChanger: true,
          showTotal: total => `共 ${total} 条`,
          pageSizeOptions: [20, 50, 100],
          onChange: (page, pageSize) => setQuery(prev => ({ ...prev, page, pageSize })),
        }} />}
    <Drawer title="消息详情" size={560} open={!!detailId} onClose={() => setDetailId(undefined)}>
      {detailId && <RecordDetail key={detailId} id={detailId} />}
    </Drawer>
  </section>
}
