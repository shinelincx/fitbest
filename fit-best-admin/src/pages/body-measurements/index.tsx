import { useEffect, useState } from 'react'
import { Alert, Button, Descriptions, Drawer, Form, Input, Table, Tag } from 'antd'
import type { TableColumnsType } from 'antd'
import http from '@/api/http'

type Summary = {
  id: string
  receivedAt: string
  measuredAt: string | null
  resultType: 'composition' | 'weight_only' | 'failed' | null
  weightKg: number | null
  fatPercentage: number | null
  heartRate: number | null
}

type RecordRow = {
  summary: Summary
  userId: string | null
  deviceSn: string
  infoId: string
  deletedAt: string | null
}

type Page = { items: RecordRow[]; total: number }
type Report = {
  record: RecordRow
  cmUid: string | null
  report: {
    sex: number | null
    age: number | null
    heightCm: number | null
    groups: { label: string; metrics: { key: string; label: string; unit: string; value: number }[] }[]
  }
  deviceData: string | null
}

type Filters = { userId?: string; deviceSn?: string; infoId?: string }
const api = '/admin/body-measurements'
const resultLabel = { composition: '身体成分', weight_only: '仅称重', failed: '测量未完成' }
const time = (value: string) => new Date(value).toLocaleString()
const metric = (value: number | null, unit: string) => value == null ? '—' : `${value} ${unit}`

function MeasurementDetail({ id }: { id: string }) {
  const [data, setData] = useState<Report>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    http.get<Report>(`${api}/${id}`, { signal: controller.signal }).then(value => {
      if (!controller.signal.aborted) setData(value)
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true)
    })
    return () => controller.abort()
  }, [id, attempt])

  if (failed) return <Alert type="error" title="体测详情加载失败" action={<Button onClick={() => {
    setFailed(false)
    setAttempt(value => value + 1)
  }}>重试</Button>} />
  if (!data) return <p role="status">正在加载体测详情…</p>

  const { record, report } = data
  const { summary } = record
  return <div style={{ display: 'grid', gap: 20, overflowWrap: 'anywhere' }}>
    <Descriptions size="small" column={1} items={[
      { key: 'state', label: '归档状态', children: record.deletedAt ? <Tag>已删除</Tag> : <Tag color="green">已入库</Tag> },
      { key: 'user', label: '用户 ID', children: record.userId ?? '—' },
      { key: 'device', label: '设备 SN', children: record.deviceSn },
      { key: 'info', label: '设备记录 ID', children: record.infoId },
      { key: 'uid', label: '设备成员 UID', children: data.cmUid ?? '—' },
      { key: 'measured', label: '测量时间', children: summary.measuredAt ? time(summary.measuredAt) : '—' },
      { key: 'received', label: summary.resultType ? '入库时间' : '防重标记创建时间', children: time(summary.receivedAt) },
      ...(record.deletedAt ? [{ key: 'deleted', label: '删除时间', children: time(record.deletedAt) }] : []),
      { key: 'type', label: '测量结果', children: summary.resultType ? resultLabel[summary.resultType] : '—' },
      ...(!record.deletedAt ? [
        { key: 'weight', label: '体重', children: metric(summary.weightKg, 'kg') },
        { key: 'height', label: '测量时身高', children: metric(report.heightCm, 'cm') },
        { key: 'age', label: '测量时年龄', children: report.age == null || report.age < 0 ? '—' : metric(report.age, '岁') },
        { key: 'sex', label: '测量时性别', children: report.sex === 0 ? '女' : report.sex === 1 ? '男' : '—' },
        ...(summary.heartRate == null ? [{ key: 'heart', label: '心率', children: '未测得' }] : []),
      ] : []),
    ]} />
    {report.groups.map(group => <Descriptions key={group.label} title={group.label} size="small"
      column={{ xs: 1, sm: 2 }} items={group.metrics.map(entry => ({
        key: entry.key, label: entry.label, children: metric(entry.value, entry.unit),
      }))} />)}
    {!record.deletedAt && data.deviceData && <details>
      <summary>查看设备上报数据</summary>
      <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{data.deviceData}</pre>
    </details>}
  </div>
}

