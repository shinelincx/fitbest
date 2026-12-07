import { useEffect, useState } from 'react'
import { Alert, Button, Input, Space, Table } from 'antd'
import { isAxiosError } from 'axios'
import http from '@/api/http'
import { useAdminStore } from '@/store/admin'

type AccountFitness = {
  id: string
  nickname: string
  gender: string | null
  birthDate: string | null
  sportPreferences: string[]
  habitSessions: number | null
  habitMinutes: number | null
  heightCm: number | null
  weightKg: number | null
  fatPercentage: number | null
  muscleKg: number | null
}

const metrics = [
  ['heightCm', '身高（cm）'], ['weightKg', '体重（kg）'],
  ['fatPercentage', '体脂率（%）'], ['muscleKg', '肌肉量（kg）'],
] as const
const genders: Record<string, string> = { male: '男', female: '女', other: '保密' }

export default function BodyAndFitness() {
  const [keyword, setKeyword] = useState('')
  const [offset, setOffset] = useState(0)
  const [rows, setRows] = useState<AccountFitness[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const abort = new AbortController()
    setLoading(true)
    setRows([])
    setError('')
    void http.get<AccountFitness[]>('/admin/users/body-and-fitness', {
      params: { keyword, offset }, signal: abort.signal,
    }).then(result => {
      if (!abort.signal.aborted) setRows(result)
    }).catch((cause: unknown) => {
      if (abort.signal.aborted) return
      if (isAxiosError(cause) && cause.response?.status === 403) void useAdminStore.getState().fetchMe()
      setError('身体与健身资料读取失败')
    }).finally(() => {
      if (!abort.signal.aborted) setLoading(false)
    })
    return () => abort.abort()
  }, [keyword, offset, retry])

  return <Space orientation="vertical" style={{ display: 'flex' }}>
    <Input.Search aria-label="按账号昵称或用户 ID 查询" placeholder="搜索昵称或完整用户 ID" allowClear maxLength={120}
      style={{ maxWidth: 380 }} onSearch={value => { setKeyword(value.trim()); setOffset(0); setRetry(n => n + 1) }} />
    {error && <Alert type="error" title={error} action={<Button onClick={() => setRetry(n => n + 1)}>重试</Button>} />}
    <Table<AccountFitness> rowKey="id" loading={loading} dataSource={rows} pagination={false} scroll={{ x: 1180 }}
      locale={{ emptyText: '暂无符合条件的账号' }} columns={[
        { title: '账号', render: (_, row) => <div>{row.nickname || '未设置昵称'}<br /><small>{row.id}</small></div> },
        { title: '性别', dataIndex: 'gender', render: (value: string | null) => value ? genders[value] ?? '—' : '—' },
        { title: '生日', dataIndex: 'birthDate', render: (value: string | null) => value ?? '—' },
        ...metrics.map(([key, title]) => ({ title, dataIndex: key, render: (value: number | null) => value ?? '—' })),
        { title: '运动偏好', dataIndex: 'sportPreferences', render: (values: string[]) => values.join('、') || '—' },
        { title: '每周运动次数', dataIndex: 'habitSessions', render: (value: number | null) => value ?? '—' },
        { title: '每次运动时长（分钟）', dataIndex: 'habitMinutes', render: (value: number | null) => value ?? '—' },
      ]} />
    <Space>
      <Button disabled={loading || offset === 0} onClick={() => setOffset(offset - 50)}>上一页</Button>
      <Button disabled={loading || rows.length < 50} onClick={() => setOffset(offset + 50)}>下一页</Button>
    </Space>
  </Space>
}
