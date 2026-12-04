import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, QRCode, Result, Select, Table } from 'antd'
import { createPortal } from 'react-dom'
import JsBarcode from 'jsbarcode'
import { useAdminStore } from '@/store/admin'
import http from '@/api/http'
import { api, msg, stages, statuses, titles, type Catalog, type Detail, type Row } from './data'
import ActionForm from './ActionForm'
import Scan from './Scan'
import { syncVisits, visits, type OfflineVisit } from './offline'
import './style.css'

function Barcode({ sn }: { sn: string }) {
  const ref = useRef<SVGSVGElement>(null)
  useEffect(() => {
    if (ref.current)
      JsBarcode(ref.current, sn, { format: 'CODE128', displayValue: false, height: 44, width: 1, margin: 12 })
  }, [sn])
  return <svg ref={ref} role="img" shapeRendering="crispEdges" aria-label={'条码 ' + sn} />
}
function cached<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback
  } catch {
    return fallback
  }
}
function stash(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v))
  } catch {
    /* Offline visits use IndexedDB separately. */
  }
}
type Label = { sn: string; qr: string }
const stageActions: Record<string, string[]> = {
  shipped: ['receive', 'reject'],
  received: ['install'],
  installed: ['book', 'sendBack'],
  booked: ['enable', 'repair', 'return'],
  enabled: ['meter', 'repair', 'return'],
  legacy: ['meter', 'repair', 'return'],
}
const detailFields: Partial<Record<keyof Row, string>> = {
  batch: '生产批次',
  production_date: '生产日期',
  inbound_date: '入库日',
  sale_date: '销售日',
  outbound_date: '出库日',
  received_date: '签收日',
  installed_date: '安装验收日',
  booked_date: '门店建账 / 起保日',
  warranty_end: '保修截止',
  enabled_date: '部署启用日',
  gym_name: '门店',
  area: '区域',
  position: '点位',
  responsible: '责任人',
  meter_count: '累计次数',
  meter_minutes: '累计分钟',
}
const evidenceNames: Record<string, string> = {
  record: '记录',
  reason: '原因',
  description: '描述',
  date: '日期',
  responsible: '责任人',
  position: '部位 / 点位',
  area: '区域',
  sku: '料号',
  quantity: '数量',
  evidence: '依据',
  batch: '批次',
  replacement: '替换器械',
}
function attachments(v: unknown): string[] {
  if (!v || typeof v !== 'object') return []
  return Object.entries(v).flatMap(([k, x]) =>
    k === 'media' && Array.isArray(x)
      ? x.filter((id): id is string => typeof id === 'string')
      : attachments(x)
  )
}
function MediaLinks({ ids }: { ids: string[] }) {
  return (
    <>
      {ids.map((id, i) => (
        <button key={id} onClick={() => void api.download(id).catch(() => {})}>
          附件 {i + 1}
        </button>
      ))}
    </>
  )
}
export type AssetView = 'ledger' | 'installation' | 'work-orders' | 'offline' | 'conflicts' |
  'model-specs' | 'serial-rules' | 'warehouses' | 'dealers' | 'dealer-credit' |
  'staff' | 'dealer-stores' | 'maintenance-plans' | 'parts'

const manufacturerViews = new Set<AssetView>(['model-specs', 'serial-rules', 'warehouses', 'dealers', 'dealer-credit', 'staff', 'dealer-stores'])

