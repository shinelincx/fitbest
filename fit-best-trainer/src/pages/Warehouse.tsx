import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Capacitor, CapacitorHttp } from '@capacitor/core'
import { Html5Qrcode, Html5QrcodeSupportedFormats as Format } from 'html5-qrcode'
import PageHeader from '../components/PageHeader'
import './warehouse.css'

class WarehouseError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const native = Capacitor.isNativePlatform()
const base =
  import.meta.env.VITE_API_BASE?.trim() ||
  (native ? 'https://cloud.thinkfiter.com/fit-best/api/v1' : '/fit-best/api/v1')
type Staff = { token: string; admin: { id: string; name: string } }
type Warehouse = { id: string; name: string; factory_id: string }
type Dealer = Warehouse & {
  over_limit: boolean | null
  overdue: boolean | null
  risk_date: string | null
  risk_source: string | null
}
type Catalog = { warehouses: Warehouse[]; dealers: Dealer[] }
type Unit = {
  serial_no: string
  stage: string
  warehouse_id: string | null
  batch: string
  factory_id: string
}
type Kind = 'inbound' | 'sale' | 'returnStock'
type Draft = {
  id: string
  kind: Kind
  warehouse: string
  dealer: string
  date: string
  batch: string
  codes: string[]
  pending?: boolean
}
const fresh = (): Draft => ({
  id: crypto.randomUUID(),
  kind: 'inbound',
  warehouse: '',
  dealer: '',
  date: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10),
  batch: '',
  codes: [],
})
function read<T>(key: string, init: T, store: Storage = localStorage): T {
  try {
    return JSON.parse(store.getItem(key) || 'null') ?? init
  } catch {
    return init
  }
}
async function api<T>(path: string, token: string, body?: unknown, key?: string): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (token) headers.Authorization = 'Bearer ' + token
  if (key) headers['Idempotency-Key'] = key
  const method = body ? 'POST' : 'GET',
    url = base + path
  const result = native
    ? await CapacitorHttp.request({
        url,
        method,
        headers,
        data: body,
        connectTimeout: 10000,
        readTimeout: 25000,
      })
    : await (async () => {
        const r = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined })
        return { status: r.status, data: await r.json() }
      })()
  if (result.status < 200 || result.status >= 300)
    throw new WarehouseError(result.status, result.data?.message || '请求失败 ' + result.status)
  return result.data as T
}
export default function Warehouse() {
  const [staff, setStaff] = useState<Staff | null>(() => read('warehouse.session', null, sessionStorage))
  const [phone, setPhone] = useState(''),
    [password, setPassword] = useState(''),
    [error, setError] = useState('')
  async function login(e: FormEvent) {
    e.preventDefault()
    try {
      const s = await api<Staff>('/admin/auth/login', '', { phone, password })
      sessionStorage.setItem('warehouse.session', JSON.stringify(s))
      setStaff(s)
      setPassword('')
      setError('')
    } catch (ex) {
      setError(String(ex))
    }
  }
  return (
    <main className="warehouse-page">
      <PageHeader title="仓储作业" />
      {staff ? (
        <Stocktake
          key={staff.admin.id}
          staff={staff}
          logout={() => {
            sessionStorage.removeItem('warehouse.session')
            setStaff(null)
          }}
        />
      ) : (
        <form onSubmit={login}>
          <h2>仓储员工登录</h2>
          <label>
            员工手机号
            <input
              inputMode="tel"
              autoComplete="username"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </label>
          <label>
            密码
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <button>登录</button>
          {error && <p role="alert">{error}</p>}
        </form>
      )}
    </main>
  )
}
function Stocktake({ staff, logout }: { staff: Staff; logout: () => void }) {
  const prefix = 'warehouse.' + staff.admin.id + '.'
  const [c, context] = useState<Catalog>(() => read(prefix + 'context', { warehouses: [], dealers: [] }))
  const [d, draft] = useState<Draft>(() => read(prefix + 'draft', fresh()))
  const [scan, scanning] = useState(false),
    [raw, input] = useState(''),
    [note, message] = useState(''),
    [busy, working] = useState(false)
  const [issues, setIssues] = useState<Record<string, string>>({}),
    [checked, setChecked] = useState(false)
  const decoder = useRef<(s: string) => void>(() => {}),
    revision = useRef(0)
  function edit(changes: Partial<Draft>) {
    revision.current++
    setChecked(false)
    setIssues({})
    draft((old) => ({ ...old, ...changes, id: crypto.randomUUID() }))
  }
  useEffect(() => {
    localStorage.setItem(prefix + 'draft', JSON.stringify(d))
  }, [prefix, d])
  useEffect(() => {
    api<Catalog>('/admin/assets/context', staff.token)
      .then((data) => {
        context(data)
        localStorage.setItem(
          prefix + 'context',
          JSON.stringify({ warehouses: data.warehouses, dealers: data.dealers })
        )
      })
      .catch((e) => message(String(e)))
  }, [prefix, staff.token])
  const wh = c.warehouses.find((w) => w.id === d.warehouse),
    dealers = c.dealers.filter((r) => r.factory_id === wh?.factory_id),
    dealer = dealers.find((x) => x.id === d.dealer)
  function add(code: string) {
    code = code.trim()
    if (!code || busy || d.pending) return
    draft((old) => {
      if (old.codes.includes(code) || old.codes.length >= 500) return old
      return { ...old, id: crypto.randomUUID(), codes: [...old.codes, code] }
    })
    setChecked(false)
    revision.current++
    input('')
    message(
      d.codes.includes(code)
        ? '此标签已在清单中'
        : d.codes.length >= 500
        ? '每单最多 500 台'
        : '已加入扫码清单'
    )
  }
  decoder.current = add
  useEffect(() => {
    if (!scan) return
    let disposed = false,
      last = '',
      at = 0
    const scanner = new Html5Qrcode('stock-camera', {
      formatsToSupport: [Format.QR_CODE, Format.CODE_128],
      verbose: false,
    })
    const ready = scanner.start(
      { facingMode: 'environment' },
      {
        fps: 8,
        qrbox: (width, height) => ({ width: width - 24, height: Math.round(height * 0.55) }),
        videoConstraints: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 960 },
        },
      },
      (code) => {
        if (disposed || (code === last && Date.now() - at < 1800)) return
        last = code
        at = Date.now()
        decoder.current(code)
      },
      () => {}
    )
    ready.catch((e) => {
      if (!disposed) {
        message('相机未打开，请检查权限。' + e)
        scanning(false)
      }
    })
    return () => {
      disposed = true
      void ready.then(() => scanner.stop()).catch(() => {})
    }
  }, [scan])
  async function verify() {
    const version = revision.current,
      found = new Set<string>(),
      bad: Record<string, string> = {},
      normalized: string[] = []
    for (const code of d.codes) {
      try {
        const { unit } = await api<{ unit: Unit }>(
          '/admin/assets/lookup?code=' + encodeURIComponent(code),
          staff.token
        )
        if (found.has(unit.serial_no)) continue
        found.add(unit.serial_no)
        normalized.push(unit.serial_no)
        if (unit.stage !== { inbound: 'coded', sale: 'stored', returnStock: 'rejected' }[d.kind])
          bad[unit.serial_no] = '器械状态不符'
        else if (
          unit.factory_id !== wh?.factory_id ||
          (d.kind !== 'inbound' && unit.warehouse_id !== d.warehouse)
        )
          bad[unit.serial_no] = '仓库不符'
        else if (d.kind === 'inbound' && unit.batch !== d.batch.trim()) bad[unit.serial_no] = '生产批次不符'
      } catch (ex) {
        bad[code] = String(ex)
        normalized.push(code)
      }
    }
    if (version !== revision.current) return
    // Preserve the request key across verification and retries, including signed QR normalization.
    draft((old) => ({ ...old, codes: normalized }))
    setIssues(bad)
    setChecked(!Object.keys(bad).length)
    message(
      Object.keys(bad).length ? '请纠正或移除异常行' : '已核对 ' + normalized.length + ' 台，可整单过账'
    )
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy || !d.codes.length) return
    working(true)
    scanning(false)
    try {
      if (!navigator.onLine) {
        message('清单已保存在本机，联网后可校验过账')
        return
      }
      if (!checked && !d.pending) {
        await verify()
        return
      }
      const pending = { ...d, pending: true }
      localStorage.setItem(prefix + 'draft', JSON.stringify(pending))
      draft(pending)
      const result = await api<{ quantity: number }>(
        '/admin/assets/actions/' + d.kind,
        staff.token,
        { warehouse: d.warehouse, dealer: d.dealer, batch: d.batch.trim(), date: d.date, sns: d.codes },
        d.id
      )
      draft(fresh())
      setIssues({})
      setChecked(false)
      message('已过账 ' + result.quantity + ' 台')
    } catch (ex) {
      if (ex instanceof WarehouseError && ex.status >= 400 && ex.status < 500) {
        draft((old) => ({ ...old, pending: false }))
        setChecked(false)
      }
      message(String(ex))
    } finally {
      working(false)
    }
  }
  return (
    <>
      <p>
        {staff.admin.name} <button onClick={logout}>切换员工</button>
      </p>
      <form onSubmit={submit}>
        <fieldset disabled={busy || d.pending}>
          <label>
            业务
            <select value={d.kind} onChange={(e) => edit({ kind: e.target.value as Kind })}>
              <option value="inbound">成品入库</option>
              <option value="sale">销售出库</option>
              <option value="returnStock">拒收退回入库</option>
            </select>
          </label>
          <label>
            仓库
            <select
              required
              value={d.warehouse}
              onChange={(e) => edit({ warehouse: e.target.value, dealer: '' })}
            >
              <option value="">请选择</option>
              {c.warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {d.kind === 'sale' ? '销售日期' : '入库日期'}
            <input type="date" required value={d.date} onChange={(e) => edit({ date: e.target.value })} />
          </label>
          {d.kind === 'inbound' && (
            <label>
              生产批次号
              <input required value={d.batch} onChange={(e) => edit({ batch: e.target.value })} />
            </label>
          )}
          {d.kind === 'sale' && (
            <label>
              收货渠道商
              <select required value={d.dealer} onChange={(e) => edit({ dealer: e.target.value })}>
                <option value="">请选择</option>
                {dealers.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {d.kind === 'sale' && dealer && (
            <aside>
              授信超额：{dealer.over_limit == null ? '待核实' : dealer.over_limit ? '是' : '否'} · 账期逾期：
              {dealer.overdue == null ? '待核实' : dealer.overdue ? '是' : '否'}
              <br />
              {dealer.risk_date} {dealer.risk_source}
            </aside>
          )}
          <button type="button" onClick={() => scanning(!scan)}>
            {scan ? '结束连扫' : '打开相机连扫'}
          </button>
          <div className="warehouse-camera">
            {scan && (
              <p role="status">
                {note || '将完整二维码或条码放在取景框内'} · 已读 {d.codes.length} 个标签
              </p>
            )}
            <div id="stock-camera" />
          </div>
          <label>
            SN / 扫码头
            <input
              value={raw}
              onChange={(e) => input(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  add(raw)
                }
              }}
            />
          </label>
          <button type="button" onClick={() => add(raw)}>
            加入清单
          </button>
          <h3>本单 {d.codes.length} 台</h3>
          <ul>
            {d.codes.map((s) => (
              <li key={s}>
                {s} {issues[s] && <strong>{issues[s]}</strong>}{' '}
                <button type="button" onClick={() => edit({ codes: d.codes.filter((x) => x !== s) })}>
                  移除
                </button>
              </li>
            ))}
          </ul>
        </fieldset>
        <button disabled={busy || !d.codes.length}>
          {busy ? '处理中…' : d.pending ? '重试并核对原单' : checked ? '确认整单过账' : '校验扫码清单'}
        </button>
      </form>
      {!scan && <p role="status">{note}</p>}
    </>
  )
}
