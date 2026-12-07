import { useEffect, useState } from 'react'
import { Alert, Button, Card, Select, Space, Statistic, Table } from 'antd'
import http from '@/api/http'
import { useAdminStore } from '@/store/admin'
import OperationDialog from './OperationDialog'
import MemberSelect from './MemberSelect'
import {
  benefitText,
  benefits,
  cardStates,
  changeStates,
  dateTime,
  entryKinds,
  operations,
  reviewStates,
  type Card as MemberCard,
  type Change,
  type Contact,
  type Dialog,
  type Entry,
  type Gym,
  type Product,
  type Review,
} from './types'

type Data =
  | { view: 'cards'; rows: MemberCard[] }
  | { view: 'products'; rows: Product[] }
  | { view: 'entry-price'; price: number | null }
  | { view: 'changes'; rows: Change[] }
  | { view: 'entries'; rows: Entry[] }
  | { view: 'contacts'; rows: Contact[] }
  | { view: 'reviews'; rows: Review[] }
type MembershipView = Data['view']

export default function Membership({ view = 'cards' }: { view?: MembershipView }) {
  const admin = useAdminStore((s) => s.admin)
  const manager = admin?.role === 'super' || admin?.role === 'org_admin'
  const [gyms, setGyms] = useState<Gym[]>([])
  const [gymId, setGymId] = useState('')
  const [gymRevision, setGymRevision] = useState(0)
  const [offset, setOffset] = useState(0)
  const [member, setMember] = useState<string>()
  const [revision, setRevision] = useState(0)
  const [data, setData] = useState<Data>()
  const [dialog, setDialog] = useState<Dialog>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const gym = gyms.find((row) => row.id === gymId)
  const path = '/admin/membership/gyms/' + gymId
  const gymPreference = 'fitbest-admin:membership-gym:' + admin?.id

  useEffect(() => {
    const ctl = new AbortController()
    setError('')
    void http
      .get<Gym[]>('/admin/door-access/gyms', { signal: ctl.signal })
      .then((rows) => {
        if (!ctl.signal.aborted) {
          let preferred = ''
          try { preferred = sessionStorage.getItem(gymPreference) ?? '' } catch { /* 浏览器存储不可用 */ }
          setGyms(rows)
          setGymId(previous => rows.find(row => row.id === (previous || preferred))?.id ?? rows[0]?.id ?? '')
        }
      })
      .catch(() => {
        if (!ctl.signal.aborted) setError('门店加载失败')
      })
    return () => ctl.abort()
  }, [gymPreference, gymRevision])

  useEffect(() => {
    if (!gymId) return
    const ctl = new AbortController()
    const config = { signal: ctl.signal, params: { offset } }
    setData(undefined)
    setError('')
    async function load(): Promise<Data> {
      switch (view) {
        case 'cards':
          return {
            view,
            rows: await http.get<MemberCard[]>(path + '/cards', { ...config, params: { offset, memberId: member } }),
          }
        case 'entries':
          return {
            view,
            rows: await http.get<Entry[]>(path + '/entries', { ...config, params: { offset, memberId: member } }),
          }
        case 'products':
          return { view, rows: await http.get<Product[]>(path + '/products', config) }
        case 'entry-price': {
          const { price } = await http.get<{ price: number | null }>(path + '/entry-price', config)
          return { view, price }
        }
        case 'changes':
          return { view, rows: await http.get<Change[]>(path + '/changes', config) }
        case 'contacts':
          return { view, rows: await http.get<Contact[]>(path + '/expiry-contacts', config) }
        case 'reviews':
          return {
            view,
            rows: await http.get<Review[]>('/admin/store-reservations/gyms/' + gymId + '/billing-reviews', config),
          }
      }
    }
    void load()
      .then((result) => {
        if (!ctl.signal.aborted) setData(result)
      })
      .catch(() => {
        if (!ctl.signal.aborted) setError('读取失败，请刷新重试')
      })
    return () => ctl.abort()
  }, [gymId, path, view, member, offset, revision])

  const canPage = data && data.view !== 'products' && data.view !== 'entry-price' && data.view !== 'reviews'

  function changeGym(id: string) {
    try { sessionStorage.setItem(gymPreference, id) } catch { /* 浏览器存储不可用 */ }
    setGymId(id)
    setOffset(0)
    setData(undefined)
    setMember(undefined)
    setNotice('')
    setDialog(undefined)
  }

  return (
    <div className="admin-overview" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
      <div className="admin-filters" style={{ marginBottom: 0 }}>
        <div className="admin-filter-field">
          <label htmlFor="membership-gym">经办门店</label>
          <Select
            id="membership-gym"
            style={{ width: 200 }}
            value={gymId || undefined}
            placeholder="选择门店"
            options={gyms.map(row => ({ value: row.id, label: row.name }))}
            onChange={changeGym}
          />
        </div>
        {gym && (view === 'cards' || view === 'entries') && (
          <div className="admin-filter-field">
            <label htmlFor="membership-member">会员</label>
            <div style={{ width: 240, minWidth: 0, maxWidth: '100%' }}>
              <MemberSelect
                key={gymId}
                id="membership-member"
                path={path}
                value={member}
                onChange={id => {
                  setMember(id)
                  setOffset(0)
                }}
              />
            </div>
          </div>
        )}
        <div className="admin-filter-actions">
          <Button onClick={() => {
            if (gymId) setRevision(n => n + 1)
            else setGymRevision(n => n + 1)
          }}>刷新</Button>
          {member && <Button onClick={() => {
            setMember(undefined)
            setOffset(0)
          }}>清除会员筛选</Button>}
          {gym && view === 'cards' && <Button type="primary" onClick={() => setDialog({ type: 'issue' })}>发卡</Button>}
          {gym && view === 'products' && manager && (
            <Button type="primary" onClick={() => setDialog({ type: 'product' })}>新建卡产品</Button>
          )}
        </div>
      </div>
      {error && <Alert type="error" title={error} />}
      {notice && <span role="status">{notice}</span>}
      {gym && (
        <>
          {!data && !error && <p role="status">加载中…</p>}
          {data?.view === 'cards' && (
            <Table<MemberCard>
              rowKey="id"
              pagination={false}
              scroll={{ x: 800 }}
              dataSource={data.rows}
              columns={[
                { title: '会员', dataIndex: 'member_name' },
                { title: '卡名', dataIndex: 'name' },
                { title: '发卡门店', dataIndex: 'gym_name' },
                { title: '有效期', render: (_, r) => r.starts_on + ' 至 ' + (r.ends_on ?? '长期') },
                {
                  title: '状态',
                  render: (_, r) =>
                    (cardStates[r.current_status] ?? cardStates[r.state]) + (r.pending_change ? ' · 变更中' : ''),
                },
                {
                  title: '可用权益',
                  render: (_, r) => (
                    <>
                      {r.benefits.map((b) => (
                        <div key={b.id}>
                          {benefitText(b.kind, b.available)}
                          {b.held > 0 && '（预占 ' + b.held + '）'}
                        </div>
                      ))}
                    </>
                  ),
                },
                {
                  title: '操作',
                  render: (_, r) => r.member_enabled === false ? '会员已禁用' : (
                    <Space wrap>
                      {r.state === 'active' &&
                        !r.pending_change &&
                        r.gym_ids.includes(gymId) &&
                        r.benefits.some((b) => b.kind === 'stored') && (
                          <Button onClick={() => setDialog({ type: 'recharge', card: r })}>充值</Button>
                        )}
                      {r.state === 'active' &&
                        !r.pending_change &&
                        r.gym_ids.includes(gymId) &&
                        r.benefits.some((b) => b.kind === 'personal' || b.kind === 'group') && (
                          <Button onClick={() => setDialog({ type: 'lesson', card: r })}>核销课程</Button>
                        )}
                      {r.state !== 'refunded' && !r.pending_change && r.gym_id === gymId && (
                        <Button onClick={() => setDialog({ type: 'change', card: r })}>申请卡务</Button>
                      )}
                    </Space>
                  ),
                },
              ]}
            />
          )}
          {data?.view === 'products' && (
            <Table<Product>
              rowKey="id"
              pagination={false}
              dataSource={data.rows}
              scroll={{ x: 650 }}
              columns={[
                { title: '卡产品', dataIndex: 'name' },
                { title: '售价（元）', dataIndex: 'price' },
                {
                  title: '期限',
                  render: (_, r) => (r.duration_months ? r.duration_months + ' 个月' : '发卡时确认'),
                },
                {
                  title: '适用门店',
                  render: (_, r) =>
                    r.gym_ids.map((id) => gyms.find((g) => g.id === id)?.name ?? '其他门店').join('、'),
                },
                {
                  title: '初始权益',
                  render: (_, r) => r.benefits.map((b) => benefitText(b.kind, b.amount)).join('、'),
                },
                ...(manager
                  ? [
                      {
                        title: '操作',
                        render: (_: unknown, r: Product) => (
                          <Button onClick={() => setDialog({ type: 'product', item: r })}>编辑</Button>
                        ),
                      },
                    ]
                  : []),
              ]}
            />
          )}
          {data?.view === 'entry-price' && (
            <Card extra={<Button type="primary" onClick={() => setDialog({ type: 'price', price: data.price })}>
              设置本店入场价
            </Button>}>
              <Statistic title="每次入场金额（元）" value={data.price ?? '尚未配置'} precision={data.price == null ? undefined : 2} />
            </Card>
          )}
          {data?.view === 'entries' && (
            <Table<Entry>
              rowKey="id"
              pagination={false}
              dataSource={data.rows}
              scroll={{ x: 750 }}
              columns={[
                { title: '时间', render: (_, r) => dateTime(r.created_at) },
                { title: '会员', dataIndex: 'member_name' },
                { title: '卡名', dataIndex: 'card_name' },
                { title: '业务', render: (_, r) => entryKinds[r.kind] ?? r.kind },
                { title: '权益', render: (_, r) => (r.benefit_kind ? benefits[r.benefit_kind] : '—') },
                { title: '变动', dataIndex: 'delta' },
                { title: '剩余', dataIndex: 'remaining' },
                { title: '门店', dataIndex: 'gym_name' },
                { title: '明细', dataIndex: 'details' },
              ]}
            />
          )}
          {data?.view === 'changes' && (
            <Table<Change>
              rowKey="id"
              pagination={false}
              dataSource={data.rows}
              scroll={{ x: 860 }}
              columns={[
                { title: '申请时间', render: (_, r) => dateTime(r.requested_at) },
                { title: '会员 / 会员卡', render: (_, r) => r.member_name + ' · ' + r.card_name },
                {
                  title: '申请',
                  render: (_, r) => (
                    <>
                      {operations[r.kind]} · {r.reason}
                      {r.target_name && <div>受让人 {r.target_name}</div>}
                      {r.new_ends_on && (
                        <div>
                          {r.old_ends_on} → {r.new_ends_on}
                        </div>
                      )}
                    </>
                  ),
                },
                { title: '经办 / 审批', render: (_, r) => [r.requester, r.reviewer].filter(Boolean).join(' / ') },
                {
                  title: '结果',
                  render: (_, r) => (
                    <>
                      {changeStates[r.state]}
                      {r.approved_amount != null && <div>核准 ¥{r.approved_amount}</div>}
                      {r.actual_amount != null && (
                        <div>
                          实退 ¥{r.actual_amount} · {r.refund_receipt}
                        </div>
                      )}
                    </>
                  ),
                },
                {
                  title: '操作',
                  render: (_, r) => (
                    <>
                      {manager && r.state === 'pending' && (
                        <Button onClick={() => setDialog({ type: 'review', change: r })}>审批</Button>
                      )}
                      {r.kind === 'refund' && r.state === 'approved' && r.actual_amount == null && (
                        <Button onClick={() => setDialog({ type: 'receipt', change: r })}>登记退款</Button>
                      )}
                    </>
                  ),
                },
              ]}
            />
          )}
          {data?.view === 'contacts' && (
            <Table<Contact>
              rowKey={(r) => r.id + '-' + r.node_days}
              pagination={false}
              scroll={{ x: 560 }}
              dataSource={data.rows}
              columns={[
                { title: '会员', dataIndex: 'member_name' },
                { title: '联系电话', render: (_, r) => r.contact_phone || '尚未登记' },
                { title: '卡名', dataIndex: 'name' },
                { title: '到期日', dataIndex: 'ends_on' },
                { title: '提醒节点', render: (_, r) => '提前 ' + r.node_days + ' 天' },
              ]}
            />
          )}
          {data?.view === 'reviews' && (
            <Table<Review>
              rowKey="booking_id"
              pagination={false}
              dataSource={data.rows}
              scroll={{ x: 720 }}
              columns={[
                { title: '预约开始', render: (_, r) => dateTime(r.starts_at) },
                { title: '会员', dataIndex: 'member_name' },
                { title: '原用卡', dataIndex: 'card_name' },
                { title: '原约定', render: (_, r) => benefitText(r.benefit_kind, r.amount) },
                { title: '状态', render: (_, r) => reviewStates[r.review_state] ?? r.review_state },
                { title: '依据', dataIndex: 'evidence' },
                {
                  title: '操作',
                  render: (_, r) => (
                    <>
                      {['unverified', 'awaiting_verification'].includes(r.review_state) && (
                        <Space wrap>
                          {r.review_state === 'unverified' &&
                            <Button onClick={() => setDialog({ type: 'evidence', booking: r })}>提交入场证据</Button>}
                          <Button onClick={() => setDialog({ type: 'noEntry', booking: r })}>确认未到店</Button>
                        </Space>
                      )}
                      {manager && r.review_state === 'submitted' && (
                        <Button onClick={() => setDialog({ type: 'lateReview', booking: r })}>组织复核</Button>
                      )}
                    </>
                  ),
                },
              ]}
            />
          )}
          {canPage && (
            <Space>
              <Button disabled={!offset} onClick={() => setOffset((n) => Math.max(0, n - 50))}>
                上一页
              </Button>
              <span>第 {offset / 50 + 1} 页</span>
              <Button disabled={data.rows.length < 50} onClick={() => setOffset((n) => n + 50)}>
                下一页
              </Button>
            </Space>
          )}
          {dialog && (
            <OperationDialog
              dialog={dialog}
              gym={gym}
              gyms={gyms}
              close={() => setDialog(undefined)}
              saved={() => {
                setDialog(undefined)
                setNotice('办理结果已保存')
                setRevision((n) => n + 1)
              }}
            />
          )}
        </>
      )}
    </div>
  )
}
