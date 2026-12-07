import { useEffect, useState } from 'react'
import { Alert, Avatar, Button, Empty, Input, Pagination, Select, Space, Spin, Table, Tabs, Tag, Typography, message } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { DownloadOutlined, SearchOutlined } from '@ant-design/icons'
import { Link, useSearchParams } from 'react-router-dom'
import { adminApi, type AdminUserRow } from '@/api/admin'
import { exportCsvPages } from '@/utils/exportCsv'
import { identityLabel } from './identityLabel'
import { useAdminStore } from '@/store/admin'
import { canViewBodyAndFitness } from '@/utils/adminPermissions'
import BodyAndFitness from './BodyAndFitness'
import { brandOptions, readBrandFilter, type BrandFilter } from '@/utils/brand'

const { Text } = Typography

export default function Users() {
  const allowed = useAdminStore(s => canViewBodyAndFitness(s.admin))
  const [params, setParams] = useSearchParams()
  if (!allowed) return <AccountList />
  const view = params.get('view') === 'body-and-fitness' ? 'body-and-fitness' : 'accounts'
  return <Tabs activeKey={view} destroyOnHidden items={[
    { key: 'accounts', label: '账号列表', children: <AccountList /> },
    { key: 'body-and-fitness', label: '身体与健身资料', children: <BodyAndFitness /> },
  ]} onChange={key => {
    const next = new URLSearchParams(params)
    if (key === 'accounts') next.delete('view')
    else next.set('view', key)
    setParams(next)
  }} />
}

