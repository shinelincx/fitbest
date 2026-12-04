import { useCallback, useEffect, useRef, useState } from 'react'
import { QRCode } from 'antd'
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
export default function Assets() {
  const admin = useAdminStore((s) => s.admin),
    scope = 'fitbest-assets.' + (admin?.id || '') + '.'
  const [catalog, cat] = useState<Catalog | null>(() => cached(scope + 'catalog', null)),
    [units, setUnits] = useState<Row[]>([]),
    [jobs, setJobs] = useState<Row[]>(() => cached(scope + 'jobs', []))
  const [tab, switchTab] = useState('台账'),
    [search, setSearch] = useState(''),
    [page, setPage] = useState(0),
    [serial, setSerial] = useState(''),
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
      const [context, rows, work] = await Promise.all([api.context(), api.units(search, page), api.work()])
      if (request !== currentList.current) return
      cat(context)
      setUnits(rows)
      setJobs(work)
      stash(scope + 'catalog', context)
      stash(scope + 'jobs', work)
    } catch (e) {
      setError(navigator.onLine ? msg(e) : '当前离线，可打开已预取的保养工单。')
    }
  }, [admin, page, search, scope])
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
    }, 30000)
    return () => {
      window.removeEventListener('online', online)
      window.clearTimeout(initial)
      window.clearInterval(retry)
    }
  }, [admin, refresh, sync])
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
    if (d && tab !== '基础档案') await lookup(d.unit.serial_no)
    if (last === 'mint' && Array.isArray(result)) await getLabels(result as string[])
  }
  const button = (a: string, row?: Row) => (
    <button key={a} onClick={() => start(a, row)}>
      {titles[a]}
    </button>
  )
  return (
    <section className="asset-page">
      <nav aria-label="资产管理">
        {['台账', '门店待办与工单', '基础档案', '离线记录'].map((t) => (
          <button
            key={t}
            aria-pressed={tab === t}
            onClick={() => {
              switchTab(t)
              setForm('')
              detail(undefined)
              printLabels([])
              setError('')
            }}
          >
            {t}
          </button>
        ))}
      </nav>
      {note && <p role="status">{note}</p>}
      {errors && <p role="alert">{errors}</p>}
      {!catalog && <button onClick={refresh}>重新载入作业权限</button>}
      {tab === '台账' && !!catalog?.warehouses.length && (
        <p>
          <a href="/fitbest/#/staff/warehouse">进入仓储扫码作业</a>
        </p>
      )}
      {tab === '台账' && (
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
                void lookup(serial)
              }}
            >
              <label>
                标签查询
                <input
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
      {tab === '门店待办与工单' && (
        <>
          <h3>安装待建账</h3>
          {catalog && <StoreTodos open={lookup} />}
          <h3>待处理工单</h3>
          {!jobs.length && <p>暂无待处理工单</p>}
          {jobs.map((j) => (
            <article key={j.id}>
              <strong>{j.description}</strong> · {statuses[j.status]} · {j.serial_no}{' '}
              <button onClick={() => lookup(j.serial_no)}>打开作业</button>
              {j.kind === 'maintenance' && j.technician === admin?.id && (
                <button
                  onClick={() =>
                    void lookup(j.serial_no).then((ok) =>
                      setNote(ok ? '工单已预取，可在本机离线作业' : '预取失败，请检查网络与本机存储')
                    )
                  }
                >
                  预取工单
                </button>
              )}
            </article>
          ))}
        </>
      )}
      {tab === '基础档案' && catalog && (
        <>
          <div className="asset-tools">
            {catalog.manufacturer && ['model', 'warehouse', 'dealer', 'grant'].map((a) => button(a))}
            {catalog.dealers.some((r) => r.dispatcher) && ['plan', 'part'].map((a) => button(a))}
          </div>
          <a href={import.meta.env.BASE_URL + 'machine-models'}>维护器械型号名称和类型</a>
          <h3>型号规格</h3>
          {catalog.models.map((m) => (
            <article key={m.id}>
              <b>{m.name}</b> · {m.prefix || '待配置发码'} · 保修 {m.warranty_months ?? '—'} 个月{' '}
              <span>
                {Object.values(m.parameters || {})
                  .filter(Boolean)
                  .join(' · ')}
              </span>{' '}
              <MediaLinks ids={m.attachments || []} />
            </article>
          ))}
          <h3>仓库</h3>
          {catalog.warehouses.map((r) => (
            <article key={r.id}>{r.name}</article>
          ))}
          <h3>渠道商</h3>
          {catalog.dealers.map((r) => (
            <article key={r.id}>
              <b>{r.name}</b> · {r.region} · {r.tier} · 账期 {r.term_days} 天 · 授信 {r.credit_limit} · 超额{' '}
              {r.over_limit == null ? '待核实' : r.over_limit ? '是' : '否'} · 逾期{' '}
              {r.overdue == null ? '待核实' : r.overdue ? '是' : '否'}
            </article>
          ))}
          <h3>保养计划</h3>
          {catalog.plans.map((r) => (
            <article key={r.id}>
              {r.name} · {r.frequency} ·{' '}
              {[r.days && r.days + ' 天', r.runs && r.runs + ' 次', r.minutes && r.minutes + ' 分钟']
                .filter(Boolean)
                .join(' / ')}
            </article>
          ))}
          <h3>配件库存</h3>
          {catalog.parts.map((r) => (
            <article key={r.id}>
              {r.sku} · {r.name} · 可用 {r.stock}
            </article>
          ))}
        </>
      )}
      {tab === '离线记录' && (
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
          <Conflicts />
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
                {catalog?.dealers.some((r) => r.id === w.dealer_id && r.dispatcher) &&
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
          key={form + (work?.id || '') + (d?.unit.serial_no || '')}
          action={form}
          catalog={catalog}
          detail={d}
          work={work}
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
