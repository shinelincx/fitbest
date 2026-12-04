import { useEffect, useState } from 'react'
import { Alert, Button, Input, Space, Table } from 'antd'
import http from '@/api/http'

type MemberSummary = {
  id: string
  name: string
  gym: string
  heightCm: number | null
  weightKg: number | null
  fatPercentage: number | null
  muscleKg: number | null
}

const metrics = [
  ['heightCm', '身高（cm）'], ['weightKg', '体重（kg）'],
  ['fatPercentage', '体脂率（%）'], ['muscleKg', '肌肉量（kg）'],
] as const

export default function BodySummaries() {
  const [keyword, setKeyword] = useState('')
  const [offset, setOffset] = useState(0)
  const [rows, setRows] = useState<MemberSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const abort = new AbortController()
    setLoading(true)
    setRows([])
    setError('')
    void http.get<MemberSummary[]>('/admin/member-body-summaries', {
      params: { keyword, offset }, signal: abort.signal,
    }).then(result => {
      if (!abort.signal.aborted) setRows(result)
    }).catch((cause: Error) => {
      if (!abort.signal.aborted) setError(cause.message || '身体摘要读取失败')
    }).finally(() => {
      if (!abort.signal.aborted) setLoading(false)
    })
    return () => abort.abort()
  }, [keyword, offset, retry])

  return <Space orientation="vertical" style={{ display: 'flex' }}>
    <Input.Search aria-label="按会员姓名查询" placeholder="按会员姓名查询" allowClear maxLength={120}
      style={{ maxWidth: 380 }} onSearch={value => { setKeyword(value.trim()); setOffset(0); setRetry(n => n + 1) }} />
    {error && <Alert type="error" title={error} action={<Button onClick={() => setRetry(n => n + 1)}>重试</Button>} />}
    <Table<MemberSummary> rowKey="id" loading={loading} dataSource={rows} pagination={false} scroll={{ x: 680 }}
      locale={{ emptyText: '暂无会员身体摘要' }} columns={[
        { title: '会员姓名', dataIndex: 'name' }, { title: '建档门店', dataIndex: 'gym' },
        ...metrics.map(([key, title]) => ({ title, dataIndex: key, render: (value: number | null) => value ?? '—' })),
      ]} />
    <Space>
      <Button disabled={loading || offset === 0} onClick={() => setOffset(offset - 50)}>上一页</Button>
      <Button disabled={loading || rows.length < 50} onClick={() => setOffset(offset + 50)}>下一页</Button>
    </Space>
  </Space>
}