function AccountList() {
  const [params, setParams] = useSearchParams()
  const appliedBrand = readBrandFilter(params.get('brand'))
  const app = appliedBrand === 'all' ? undefined : appliedBrand
  const [brand, setBrand] = useState(appliedBrand)
  const appliedKeyword = params.get('q') || ''
  const [keyword, setKeyword] = useState(appliedKeyword)
  const page = Math.max(1, Number(params.get('page')) || 1)
  const pageSize = Number(params.get('size')) || 20
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState(false)
  const [total, setTotal] = useState(0)
  const [data, setData] = useState<AdminUserRow[]>([])
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const detailLink = (id: string) => ({ pathname: '/users/' + id, search: params.toString() })

  function search(nextPage: number, size: number, term: string, filter: BrandFilter = appliedBrand) {
    const query = new URLSearchParams({ page: String(nextPage), size: String(size), brand: filter })
    if (term.trim()) query.set('q', term.trim())
    setParams(query)
  }

  useEffect(() => { setKeyword(appliedKeyword) }, [appliedKeyword])
  useEffect(() => { setBrand(appliedBrand) }, [appliedBrand])
  useEffect(() => {
    let current = true
    setLoading(true)
    setFailed(false)
    adminApi.users(appliedKeyword || undefined, app, page, pageSize)
      .then(res => { if (current) { setData(res.items); setTotal(res.total) } })
      .catch(() => { if (current) { setData([]); setTotal(0); setFailed(true) } })
      .finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [appliedKeyword, app, page, pageSize, attempt])

  const handleExport = async () => {
    setExporting(true)
    try {
      await exportCsvPages(
        message,
        '用户列表',
        ['用户 ID', '昵称', '状态', '绑定方式', '每周训练次数', '每周训练分钟', '注册时间'],
        (page, pageSize) => adminApi.users(appliedKeyword || undefined, app, page, pageSize),
        (user) => [
          user.id,
          user.nickname,
          user.status === 'active' ? '正常' : user.status,
          user.identities.map((it) => `${it.type}:${it.identifier}`).join(' / '),
          user.goals.weeklySessions,
          user.goals.weeklyMinutes,
          new Date(user.createdAt).toLocaleString('zh-CN'),
        ],
      )
    } finally {
      setExporting(false)
    }
  }

  const columns: ColumnsType<AdminUserRow> = [
    {
      title: '用户',
      dataIndex: 'nickname',
      key: 'nickname',
      render: (name: string, row) => <Space>
        <Avatar src={row.avatar}>{name?.[0]}</Avatar>
        <Link to={detailLink(row.id)}>{name || '未设置昵称'}</Link>
      </Space>,
    },
    {
      title: '绑定账号',
      render: (_, row) => row.identities.length ? <Space orientation="vertical" size={0}>
        {row.identities.map(it => <span key={it.type + it.identifier}>{identityLabel(it.type)} · {it.identifier}</span>)}
      </Space> : '暂无绑定',
    },
    {
      title: '注册时间',
      dataIndex: 'createdAt',
      key: 'createdAt',
      render: (text: string) => <Text type="secondary">{new Date(text).toLocaleString('zh-CN')}</Text>,
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 90,
      render: (status: string) => (
        <Tag color={status === 'active' ? 'success' : 'default'}>{status === 'active' ? '正常' : status}</Tag>
      ),
    },
    { title: '操作', key: 'detail', render: (_, row) => <Link to={detailLink(row.id)}>查看明细</Link> },
  ]

  const reset = () => { setKeyword(''); setBrand('all'); search(1, pageSize, '', 'all') }
  const pagination = {
    current: page,
    pageSize,
    total,
    showSizeChanger: true,
    onChange: (nextPage: number, nextSize: number) => search(nextSize === pageSize ? nextPage : 1, nextSize, appliedKeyword),
  }
  const empty = <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={appliedKeyword || app ? '未找到符合条件的用户' : '暂无用户'}>
    {(appliedKeyword || app) && <Button onClick={reset}>重置筛选</Button>}
  </Empty>

  return (
    <div className="admin-list-panel">
      <form className="admin-filters" aria-label="用户筛选" onSubmit={event => {
        event.preventDefault()
        search(1, pageSize, keyword, brand)
      }}>
        <div className="admin-filter-field admin-user-keyword">
          <label htmlFor="admin-users-keyword">关键词</label>
          <Input
            id="admin-users-keyword"
            aria-label="搜索训练用户"
            allowClear
            onClear={() => search(1, pageSize, '')}
            prefix={<SearchOutlined aria-hidden="true" />}
            placeholder="搜索昵称 / 手机号 / 邮箱"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
          />
        </div>
        <div className="admin-filter-field">
          <label htmlFor="admin-users-brand">品牌</label>
          <Select<BrandFilter> id="admin-users-brand" value={brand} onChange={setBrand}
            options={brandOptions} style={{ width: 130 }} />
        </div>
        <div className="admin-filter-actions">
          <Button type="primary" htmlType="submit">查询</Button>
          <Button onClick={reset}>重置</Button>
          <Button icon={<DownloadOutlined aria-hidden="true" />} loading={exporting} onClick={handleExport}>
            导出筛选结果
          </Button>
        </div>
        {!loading && !failed && <output className="admin-filter-count">共 {total} 位用户</output>}
      </form>

      {failed ? <div className="admin-list-state"><Alert type="error" showIcon title="用户列表加载失败"
        action={<Button onClick={() => setAttempt(value => value + 1)}>重试</Button>} /></div> : <>
        <div className="admin-user-list-desktop" role="region" aria-label="用户列表">
          <Table<AdminUserRow> rowKey="id" scroll={{ x: 760 }} columns={columns} dataSource={data}
            loading={loading} pagination={pagination} locale={{ emptyText: empty }} />
        </div>
        <div className="admin-user-list-mobile">
          {loading ? <div className="admin-list-state"><Spin aria-label="加载用户列表" /></div> : data.length ? <>
            <ul className="admin-user-cards" aria-label="用户列表">
              {data.map(row => <li key={row.id}>
                <Space><Avatar src={row.avatar}>{row.nickname?.[0]}</Avatar><strong>{row.nickname || '未设置昵称'}</strong></Space>
                <Tag color={row.status === 'active' ? 'success' : 'default'}>{row.status === 'active' ? '正常' : row.status}</Tag>
                <Text type="secondary">{new Date(row.createdAt).toLocaleString('zh-CN')}</Text>
                <Link to={detailLink(row.id)}>查看明细<span className="admin-sr-only"> · {row.nickname || '未设置昵称'}</span></Link>
              </li>)}
            </ul>
            <Pagination {...pagination} responsive />
          </> : empty}
        </div>
      </>}
    </div>
  )
}
