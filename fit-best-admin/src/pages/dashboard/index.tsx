import { useEffect, useState } from 'react'
import { Alert, Button, Card, Empty, Segmented, Spin, Statistic, Table, Tag } from 'antd'
import { AppstoreOutlined, CalendarOutlined, RightOutlined, RiseOutlined, ThunderboltOutlined, UserOutlined } from '@ant-design/icons'
import ReactECharts from 'echarts-for-react'
import { Link } from 'react-router-dom'
import dayjs from 'dayjs'
import http from '@/api/http'
import { adminApi, type AdminOverview, type AdminSessionRow } from '@/api/admin'
import { useBrand } from '@/hooks/useBrand'
import { useMachineTypes } from '@/hooks/useMachineTypes'
import { useAdminStore } from '@/store/admin'
import { canAccessFeedback, canAccessWebsite } from '@/utils/adminPermissions'

function formatDuration(seconds: number | null) {
  if (seconds == null) return '—'
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds % 3600 / 60)
  return hours ? `${hours} 小时 ${minutes} 分` : `${minutes} 分 ${seconds % 60} 秒`
}

export default function Dashboard() {
  const { labels } = useMachineTypes()
  const { app } = useBrand()
  const admin = useAdminStore(state => state.admin)
  const showFeedback = canAccessFeedback(admin)
  const feedbackAccount = showFeedback ? admin?.id : undefined
  const [days, setDays] = useState<7 | 30>(7)
  const [overviewResult, setOverviewResult] = useState<{ app?: string; attempt: number; data?: AdminOverview; failed?: boolean }>()
  const [recentResult, setRecentResult] = useState<{ attempt: number; data?: AdminSessionRow[]; failed?: boolean }>()
  const [feedbackCount, setFeedbackCount] = useState<{ account: string; total: number }>()
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const request = new AbortController()
    adminApi.overview(app, request.signal)
      .then(data => { if (!request.signal.aborted) setOverviewResult({ app, attempt, data }) })
      .catch(() => { if (!request.signal.aborted) setOverviewResult({ app, attempt, failed: true }) })
    return () => request.abort()
  }, [app, attempt])

  useEffect(() => {
    const request = new AbortController()
    adminApi.sessions({ page: 1, pageSize: 5 }, request.signal)
      .then(value => { if (!request.signal.aborted) setRecentResult({ attempt, data: value.items }) })
      .catch(() => { if (!request.signal.aborted) setRecentResult({ attempt, failed: true }) })
    return () => request.abort()
  }, [attempt])

  useEffect(() => {
    if (!feedbackAccount) return
    const request = new AbortController()
    http.get<{ total: number }>('/admin/feedback', { params: { status: 'pending', page: 1, size: 1 }, signal: request.signal })
      .then(value => { if (!request.signal.aborted) setFeedbackCount({ account: feedbackAccount, total: value.total }) })
      .catch(() => {})
    return () => request.abort()
  }, [feedbackAccount])

  const retry = () => setAttempt(value => value + 1)
  const overviewState = overviewResult?.app === app && overviewResult?.attempt === attempt ? overviewResult : undefined
  const recentState = recentResult?.attempt === attempt ? recentResult : undefined
  const pending = feedbackCount?.account === feedbackAccount ? feedbackCount?.total : undefined
  if (overviewState?.failed) return <Alert showIcon type="error" title="概览加载失败" action={<Button onClick={retry}>重试</Button>} />
  const overview = overviewState?.data
  if (!overview) return <Spin aria-label="加载概览" />

  const current = overview.sessionTrend?.slice(-days) ?? []
  const previous = overview.sessionTrend?.slice(-days * 2, -days) ?? []
  const lineOption = {
    animation: false,
    aria: { enabled: true },
    tooltip: { trigger: 'axis' },
    legend: { top: 0, left: 0, itemWidth: 14 },
    grid: { top: 48, right: 16, bottom: 28, left: 42 },
    xAxis: { type: 'category', boundaryGap: false, data: current.map(day => day.date.slice(5)) },
    yAxis: { type: 'value', minInterval: 1, name: '场', nameGap: 12, nameTextStyle: { color: '#595959' }, splitLine: { lineStyle: { color: '#e9e9ee' } } },
    series: [
      { name: '本期训练', type: 'line', data: current.map(day => day.sessions), showSymbol: false, lineStyle: { width: 3 },
        itemStyle: { color: '#d51b0e' }, areaStyle: { color: '#f018081a' } },
      { name: '上期训练', type: 'line', data: previous.map(day => day.sessions), showSymbol: false,
        itemStyle: { color: '#717580' }, lineStyle: { type: 'dashed' } },
    ],
  }
  const pieOption = {
    animation: false,
    aria: { enabled: true },
    tooltip: { trigger: 'item', formatter: '{b}: {c} 场 ({d}%)' },
    legend: { bottom: 0 },
    color: ['#d51b0e', '#2862ad', '#6c42a5', '#ac651e', '#397d63'],
    series: [{ type: 'pie', radius: ['36%', '64%'], center: ['50%', '42%'], label: { show: false },
      data: overview.byType.map(item => ({ name: labels[item.type] || item.type, value: item.sessions })) }],
  }
  const metrics = [
    { title: '活跃用户', value: overview.users, unit: '人', icon: <UserOutlined />, color: '#2862ad' },
    { title: '今日器械训练', value: overview.sessionsToday, unit: '场', icon: <ThunderboltOutlined />, color: '#d51b0e' },
    { title: '本周器械训练', value: overview.sessionsThisWeek, unit: '场', icon: <RiseOutlined />, color: '#6c42a5' },
    { title: '活跃器械', value: overview.activeMachines, unit: '台', icon: <AppstoreOutlined />, color: '#9e4b13' },
  ]

  return <div className="admin-overview">
    <div className="admin-overview-period">
      {current.length > 0 && <span><CalendarOutlined aria-hidden="true" /> {current[0].date} — {current.at(-1)?.date}</span>}
      <Segmented<7 | 30> aria-label="统计周期" value={days} onChange={setDays} options={[
        { label: '近 7 天', value: 7 }, { label: '近 30 天', value: 30 },
      ]} />
    </div>

    <section className="admin-kpi-grid" aria-label="核心指标">
      {metrics.map(({ title, value, unit, icon, color }) => <Card className="admin-kpi" key={title}>
        <Statistic title={title} value={value} suffix={unit} />
        <span className="admin-kpi-icon" aria-hidden="true" style={{ color, backgroundColor: `${color}16` }}>{icon}</span>
      </Card>)}
    </section>

    <div className="admin-overview-grid">
      <Card title={<h2 className="admin-panel-title">训练趋势</h2>} extra={app && <Tag>器械训练 · 全品牌</Tag>}>
        {current.length ? <>
          <ReactECharts option={lineOption} style={{ height: 210 }} />
          <details className="admin-chart-data">
            <summary>查看数据</summary>
            <table aria-label="器械训练趋势（场）">
              <thead><tr><th scope="col">日期</th><th scope="col">本期（场）</th><th scope="col">上期（场）</th></tr></thead>
              <tbody>{current.map((day, index) => <tr key={day.date}><th scope="row">{day.date}</th><td>{day.sessions}</td><td>{previous[index]?.sessions ?? '—'}</td></tr>)}</tbody>
            </table>
          </details>
        </> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无训练趋势" />}
      </Card>
      <Card title={<h2 className="admin-panel-title">运营待办</h2>}>
        <ul className="admin-tasks">
          {showFeedback && <li><Link to="/feedback?status=pending"><span>待处理反馈</span>
            <span>{pending != null && <Tag color={pending ? 'error' : 'default'}>{pending}</Tag>}<RightOutlined aria-hidden="true" /></span>
          </Link></li>}
          <li><Link to="/users"><span>浏览用户账号</span><span><RightOutlined aria-hidden="true" /></span></Link></li>
          {canAccessWebsite(admin) && <li><Link to="/system/website"><span>官网首页草稿</span><span><RightOutlined aria-hidden="true" /></span></Link></li>}
        </ul>
      </Card>
    </div>

    <Card className="admin-recent-card" title={<h2 className="admin-panel-title">近期训练记录</h2>} extra={<Link to="/sessions">查看全部</Link>}>
      {recentState?.failed ? <Alert type="error" showIcon title="训练记录加载失败" action={<Button onClick={retry}>重试</Button>} />
        : <Table<AdminSessionRow> rowKey="id" size="small" loading={!recentState} pagination={false} scroll={{ x: 580 }}
          locale={{ emptyText: '暂无训练记录' }} dataSource={recentState?.data} columns={[
            { title: '训练用户', dataIndex: 'userNickname', render: (_, row) =>
              row.userId ? <Link to={`/users/${row.userId}`}>{row.userNickname || '未设置昵称'}</Link> : row.userNickname || '—' },
            { title: '器械', dataIndex: 'machineType', render: (type, row) =>
              [labels[type] || type, row.machineSerialNo || row.machineModel].filter(Boolean).join(' · ') },
            { title: '时长', dataIndex: 'durationSec', align: 'right', render: formatDuration },
            { title: '开始时间', dataIndex: 'startedAt', render: value => dayjs(value).format('YYYY-MM-DD HH:mm') },
          ]} />}
    </Card>

    <div className="admin-overview-grid">
      <Card title={<h2 className="admin-panel-title">本周器械类型分布</h2>}>
        {overview.byType.length ? <ReactECharts option={pieOption} style={{ height: 190 }} />
          : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="本周暂无训练数据" />}
      </Card>
      <Card title={<h2 className="admin-panel-title">运营统计</h2>}>
        <div className="admin-overview-totals">
          <Statistic title="门店数量" value={overview.gyms} suffix="家" />
          {overview.trainingRecordsTotal != null && <>
            <Statistic title="累计训练场次" value={overview.trainingRecordsTotal} suffix="场" />
            <Statistic title="累计时长" value={formatDuration(overview.trainingTotalSec)} />
            <Statistic title="累计跑量" value={overview.trainingTotalDistanceM == null ? '—' : (overview.trainingTotalDistanceM / 1000).toFixed(1)} suffix={overview.trainingTotalDistanceM != null ? 'km' : ''} />
          </>}
        </div>
      </Card>
    </div>
  </div>
}
