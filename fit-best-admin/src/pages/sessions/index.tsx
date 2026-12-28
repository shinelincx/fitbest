import { useEffect, useState } from 'react'
import { useMachineTypes } from '@/hooks/useMachineTypes'
import { Button, Checkbox, DatePicker, Form, Input, Select, Table, Tag, Typography, message } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { DownloadOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons'
import dayjs, { Dayjs } from 'dayjs'
import { adminApi, type SportTypes, type AdminSessionRow as SessionRow } from '@/api/admin'
import { exportCsvPages } from '@/utils/exportCsv'

const { Text } = Typography
const { RangePicker } = DatePicker
const SOURCE_LABELS: Record<string, string> = { ble: '蓝牙', sim: '模拟器', manual: '手动' }
const PLATFORM_LABELS: Record<string, string> = { h5: 'H5', android: 'Android', ios: 'iOS', console: 'A1 仪表' }

interface Filters {
  sportTypeCode?: number
  gymId?: string
  machineId?: string
  userId?: string
  a1Acceptance?: boolean
  range?: [Dayjs, Dayjs]
}

export default function Sessions() {
  const { labels: machineTypeLabels } = useMachineTypes()
  const [sports, setSports] = useState<SportTypes>({ items: [], targetTypes: [] })
  const sportLabel = (row: SessionRow) => sports.items.find(s => s.sportTypeCode === row.sportTypeCode)?.label ?? '未分类'
  const goalLabel = (row: SessionRow) => {
    const goal = sports.targetTypes.find(t => t.targetType === row.targetType)
    return goal ? `${goal.label} ${row.targetValue} ${goal.unit}` : ''
  }
  const [loading, setLoading] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [form] = Form.useForm<Filters>()
  const [data, setData] = useState<SessionRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [applied, setApplied] = useState<Filters>({ range: [dayjs().subtract(7, 'day'), dayjs()] })

  const paramsOf = (filters: Filters) => {
    const params: Record<string, string | number | boolean> = {}
    if (filters.sportTypeCode) params.sportTypeCode = filters.sportTypeCode
    if (filters.gymId) params.gymId = filters.gymId
    if (filters.machineId) params.machineId = filters.machineId
    if (filters.userId?.trim()) params.userId = filters.userId.trim()
    if (filters.a1Acceptance) params.a1Acceptance = true
    if (filters.range && filters.range.length === 2) {
      params.from = filters.range[0].startOf('day').toISOString()
      params.to = filters.range[1].endOf('day').toISOString()
    }
    return params
  }

  const fetchList = async (filters: Filters, nextPage = 1, nextSize = pageSize) => {
    setLoading(true)
    try {
      const res = await adminApi.sessions({ ...paramsOf(filters), page: nextPage, pageSize: nextSize })
      if (res.sportTypes) setSports(res.sportTypes)
      setData(res.items)
      setTotal(res.total)
      setPage(res.page)
      setPageSize(res.pageSize)
      setApplied(filters)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    const initial: Filters = { range: [dayjs().subtract(7, 'day'), dayjs()] }
    fetchList(initial)
    form.setFieldsValue(initial)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleExport = async () => {
    setExporting(true)
    try {
      const acceptance = applied.a1Acceptance
      await exportCsvPages(
        message,
        '训练记录',
        ['用户', '器械类型', '器械型号', '序列号', '运动方式', '训练目标', acceptance ? '时长(秒)' : '时长(分钟)', acceptance ? '距离(m)' : '距离(km)', '千卡', '平均心率', '采集方式', '客户端来源', '开始时间'],
        (page, pageSize) => adminApi.sessions({ ...paramsOf(applied), page, pageSize }),
        (row) => [
          row.userNickname,
          machineTypeLabels[row.machineType] || row.machineType,
          row.machineModel,
          row.machineSerialNo,
          sportLabel(row),
          goalLabel(row),
          acceptance ? row.durationSec : Math.round(row.durationSec / 60),
          acceptance ? row.distanceM : (row.distanceM / 1000).toFixed(2),
          row.calories,
          row.avgHr,
          row.a1Acceptance ? 'A1 模拟验收' : SOURCE_LABELS[row.source] ?? row.source,
          PLATFORM_LABELS[row.clientPlatform ?? ''] ?? '未知',
          dayjs(row.startedAt).format('YYYY-MM-DD HH:mm'),
        ],
      )
    } finally {
      setExporting(false)
    }
  }

  const columns: ColumnsType<SessionRow> = [
    { title: '运动方式', key: 'sport', width: 110, render: (_, row) => sportLabel(row) },
    { title: '训练目标', key: 'goal', width: 150, render: (_, row) => goalLabel(row) || '—' },
    {
      title: '用户',
      dataIndex: 'userNickname',
      key: 'userNickname',
      width: 120,
      render: (nickname: string) => <Text>{nickname || '—'}</Text>,
    },
    {
      title: '器械',
      key: 'machine',
      width: 200,
      render: (_, r) => (
        <div>
          <div>
            <Tag color="blue" style={{ margin: 0 }}>
              {machineTypeLabels[r.machineType] || r.machineType}
            </Tag>
            <span style={{ marginLeft: 6, fontSize: 13 }}>{r.machineModel}</span>
          </div>
          {r.machineSerialNo && <Text type="secondary">{r.machineSerialNo}</Text>}
        </div>
      ),
    },
    {
      title: '时长',
      dataIndex: 'durationSec',
      key: 'durationSec',
      width: 100,
      render: (seconds: number, row) => row.a1Acceptance ? seconds + ' 秒' : Math.round(seconds / 60) + ' 分钟',
    },
    {
      title: '距离',
      dataIndex: 'distanceM',
      key: 'distanceM',
      width: 120,
      render: (meters: number, row) => row.a1Acceptance ? meters + ' m' : (meters / 1000).toFixed(2) + ' km',
    },
    { title: '千卡', dataIndex: 'calories', key: 'calories', width: 80 },
    {
      title: '心率',
      dataIndex: 'avgHr',
      key: 'avgHr',
      width: 80,
      render: (v: number | null) => (v ? `${v} bpm` : '-'),
    },
    {
      title: '频率/功率',
      key: 'cadence',
      width: 120,
      render: (_, r) => (
        <Text style={{ fontSize: 13 }}>
          {r.cadence ? `${r.cadence} 次/分` : r.power ? `${r.power} W` : '-'}
        </Text>
      ),
    },
    {
      title: '采集方式',
      dataIndex: 'source',
      key: 'source',
      width: 92,
      render: (s: string, row) => (
        <Tag color={s === 'ble' ? 'green' : s === 'sim' ? 'orange' : 'default'}>
          {row.a1Acceptance ? 'A1 模拟验收' : SOURCE_LABELS[s] ?? s}
        </Tag>
      ),
    },
    {
      title: '客户端来源',
      dataIndex: 'clientPlatform',
      key: 'clientPlatform',
      width: 110,
      render: (platform: SessionRow['clientPlatform']) => PLATFORM_LABELS[platform ?? ''] ?? '未知',
    },
    {
      title: '开始时间',
      dataIndex: 'startedAt',
      key: 'startedAt',
      width: 170,
      render: (t: string) => <Text type="secondary">{dayjs(t).format('YYYY-MM-DD HH:mm')}</Text>,
    },
  ]

  return (
    <div>
      <Form
        form={form}
        layout="inline"
        className="admin-filters"
        onFinish={(values) => fetchList(values)}
      >
        <Form.Item name="sportTypeCode" label="运动方式">
          <Select allowClear placeholder="全部" style={{ width: 130 }}
            options={sports.items.map(s => ({ value: s.sportTypeCode, label: s.label }))} />
        </Form.Item>
        <Form.Item name="gymId" label="门店 ID">
          <Input placeholder="门店 ID" style={{ width: 180 }} allowClear />
        </Form.Item>
        <Form.Item name="machineId" label="器械 ID">
          <Input placeholder="器械 ID" style={{ width: 180 }} allowClear />
        </Form.Item>
        <Form.Item name="userId" label="用户 ID">
          <Input placeholder="用户 ID" style={{ width: 180 }} allowClear />
        </Form.Item>
        <Form.Item name="a1Acceptance" valuePropName="checked">
          <Checkbox>仅 A1 模拟验收</Checkbox>
        </Form.Item>
        <Form.Item name="range" label="时间范围">
          <RangePicker />
        </Form.Item>
        <Form.Item>
          <Button type="primary" htmlType="submit" icon={<SearchOutlined />}>
            查询
          </Button>
          <Button
            icon={<ReloadOutlined />}
            style={{ marginLeft: 8 }}
            onClick={() => {
              const v: Filters = { range: [dayjs().subtract(7, 'day'), dayjs()], a1Acceptance: false }
              form.resetFields()
              form.setFieldsValue(v)
              fetchList(v)
            }}
          >
            重置
          </Button>
          <Button icon={<DownloadOutlined />} loading={exporting} style={{ marginLeft: 8 }} onClick={handleExport}>
            导出筛选结果
          </Button>
        </Form.Item>
      </Form>

      <Table<SessionRow>
        rowKey="id"
        columns={columns}
        dataSource={data}
        loading={loading}
        scroll={{ x: 1470 }}
        pagination={{
          current: page,
          pageSize,
          total,
          showSizeChanger: true,
          showTotal: (value) => `共 ${value} 条`,
          onChange: (nextPage, nextSize) => fetchList(applied, nextPage, nextSize),
        }}
        style={{ background: '#fff', borderRadius: 12, overflow: 'hidden' }}
      />
    </div>
  )
}