export default function BodyMeasurements() {
  const [form] = Form.useForm<Filters>()
  const [query, setQuery] = useState({ filters: {} as Filters, page: 1, pageSize: 20 })
  const [state, setState] = useState<{ query: typeof query; data?: Page; failed?: boolean }>()
  const [detailId, setDetailId] = useState<string>()
  const current = state?.query === query ? state : undefined

  useEffect(() => {
    const controller = new AbortController()
    http.get<Page>(api, {
      params: { ...query.filters, page: query.page, pageSize: query.pageSize },
      signal: controller.signal,
    }).then(data => {
      if (!controller.signal.aborted) setState({ query, data })
    }).catch(() => {
      if (!controller.signal.aborted) setState({ query, failed: true })
    })
    return () => controller.abort()
  }, [query])

  const columns: TableColumnsType<RecordRow> = [
    { title: '测量时间', width: 170, render: (_, row) => row.summary.measuredAt
      ? time(row.summary.measuredAt)
      : row.summary.resultType ? <>{time(row.summary.receivedAt)}<br />上传时间</> : '—' },
    { title: '设备 SN / 记录 ID', width: 260, render: (_, row) => <div style={{ overflowWrap: 'anywhere' }}>
      {row.deviceSn}<br /><span>{row.infoId}</span>
    </div> },
    { title: '用户 ID', width: 240, dataIndex: 'userId', responsive: ['lg'],
      render: (userId: string | null) => <span style={{ overflowWrap: 'anywhere' }}>{userId ?? '—'}</span> },
    { title: '结果', width: 130, render: (_, row) => <>
      <Tag color={row.deletedAt ? 'default' : 'green'}>{row.deletedAt ? '已删除' : '已入库'}</Tag>
      {row.summary.resultType && <div>{resultLabel[row.summary.resultType]}</div>}
    </> },
    { title: '体重', width: 100, responsive: ['md'], render: (_, row) => metric(row.summary.weightKg, 'kg') },
    { title: '体脂率', width: 100, responsive: ['md'], render: (_, row) => metric(row.summary.fatPercentage, '%') },
    { title: '操作', width: 80, fixed: 'right', render: (_, row) => <Button type="link"
      aria-label={`查看体测详情 ${row.infoId}`} onClick={() => setDetailId(row.summary.id)}>详情</Button> },
  ]

  return <section className="admin-list-panel" aria-label="体测记录">
    <Form form={form} layout="inline" className="admin-filters" aria-label="体测记录筛选" onFinish={values => {
      setQuery(prev => ({
        ...prev, page: 1, filters: {
          userId: values.userId?.trim() || undefined,
          deviceSn: values.deviceSn?.trim() || undefined,
          infoId: values.infoId?.trim() || undefined,
        },
      }))
    }}>
      <Form.Item name="userId" label="用户 ID" rules={[{
        pattern: /^\s*[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\s*$/i, message: '请输入有效的用户 ID',
      }]}>
        <Input allowClear maxLength={40} />
      </Form.Item>
      <Form.Item name="deviceSn" label="设备 SN"><Input allowClear maxLength={100} /></Form.Item>
      <Form.Item name="infoId" label="设备记录 ID"><Input allowClear maxLength={120} /></Form.Item>
      <div className="admin-filter-actions">
        <Button htmlType="submit" type="primary">查询</Button>
        <Button onClick={() => {
          form.resetFields()
          setQuery(prev => ({ ...prev, filters: {}, page: 1 }))
        }}>重置</Button>
      </div>
    </Form>
    {current?.failed ? <Alert type="error" title="体测记录加载失败"
      action={<Button onClick={() => setQuery(prev => ({ ...prev }))}>重试</Button>} /> :
      <Table rowKey={row => row.summary.id} columns={columns} dataSource={current?.data?.items ?? []}
        loading={!current} scroll={{ x: 650 }} locale={{ emptyText: '暂无体测记录' }}
        pagination={{
          current: query.page,
          pageSize: query.pageSize,
          total: current?.data?.total ?? 0,
          showSizeChanger: true,
          pageSizeOptions: [20, 50, 100],
          onChange: (page, pageSize) => setQuery(prev => ({ ...prev, page, pageSize })),
        }} />}
    <Drawer title="体测详情" size={620} open={!!detailId} onClose={() => setDetailId(undefined)}>
      {detailId && <MeasurementDetail key={detailId} id={detailId} />}
    </Drawer>
  </section>
}