export default function Assets({ view = 'ledger' }: { view?: AssetView }) {
  const admin = useAdminStore((s) => s.admin),
    scope = 'fitbest-assets.' + (admin?.id || '') + '.'
  const [catalog, cat] = useState<Catalog | null>(() => cached(scope + 'catalog', null)),
    [units, setUnits] = useState<Row[]>([]),
    [jobs, setJobs] = useState<Row[]>(() => cached(scope + 'jobs', []))
  const [search, setSearch] = useState(''),
    [page, setPage] = useState(0),
    [serial, setSerial] = useState(''),
    [jobKind, setJobKind] = useState<string>(),
    [jobStatus, setJobStatus] = useState<string>(),
    [d, detail] = useState<Detail>()
  const [form, setForm] = useState(''),
    [work, selectWork] = useState<Row>(),
    [note, setNote] = useState(''),
    [errors, setError] = useState('')
  const [labels, printLabels] = useState<Label[]>([]),
    [selected, select] = useState<string[]>([]),
    [offline, setOffline] = useState<OfflineVisit[]>([])
  const scanLock = useRef(false),
    syncLock = useRef(false),
    currentLookup = useRef(0),
    currentList = useRef(0)
  const refresh = useCallback(async () => {
    if (!admin) return
    const request = ++currentList.current
    try {
      const [context, rows, work] = await Promise.all([
        api.context(),
        view === 'ledger' ? api.units(search, page) : Promise.resolve([]),
        view === 'work-orders' ? api.work() : Promise.resolve(undefined),
      ])
      if (request !== currentList.current) return
      cat(context)
      setUnits(rows)
      stash(scope + 'catalog', context)
      if (work) {
        setJobs(work)
        stash(scope + 'jobs', work)
      }
    } catch (e) {
      setError(navigator.onLine ? msg(e) : '当前离线，可打开已预取的保养工单。')
    }
  }, [admin, page, search, scope, view])
  async function lookup(code: string) {
    if (!code.trim()) return
    const seq = ++currentLookup.current
    try {
      let result: Detail
      if (navigator.onLine) {
        result = await api.lookup(code.trim())
        stash(scope + 'detail.' + result.unit.serial_no, result)
        stash(scope + 'sn.' + result.qr, result.unit.serial_no)
      } else {
        const sn = cached(scope + 'sn.' + code, code)
        const saved = cached<Detail | null>(scope + 'detail.' + sn, null)
        if (!saved) throw new Error('这台器械尚未预取，请联网打开一次')
        result = saved
      }
      if (seq === currentLookup.current) {
        detail(result)
        setSerial(result.unit.serial_no)
        setForm('')
        selectWork(undefined)
        setError('')
      }
      return !!localStorage.getItem(scope + 'detail.' + result.unit.serial_no)
    } catch (e) {
      setError(msg(e))
      return false
    }
  }
  const sync = useCallback(async () => {
    if (!admin || syncLock.current) return
    syncLock.current = true
    try {
      await syncVisits(admin.id)
      setOffline(await visits(admin.id))
    } catch (e) {
      setError(msg(e))
    } finally {
      syncLock.current = false
    }
  }, [admin])
  useEffect(() => {
    const handle = window.setTimeout(refresh, 100)
    return () => window.clearTimeout(handle)
  }, [refresh])
  useEffect(() => {
    if (!admin) return
    const initial = window.setTimeout(sync, 0)
    const online = () => {
      void sync().then(refresh)
    }
    window.addEventListener('online', online)
    const retry = window.setInterval(() => {
      if (navigator.onLine) void sync()
    }, view === 'offline' ? 3000 : 30000)
    return () => {
      window.removeEventListener('online', online)
      window.clearTimeout(initial)
      window.clearInterval(retry)
    }
  }, [admin, refresh, sync, view])
  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
    const base = import.meta.env.BASE_URL
    void navigator.serviceWorker
      .register(base + 'asset-offline-sw.js', { scope: base + 'equipment-assets' })
      .then(async () => {
        const reg = await navigator.serviceWorker.ready
        reg.active?.postMessage({
          type: 'save-asset-page',
          files: performance.getEntriesByType('resource').map((e) => e.name),
        })
      })
      .catch(() => {})
  }, [])
  function start(action: string, row?: Row) {
    setError('')
    setForm(action)
    selectWork(row)
    printLabels([])
  }
  async function getLabels(sns: string[]) {
    try {
      printLabels(await http.post<Label[]>('/admin/assets/labels', sns))
      setNote('标签已生成，可预览并打印')
    } catch (e) {
      setError(msg(e))
    }
  }
  async function done(result: unknown) {
    const last = form
    setForm('')
    setNote(
      (result as { status?: string })?.status === 'waiting'
        ? '库存不足，工单已进入待料'
        : last === 'complete' && work?.kind === 'maintenance'
        ? '已保存现场记录，联网后同步'
        : '已保存'
    )
    await sync()
    await refresh()
    if (d) await lookup(d.unit.serial_no)
    if (last === 'mint' && Array.isArray(result)) await getLabels(result as string[])
  }
  const button = (a: string, row?: Row) => (
    <button key={a} onClick={() => start(a, row)}>
      {titles[a]}
    </button>
  )
  const managesChannel = catalog?.dealers?.some(dealer => dealer.dispatcher)
  const denied = (manufacturerViews.has(view) && admin?.role !== 'super' && admin?.role !== 'org_admin')
    || (catalog && ((view === 'conflicts' && !managesChannel)
      || (view === 'maintenance-plans' && !managesChannel && !catalog.plans?.length)
      || (view === 'parts' && !managesChannel && !catalog.parts?.length)))
  if (denied) return <Result status="403" title="无权访问此页面" />

  return (
    <section className="asset-page">
      {note && <p role="status">{note}</p>}
      {errors && <p role="alert">{errors}</p>}
      {!catalog && <button onClick={refresh}>重新载入作业权限</button>}
      {view === 'ledger' && (
        <>
          <div className="asset-tools">
            <label>
              查找器械
              <input
                value={search}
                onChange={(e) => {
                  setPage(0)
                  setSearch(e.target.value)
                }}
                placeholder="SN 或型号"
              />
            </label>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void lookup(String(new FormData(e.currentTarget).get('serial') ?? ''))
              }}
            >
              <label>
                标签查询
                <input
                  name="serial"
                value={serial}
                  onChange={(e) => setSerial(e.target.value)}
                  placeholder="扫码或输入完整 SN"
                />
              </label>
              <button>查看</button>
            </form>
            <Scan
              onRead={(s) => {
                if (!scanLock.current) {
                  scanLock.current = true
                  void lookup(s).finally(() => {
                    window.setTimeout(() => {
                      scanLock.current = false
                    }, 1200)
                  })
                }
              }}
            />
          </div>
          {(catalog?.manufacturer || catalog?.producer) && (
            <div className="asset-tools">
              {button('mint')}
              {catalog.manufacturer && button('adopt')}
              <button disabled={!selected.length} onClick={() => getLabels(selected)}>
                打印所选标签（{selected.length}）
              </button>
            </div>
          )}
          <div className="asset-scroll">
            <table>
              <thead>
                <tr>
                  <th>选择</th>
                  <th>器械 SN</th>
                  <th>型号</th>
                  <th>状态</th>
                  <th>仓库 / 门店</th>
                  <th>渠道商</th>
                </tr>
              </thead>
              <tbody>
                {units.map((r) => (
                  <tr key={r.machine_id}>
                    <td>
                      <input
                        aria-label={'选择 ' + r.serial_no}
                        type="checkbox"
                        checked={selected.includes(r.serial_no)}
                        onChange={(e) =>
                          select(
                            e.target.checked
                              ? [...selected, r.serial_no]
                              : selected.filter((x) => x !== r.serial_no)
                          )
                        }
                      />
                    </td>
                    <td>
                      <button onClick={() => lookup(r.serial_no)}>{r.serial_no}</button>
                    </td>
                    <td>{r.model}</td>
                    <td>{stages[r.stage]}</td>
                    <td>{r.gym_name || r.warehouse_name || '—'}</td>
                    <td>{r.dealer_name || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!units.length && <p>暂无匹配的器械</p>}
          </div>
          <div className="asset-tools">
            <button disabled={page === 0} onClick={() => setPage(page - 1)}>
              上一页
            </button>
            <span>第 {page + 1} 页</span>
            <button disabled={units.length < 100} onClick={() => setPage(page + 1)}>
              下一页
            </button>
          </div>
        </>
      )}
      {view === 'installation' && catalog && <StoreTodos open={lookup} />}
      {view === 'work-orders' && <div className="admin-list-panel">
        <div className="admin-filters">
          <div className="admin-filter-field">
            <label htmlFor="asset-work-kind">类型</label>
            <Select id="asset-work-kind" value={jobKind} onChange={setJobKind} allowClear placeholder="全部类型"
              style={{ minWidth: 132 }} options={[...new Set(jobs.map(job => job.kind))]
                .map(value => ({ value, label: titles[value] ?? value }))} />
          </div>
          <div className="admin-filter-field">
            <label htmlFor="asset-work-status">状态</label>
            <Select id="asset-work-status" value={jobStatus} onChange={setJobStatus} allowClear placeholder="全部状态"
              style={{ minWidth: 132 }} options={[...new Set(jobs.map(job => job.status))]
                .map(value => ({ value, label: statuses[value] ?? value }))} />
          </div>
        </div>
        <Table<Row> rowKey="id" scroll={{ x: 680 }} pagination={{ pageSize: 20, hideOnSinglePage: true }}
          dataSource={jobs.filter(job => (!jobKind || job.kind === jobKind) && (!jobStatus || job.status === jobStatus))}
          locale={{ emptyText: '暂无待处理工单' }} columns={[
            { title: '器械 SN', dataIndex: 'serial_no' },
            { title: '类型', dataIndex: 'kind', render: value => titles[value] ?? value },
            { title: '工单', dataIndex: 'description' },
            { title: '状态', dataIndex: 'status', render: value => statuses[value] ?? value },
            { title: '操作', render: (_, job) => <>
              <Button type="link" onClick={() => void lookup(job.serial_no)}>打开作业</Button>
              {job.kind === 'maintenance' && job.technician === admin?.id && <Button type="link"
                onClick={() => void lookup(job.serial_no).then(ok => setNote(ok
                  ? '工单已预取，可在本机离线作业' : '预取失败，请检查网络与本机存储'))}>预取工单</Button>}
            </> },
          ]} />
      </div>}
      {catalog && (manufacturerViews.has(view) || view === 'maintenance-plans' || view === 'parts') &&
        <AssetMaster view={view} catalog={catalog} start={start} />}
      {view === 'conflicts' && <Conflicts />}
      {view === 'offline' && (
        <>
          <button onClick={() => sync().then(refresh)}>立即同步</button>
          {!offline.length && <p>没有待同步记录</p>}
          {offline.map((v) => (
            <article key={v.id}>
              <b>{v.sn}</b> · {v.created} ·{' '}
              {v.editing
                ? '未提交草稿'
                : v.forwarded
                ? '现场证据已交渠道负责人'
                : v.conflict
                ? '待转交渠道负责人'
                : v.error || '待同步'}
              {v.error && <p>{v.error}</p>}
              <details>
                <summary>核对现场证据</summary>
                {Object.entries(v.answers).map(([k, a]) => (
                  <p key={k}>
                    {k} · {a.result} ·{' '}
                    {a.photos.map((p) => (
                      <button
                        key={p.key}
                        onClick={() => {
                          const url = URL.createObjectURL(p.file)
                          const link = document.createElement('a')
                          link.href = url
                          link.download = p.file.name
                          link.click()
                          setTimeout(() => URL.revokeObjectURL(url), 60000)
                        }}
                      >
                        {p.file.name}
                      </button>
                    ))}
                  </p>
                ))}
              </details>
            </article>
          ))}
        </>
      )}
      {d && (
        <article className="asset-detail">
          <h2>{d.unit.serial_no}</h2>
          <p>
            {stages[d.unit.stage]} · {d.warranty} · {d.unit.status === 'active' ? '训练已开放' : '训练未开放'}
          </p>
          <dl>
            {Object.entries(detailFields).map(([k, title]) => (
              <div key={k}>
                <dt>{title}</dt>
                <dd>{String(d.unit[k as keyof Row] ?? '—')}</dd>
              </div>
            ))}
          </dl>
          {d.exchanges?.map((exchange) => (
            <p key={exchange.id}>
              {exchange.closed_date} · {exchange.original ? '替换器械' : '原交付器械'}{' '}
              <button onClick={() => void lookup(exchange.related_sn)}>{exchange.related_sn}</button>
            </p>
          ))}
          <div className="asset-tools">
            {(stageActions[d.unit.stage] || [])
              .filter((a) =>
                ['receive', 'reject', 'install', 'meter'].includes(a) ? d.access.channel : d.access.store
              )
              .map((a) => button(a))}
            {d.unit.stage === 'coded' &&
              catalog?.factories.some((f) => f.id === d.unit.factory_id) &&
              button('voidCode')}
            {d.unit.resume_after_repair && d.access.store && button('restore')}
          </div>
          {d.work.map((w) => (
            <article key={w.id}>
              <strong>
                {titles[w.kind]} · {w.description}
              </strong>
              <p>
                {statuses[w.status]} · {w.technician_name || '未派单'} {w.warranty}{' '}
                <MediaLinks ids={w.media || []} />
              </p>
              <div className="asset-tools">
                {catalog?.dealers?.some((r) => r.id === w.dealer_id && r.dispatcher) &&
                  ['open', 'assigned', 'waiting'].includes(w.status) &&
                  button('assign', w)}
                {['assigned', 'waiting'].includes(w.status) && w.technician === admin?.id && (
                  <>
                    {w.kind !== 'maintenance' && button('part', w)}
                    {button('complete', w)}
                  </>
                )}
                {w.status === 'review' && d.access.store && (
                  <>
                    {button('accept', w)}
                    {button('rework', w)}
                  </>
                )}
              </div>
            </article>
          ))}
          <details>
            <summary>生命周期记录（{d.events.length}）</summary>
            {d.events.map((ev) => (
              <p key={ev.id}>
                {ev.created_at} · {titles[ev.action || ''] || ev.action}{' '}
                {Object.entries(ev.detail || {})
                  .filter(([k, v]) => k in evidenceNames && typeof v !== 'object')
                  .map(([k, v]) => evidenceNames[k] + ' ' + v)
                  .join(' · ')}{' '}
                <MediaLinks ids={attachments(ev.detail)} />
              </p>
            ))}
          </details>
          {d.parts.length > 0 && (
            <details>
              <summary>配件领用与更换</summary>
              {d.parts.map((p) => (
                <p key={p.id}>
                  {p.sku} ·{' '}
                  {({ issue: '领用', use: '更换', return: '退料' } as Record<string, string>)[p.kind]}{' '}
                  {p.quantity} · {p.position}
                </p>
              ))}
            </details>
          )}
        </article>
      )}
      {catalog && form && (
        <ActionForm
          key={form + (work?.id || work?.target || '') + (d?.unit.serial_no || '')}
          action={form}
          catalog={catalog}
          detail={d}
          work={manufacturerViews.has(view) ? undefined : work}
          record={manufacturerViews.has(view) ? work : undefined}
          onDone={done}
          onCancel={() => setForm('')}
        />
      )}
      {!!labels.length && (
        <>
          <button className="primary" onClick={() => window.print()}>
            打印 {labels.length} 张标签
          </button>
          <section className="asset-labels">
            <LabelSheet rows={labels} />
          </section>
          {createPortal(
            <section className="asset-print">
              <LabelSheet rows={labels} />
            </section>,
            document.body
          )}
        </>
      )}
    </section>
  )
}
function LabelSheet({ rows }: { rows: Label[] }) {
  return (
    <>
      {rows.map((l) => (
        <figure key={l.sn}>
          <QRCode value={l.qr} size={96} type="svg" />
          <Barcode sn={l.sn} />
          <figcaption>{l.sn}</figcaption>
        </figure>
      ))}
    </>
  )
}
function AssetMaster({ view, catalog, start }: { view: AssetView; catalog: Catalog; start: (action: string, row?: Row) => void }) {
  const manufacturer = catalog.manufacturer
  const dispatcher = catalog.dealers.some(row => row.dispatcher)
  const manages = (org: string) => catalog.factories.some(factory => factory.id === org)
  const models = catalog.models.filter(row => manages(row.org_id))
  const warehouses = catalog.warehouses.filter(row => manages(row.factory_id))
  const dealers = catalog.dealers.filter(row => manages(row.factory_id))
  const master = (data: Row[], columns: React.ComponentProps<typeof Table<Row>>['columns'], action?: string) => <div className="admin-list-panel">
    {action && <div className="admin-view-toolbar">
      <Button type="primary" onClick={() => start(action)}>{titles[action]}</Button>
    </div>}
    <Table<Row> rowKey="id" dataSource={data} columns={columns} scroll={{ x: 560 }}
      pagination={{ pageSize: 20, hideOnSinglePage: true }} />
  </div>
  const edit = (action: string) => ({ title: '操作', render: (_: unknown, row: Row) =>
    <Button type="link" onClick={() => start(action, row)}>编辑</Button> })
  const name = { title: '名称', dataIndex: 'name' }
  switch (view) {
    case 'model-specs':
      return master(models, [name, { title: '规格', render: (_, row) =>
        Object.values(row.parameters || {}).filter(Boolean).join(' · ') || '—' },
        { title: '保修（月）', dataIndex: 'warranty_months' },
        { title: '附件', render: (_, row) => <MediaLinks ids={row.attachments || []} /> },
        ...(manufacturer ? [edit('modelSpecs')] : [])])
    case 'serial-rules':
      return master(models, [name, { title: '发码前缀', dataIndex: 'prefix', render: value => value || '未配置' },
        { title: '编码模板', dataIndex: 'template' }, { title: '流水位数', dataIndex: 'digits' },
        ...(manufacturer ? [edit('modelSerial')] : [])])
    case 'warehouses':
      return master(warehouses, [name, { title: '厂家', render: (_, row) =>
        catalog.factories.find(item => item.id === row.factory_id)?.name || '—' }], manufacturer ? 'warehouse' : undefined)
    case 'dealers':
      return master(dealers, [name, { title: '区域', dataIndex: 'region' }, { title: '层级', dataIndex: 'tier' },
        { title: '资质', dataIndex: 'qualification' }, ...(manufacturer ? [edit('dealerProfile')] : [])],
        manufacturer ? 'dealerProfile' : undefined)
    case 'dealer-credit':
      return master(dealers, [name, { title: '授信额度', dataIndex: 'credit_limit' },
        { title: '账期（天）', dataIndex: 'term_days' }, { title: '授信超额', dataIndex: 'over_limit', render: risk },
        { title: '账期逾期', dataIndex: 'overdue', render: risk }, { title: '数据截至日期', dataIndex: 'risk_date' },
        ...(manufacturer ? [edit('dealerCredit')] : [])])
    case 'staff':
    case 'dealer-stores':
      return <div className="admin-list-panel">
        <div className="admin-view-toolbar"><Button type="primary" onClick={() => start(view === 'staff' ? 'staffGrant' : 'storeGrant')}>
          {view === 'staff' ? '设置人员授权' : '设置交付门店'}
        </Button></div>
        <Table rowKey={row => [row.kind, row.target, row.member].join('/')}
          dataSource={catalog.grants?.filter(row => (row.kind === 'store') === (view === 'dealer-stores')) || []}
          scroll={{ x: 520 }} pagination={{ pageSize: 20, hideOnSinglePage: true }}
          columns={[{ title: '范围', dataIndex: 'target_name' }, { title: view === 'staff' ? '员工' : '门店', dataIndex: 'member_name' },
            { title: '授权类别', dataIndex: 'kind', render: (kind: string) =>
              ({ production: '生产赋码', warehouse: '仓库作业', dealer: '渠道作业', store: '渠道交付' } as Record<string, string>)[kind] || kind },
            { title: '操作', render: (_, row) => <Button type="link" onClick={() => start(view === 'staff' ? 'staffGrant' : 'storeGrant', row)}>调整</Button> },
          ]} />
      </div>
    case 'maintenance-plans':
      return master(catalog.plans, [name, { title: '频次档', dataIndex: 'frequency' }, { title: '触发条件', render: (_, row) =>
        [row.days && row.days + ' 天', row.runs && row.runs + ' 次', row.minutes && row.minutes + ' 分钟'].filter(Boolean).join(' / ') || '—' }],
        dispatcher ? 'plan' : undefined)
    case 'parts':
      return master(catalog.parts, [{ title: '料号', dataIndex: 'sku' }, name, { title: '可用库存', dataIndex: 'stock' }],
        dispatcher ? 'part' : undefined)
    default:
      return null
  }
}

function risk(value: boolean | null) {
  return value == null ? '待核实' : value ? '是' : '否'
}

function Conflicts() {
  type Conflict = {
    id: string
    serial_no: string
    description: string
    evidence: Record<string, { result: string; media: string[] }>
  }
  const [rows, set] = useState<Conflict[]>([]),
    [error, fail] = useState('')
  useEffect(() => {
    if (navigator.onLine)
      http
        .get<Conflict[]>('/admin/assets/conflicts')
        .then(set)
        .catch((e) => fail(msg(e)))
  }, [])
  return (
    <>
      {error && <p role="alert">{error}</p>}
      {rows.length > 0 && <h3>待处理的现场记录</h3>}
      {rows.map((r) => (
        <article key={r.id}>
          <b>
            {r.serial_no} · {r.description}
          </b>
          {Object.entries(r.evidence).map(([k, a]) => (
            <p key={k}>
              {k} · {a.result} <MediaLinks ids={a.media || []} />
            </p>
          ))}
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              const resolution = new FormData(e.currentTarget).get('resolution')
              try {
                await api.action('resolveVisit', crypto.randomUUID(), { id: r.id, resolution })
                set((old) => old.filter((x) => x.id !== r.id))
              } catch (ex) {
                fail(msg(ex))
              }
            }}
          >
            <label>
              处理意见
              <input name="resolution" required />
            </label>
            <button>记录处理结果</button>
          </form>
        </article>
      ))}
    </>
  )
}
function StoreTodos({ open }: { open: (s: string) => void }) {
  const [rows, setRows] = useState<Row[]>([]),
    [error, setError] = useState('')
  useEffect(() => {
    http
      .get<Row[]>('/admin/assets/todos')
      .then(setRows)
      .catch((e) => setError(msg(e)))
  }, [])
  return (
    <>
      {error && <p>{error}</p>}
      {!rows.length && <p>暂无待建账器械</p>}
      {rows.map((r) => (
        <button key={r.id} onClick={() => open(r.serial_no)}>
          {r.serial_no} · {r.name}
        </button>
      ))}
    </>
  )
}
