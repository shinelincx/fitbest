import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  api,
  label,
  localDay,
  msg,
  titles,
  unq,
  type Catalog,
  type Detail,
  type Fields,
  type Item,
  type Row,
} from './data'
import { openDraft, saveVisit, type Check } from './offline'
import Scan from './Scan'

interface Props {
  action: string
  catalog: Catalog
  detail?: Detail
  work?: Row
  record?: Row
  onDone: (result: unknown) => void
  onCancel: () => void
}
export default function ActionForm({ action, catalog: c, detail: d, work: w, record, onDone, onCancel }: Props) {
  const u = d?.unit
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => {
    formRef.current?.scrollIntoView({ block: 'start' })
  }, [])
  const modelForm = ['model', 'modelSpecs', 'modelSerial'].includes(action)
  const dealerForm = ['dealer', 'dealerProfile', 'dealerCredit'].includes(action)
  const grantForm = ['grant', 'staffGrant', 'storeGrant'].includes(action)
  const modelFields = (row: Row) => ({
    ...row.parameters,
    model: row.id, prefix: row.prefix || '', template: row.template || '{model}-{year}-{seq}',
    digits: String(row.digits ?? 6), months: String(row.warranty_months ?? 12),
  })
  const dealerFields = (row: Row) => ({
    dealer: row.id, factory: row.factory_id, name: row.name, region: row.region || '', tier: row.tier || '',
    qualification: row.qualification || '', credit: String(row.credit_limit ?? 0), term: String(row.term_days ?? 0),
    overLimit: row.over_limit == null ? '' : String(row.over_limit), overdue: row.overdue == null ? '' : String(row.overdue),
    riskDate: row.risk_date || '', riskSource: row.risk_source || '',
  })
  const [v, set] = useState<Fields>({
    date: localDay(),
    productionDate: localDay(),
    factory: c.factories[0]?.id || '',
    model: c.models[0]?.id || '',
    dealer: action === 'dealerProfile' ? '' : w?.dealer_id || u?.dealer_id || c.dealers[0]?.id || '',
    frequency: '普通',
    kind: action === 'storeGrant' ? 'store' : grantForm ? 'warehouse' : w ? 'issue' : 'stockin',
    quantity: '1',
    template: '{model}-{year}-{seq}',
    digits: '6',
    months: '12',
    overLimit: '',
    overdue: '',
    credit: '0',
    term: '0',
    ...(record && modelForm ? modelFields(record) : {}),
    ...(record && dealerForm ? dealerFields(record) : {}),
    ...(record && grantForm ? { kind: record.kind, target: record.target ?? '', member: record.member ?? '',
      dispatcher: record.dispatcher ? 'yes' : '' } : {}),
  })
  const [files, setFiles] = useState<File[]>([]),
    [checks, setChecks] = useState<Record<string, Check>>({})
  const [items, setItems] = useState<Item[]>([{ name: '', required: true, photo: false }])
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [scanned, scan] = useState(false)
  const key = useRef(crypto.randomUUID()),
    lastBody = useRef(''),
    fileKeys = useRef(new WeakMap<File, string>())
  const model = c.models.find((r) => r.id === v.model)
  const visit = action === 'complete' && w?.kind === 'maintenance' ? w.id : ''
  const [draftReady, setDraftReady] = useState(false)
  const sent = useRef(false)
  useEffect(() => {
    if (!visit) return
    let active = true
    openDraft(c.actor, visit)
      .then((saved) => {
        if (!active) return
        if (saved && !saved.editing) {
          setError('该工单已经保存，请在离线记录中查看同步进度')
          return
        }
        if (saved) {
          key.current = saved.id as ReturnType<typeof crypto.randomUUID>
          setChecks(saved.answers)
          set((o) => ({ ...o, runs: saved.runs || '', minutes: saved.minutes || '' }))
        }
        setDraftReady(true)
      })
      .catch((e) => setError(msg(e)))
    return () => {
      active = false
    }
  }, [visit, c.actor])
  useEffect(() => {
    if (!draftReady || !visit || !u || sent.current || (!Object.keys(checks).length && !v.runs && !v.minutes))
      return
    void saveVisit({
      id: key.current,
      actor: c.actor,
      sn: u.serial_no,
      work: visit,
      answers: checks,
      runs: v.runs,
      minutes: v.minutes,
      created: new Date().toISOString(),
      editing: true,
    }).catch((e) => setError(msg(e)))
  }, [draftReady, visit, u, c.actor, checks, v.runs, v.minutes])
  function value(k: string) {
    return v[k] ?? ''
  }
  function change(k: string, x: string) {
    set((o) => ({ ...o, [k]: x }))
  }
  function input(k: string, title: string, type = 'text', required = true, fallback = '') {
    return (
      <label>
        {title}
        <input
          type={type}
          required={required}
          value={v[k] ?? fallback}
          onChange={(e) => change(k, e.target.value)}
          step={type === 'number' ? 'any' : undefined}
        />
      </label>
    )
  }
  function area(k: string, title: string, required = true) {
    return (
      <label>
        {title}
        <textarea required={required} value={value(k)} onChange={(e) => change(k, e.target.value)} />
      </label>
    )
  }
  function select(k: string, title: string, rows: { id: string; name: string }[], fallback?: string) {
    const selected = v[k] ?? fallback ?? ''
    return (
      <label>
        {title}
        <select
          required
          value={rows.some((r) => r.id === selected) ? selected : ''}
          onChange={(e) => change(k, e.target.value)}
        >
          <option value="">请选择</option>
          {rows.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
      </label>
    )
  }
  const options = (rs: Row[]) =>
    unq(rs).map((r) => ({ id: r.id, name: label(r) + (r.code ? ' · ' + r.code : '') }))
  const dealer = () => select('dealer', '渠道商', options(c.dealers))
  const factory = () => select('factory', '厂家组织', options(c.factories))
  const toggle = (k: string, title: string) => (
    <label className="asset-check">
      <input
        type="checkbox"
        checked={v[k] === 'yes'}
        onChange={(e) => change(k, e.target.checked ? 'yes' : '')}
      />
      {title}
    </label>
  )
  const media = (accept: string, title: string, required = false) => (
    <label>
      {title}（每份 ≤ 5 MB）
      <input
        type="file"
        multiple
        required={required}
        accept={accept}
        onChange={(e) => setFiles(Array.from(e.target.files || []))}
      />
    </label>
  )
  const risk = (k: string, title: string) => (
    <label>
      {title}
      <select value={value(k)} onChange={(e) => change(k, e.target.value)}>
        <option value="">待核实</option>
        <option value="true">是</option>
        <option value="false">否</option>
      </select>
    </label>
  )
  const modelField = select('model', '器械型号', options(c.models))
  function fillModel(id: string) {
    const m = c.models.find((r) => r.id === id)
    if (!m) return
    set((o) => ({ ...o, spec: '', load: '', dimensions: '', power: '', safety: '', ...modelFields(m) }))
  }
  const [configured, setConfigured] = useState(Boolean(record && modelForm))
  function checkAnswer(name: string, delta: Partial<Check>) {
    setChecks((old) => ({ ...old, [name]: { ...(old[name] ?? { result: '', photos: [] }), ...delta } }))
  }
  function evidence(file: File) {
    let id = fileKeys.current.get(file)
    if (!id) {
      id = crypto.randomUUID()
      fileKeys.current.set(file, id)
    }
    return { file, key: id }
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (files.some((f) => f.size > 5242880)) throw new Error('单份附件超过 5 MB')
      const body: Record<string, unknown> = {
        ...v,
        ...(u && action !== 'adopt' ? { sn: u.serial_no } : {}),
        ...(w ? { work: w.id } : {}),
      }
      if (modelForm && !configured) throw new Error('请先选择要维护的型号')
      if (modelForm && action !== 'modelSerial') {
        body.parameters = {
          ...model?.parameters,
          ...Object.fromEntries(['spec', 'load', 'dimensions', 'power', 'safety'].map(k => [k, value(k)])),
        }
        body.attachments = [
          ...(model?.attachments || []),
          ...(await Promise.all(files.map((f) => api.upload(f, evidence(f).key, { model: v.model })))),
        ]
      } else if (['repair', 'return', 'install', 'complete'].includes(action) && w?.kind !== 'maintenance') {
        body.media = await Promise.all(files.map((f) => api.upload(f, evidence(f).key, { sn: u?.serial_no })))
      }
      if (action === 'plan') body.items = items
      if (dealerForm && action !== 'dealerProfile') {
        for (const k of ['overLimit', 'overdue']) body[k] = v[k] === '' ? null : v[k] === 'true'
      }
      if (grantForm) {
        body.remove = v.remove === 'yes'
        body.dispatcher = v.dispatcher === 'yes'
      }
      body.stop = v.stop === 'yes'
      body.restore = v.restore === 'yes'
      if (action === 'complete' && w?.kind === 'maintenance') {
        if (!draftReady) throw new Error('请先完成已有现场记录的同步')
        if (!scanned) throw new Error('请先扫描本工单对应的器械')
        for (const item of w.checklist) {
          const answer = checks[item.name]
          if ((item.required && !answer?.result.trim()) || (item.photo && !answer?.photos.length))
            throw new Error('请补齐检查项：' + item.name)
          if (answer?.photos.some((p) => p.file.size > 5242880)) throw new Error('单张照片超过 5 MB')
        }
        sent.current = true
        await saveVisit({
          id: key.current,
          actor: c.actor,
          sn: u!.serial_no,
          work: w.id,
          answers: checks,
          runs: v.runs,
          minutes: v.minutes,
          created: new Date().toISOString(),
        })
        onDone({ offline: true })
        return
      }
      const encoded = JSON.stringify(body)
      if (lastBody.current && lastBody.current !== encoded) key.current = crypto.randomUUID()
      lastBody.current = encoded
      onDone(await api.action(grantForm ? 'grant' : action, key.current, body))
    } catch (e) {
      setError(msg(e))
    } finally {
      setBusy(false)
    }
  }
  let fields
  switch (action) {
    case 'model':
    case 'modelSpecs':
    case 'modelSerial':
      fields = (
        <>
          <label>
            器械型号
            <select
              required
              value={configured ? v.model : ''}
              onChange={(e) => {
                fillModel(e.target.value)
                setConfigured(true)
              }}
            >
              <option value="">请选择</option>
              {c.models.filter(row => action === 'model' || c.factories.some(factory => factory.id === row.org_id)).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
          {action !== 'modelSpecs' && <>
            {input('prefix', '发码前缀')}
            {input('template', '编码模板')}
            {input('digits', '流水位数', 'number')}
          </>}
          {action !== 'modelSerial' && <>
          {input('months', '保修月数', 'number')}
          {area('spec', '规格参数', false)}
          {input('load', '承重（kg）', 'text', false)}
          {input('dimensions', '尺寸（长 × 宽 × 高 / mm）', 'text', false)}
          {input('power', '功率（W）', 'text', false)}
          {input('safety', '安全等级', 'text', false)}
          {media('application/pdf,image/*', '追加说明书 / 合格证')}
          </>}
        </>
      )
      break
    case 'warehouse':
      fields = (
        <>
          {factory()}
          {input('name', '仓库名称')}
        </>
      )
      break
    case 'dealer':
    case 'dealerProfile':
    case 'dealerCredit':
      fields = (
        <>
          {action === 'dealer' && factory()}
          {action === 'dealer' && <label>
            读取现有档案
            <select value="" onChange={event => {
              const dealer = c.dealers.find(row => row.id === event.target.value)
              if (dealer) set(o => ({ ...o, ...dealerFields(dealer) }))
            }}>
              <option value="">新建</option>
              {c.dealers.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
            </select>
          </label>}
          {action !== 'dealerCredit' ? <>
            {action === 'dealerProfile' && select('factory', '所属厂家', options(record ? c.factories.filter(row => row.id === record.factory_id) : c.factories))}
            {input('name', '渠道商名称')}
            {input('region', '区域')}
            {input('tier', '层级')}
            {area('qualification', '资质资料')}
          </> : <label>渠道商<select value={v.dealer} required onChange={event => {
            const dealer = c.dealers.find(row => row.id === event.target.value)
            if (dealer) set(o => ({ ...o, ...dealerFields(dealer) }))
          }}>
            {c.dealers.filter(row => c.factories.some(factory => factory.id === row.factory_id)).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
          </select></label>}
          {action !== 'dealerProfile' && <>
          {input('credit', '授信额度', 'number')}
          {input('term', '合同账期（天）', 'number')}
          {risk('overLimit', '授信超额')}
          {risk('overdue', '账期逾期')}
          {(v.overLimit || v.overdue) && (
            <>
              {input('riskDate', '数据截至日期', 'date')}
              {input('riskSource', '财务数据依据')}
            </>
          )}
          </>}
        </>
      )
      break
    case 'grant':
    case 'staffGrant':
    case 'storeGrant':
      fields = (
        <>
          {action !== 'storeGrant' && select('kind', '授权类别', [
            { id: 'production', name: '生产赋码人员' },
            { id: 'warehouse', name: '仓库人员' },
            { id: 'dealer', name: '渠道人员' },
            ...(action === 'grant' ? [{ id: 'store', name: '渠道可交付门店' }] : []),
          ])}
          {select(
            'target',
            v.kind === 'production' ? '厂家' : v.kind === 'warehouse' ? '仓库' : '渠道商',
            options(v.kind === 'production' ? c.factories : v.kind === 'warehouse' ? c.warehouses : c.dealers)
          )}
          <label>
            {v.kind === 'store' ? '目标门店' : '员工账号'}
            <input
              required
              list="asset-members"
              value={value('member')}
              onChange={(e) => change('member', e.target.value)}
              placeholder="选取或输入已核对的 ID"
            />
            <datalist id="asset-members">
              {unq(v.kind === 'store' ? c.stores : c.accounts).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </datalist>
          </label>
          {v.kind === 'dealer' && toggle('dispatcher', '渠道负责人（计划、派单、配件入库）')}
          {toggle('remove', '撤销此项授权')}
        </>
      )
      break
    case 'mint':
      fields = (
        <>
          {modelField}
          {input('productionDate', '生产日期', 'date')}
          {input('batch', '出厂批次号')}
          {input('quantity', '数量（1–500）', 'number')}
        </>
      )
      break
    case 'adopt':
      fields = (
        <>
          {input('sn', '原器械 SN')}
          {dealer()}
          {input('warrantyStart', '有凭据的起保日', 'date', false)}
          {v.warrantyStart && (
            <>
              {input('months', '当时保修月数', 'number')}
              {area('evidence', '补录依据')}
            </>
          )}
        </>
      )
      break
    case 'reject':
    case 'voidCode':
    case 'sendBack':
      fields = area('reason', '原因')
      break
    case 'install':
      fields = (
        <>
          {select('gym', '目标门店', options(c.stores.filter((s) => s.dealer_id === u?.dealer_id)))}
          {input('date', '验收日期', 'date', true, localDay())}
          {area('record', '调试记录')}
          {media('image/jpeg,image/png,image/webp', '现场照片', true)}
        </>
      )
      break
    case 'book':
      fields = (
        <>
          <p>接收门店：{u?.gym_name}</p>
          {input('area', '场内区域')}
          {input('position', '点位编号')}
          {input('responsible', '责任人')}
        </>
      )
      break
    case 'enable':
    case 'meter':
      fields = (
        <>
          {input('frequency', '使用频次档')}
          {input('runs', '累计运行次数', 'number', false)}
          {input('minutes', '累计运行分钟', 'number', false)}
          {action === 'meter' && area('evidence', '表计来源或抄表凭据')}
        </>
      )
      break
    case 'repair':
    case 'return':
      fields = (
        <>
          <p>
            器械 {u?.serial_no} · {d?.warranty}
          </p>
          {area('description', '问题描述')}
          {media('image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime', '现场照片 / 视频')}
          {toggle('stop', '立即暂停训练')}
        </>
      )
      break
    case 'assign':
      fields = (
        <>
          {select(
            'technician',
            '维修 / 保养人员',
            options(c.staff.filter((r) => r.dealer_id === w?.dealer_id))
          )}
          {w?.kind !== 'maintenance' && toggle('stop', '暂停该器械训练')}
        </>
      )
      break
    case 'complete':
      fields =
        w?.kind === 'maintenance' ? (
          <>
            <Scan
              onRead={(s) => {
                if (s === u?.serial_no || s === d?.qr) {
                  scan(true)
                  setError('')
                } else setError('扫描的器械与工单不符')
              }}
            />
            <label>
              扫码头输入
              <input
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    const code = e.currentTarget.value.trim()
                    scan(code === u?.serial_no || code === d?.qr)
                    e.currentTarget.value = ''
                  }
                }}
              />
            </label>
            <p>{scanned ? '已核对器械' : '待扫描器械标签'}</p>
            {u?.meter_count != null && input('runs', '完工表计累计次数', 'number')}
            {u?.meter_minutes != null && input('minutes', '完工表计累计分钟', 'number')}
            {w.checklist.map((i) => (
              <fieldset key={i.name}>
                <legend>{i.name}</legend>
                <label>
                  检查结果
                  <input
                    required={i.required}
                    value={checks[i.name]?.result || ''}
                    onChange={(e) => checkAnswer(i.name, { result: e.target.value })}
                  />
                </label>
                <label>
                  {i.photo ? '必拍照片' : '照片'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    required={i.photo && !checks[i.name]?.photos.length}
                    onChange={(e) =>
                      checkAnswer(i.name, { photos: Array.from(e.target.files || []).map(evidence) })
                    }
                  />
                </label>
              </fieldset>
            ))}
          </>
        ) : (
          <>
            {area('record', '维修 / 退换处理记录')}
            {media('image/*,video/mp4', '完工凭据')}
          </>
        )
      break
    case 'accept':
    case 'rework':
      fields = (
        <>
          {area('record', '门店验收意见')}
          {action === 'accept' &&
            (w?.kind === 'return'
              ? input('replacement', '更换后 SN（仅退货可留空）', 'text', false)
              : toggle('restore', '验收合格并恢复训练'))}
        </>
      )
      break
    case 'part':
      fields = (
        <>
          {!w && dealer()}
          {select(
            'kind',
            '业务类型',
            (w ? ['issue', 'use', 'return'] : ['opening', 'stockin']).map((id, i) => ({
              id,
              name: (w ? ['领用', '实际更换', '余料退回'] : ['期初库存', '入库'])[i],
            }))
          )}
          {input('sku', '配件料号')}
          {!w && input('name', '配件名称')}
          {input('quantity', '数量', 'number')}
          {v.kind === 'use' && input('position', '实际更换部位')}
        </>
      )
      break
    case 'plan':
      fields = (
        <>
          {dealer()}
          <label>
            已有计划
            <select
              value={v.plan || ''}
              onChange={(e) => {
                const r = c.plans.find((x) => x.id === e.target.value)
                set((o) => ({
                  ...o,
                  plan: r?.id || '',
                  name: r?.name || '',
                  type: r?.machine_type || '',
                  frequency: r?.frequency || '普通',
                  days: String(r?.days ?? ''),
                  runs: String(r?.runs ?? ''),
                  minutes: String(r?.minutes ?? ''),
                }))
                setItems(r?.items || [{ name: '', required: true, photo: false }])
              }}
            >
              <option value="">新建计划</option>
              {c.plans
                .filter((r) => r.dealer_id === v.dealer)
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
            </select>
          </label>
          {input('name', '计划名称')}
          {select(
            'type',
            '器械类型',
            [
              'treadmill',
              'rower',
              'ski',
              'bike',
              'sled',
              'rep',
              'spin',
              'elliptical',
              'upright',
              'stair',
            ].map((id, i) => ({
              id,
              name: [
                '跑步机',
                '划船机',
                '滑雪机',
                '单车',
                '雪橇',
                '计次器',
                '动感单车',
                '椭圆机',
                '立式单车',
                '登阶机',
              ][i],
            }))
          )}
          {input('frequency', '使用频次档')}
          {input('days', '固定周期（天）', 'number', false)}
          {input('runs', '运行次数阈值', 'number', false)}
          {input('minutes', '运行分钟阈值', 'number', false)}
          {items.map((item, i) => (
            <fieldset key={i}>
              <legend>检查项 {i + 1}</legend>
              <input
                aria-label="检查项名称"
                required
                value={item.name}
                onChange={(e) =>
                  setItems(items.map((v, n) => (n === i ? { ...v, name: e.target.value } : v)))
                }
              />
              {(['required', 'photo'] as const).map((k) => (
                <label className="asset-check" key={k}>
                  <input
                    type="checkbox"
                    checked={item[k]}
                    onChange={(e) =>
                      setItems(items.map((v, n) => (n === i ? { ...v, [k]: e.target.checked } : v)))
                    }
                  />
                  {k === 'photo' ? '必拍照片' : '必填结果'}
                </label>
              ))}
              <button
                type="button"
                disabled={items.length === 1}
                onClick={() => setItems(items.filter((_, n) => i !== n))}
              >
                移除
              </button>
            </fieldset>
          ))}
          <button
            type="button"
            onClick={() => setItems([...items, { name: '', required: true, photo: false }])}
          >
            添加检查项
          </button>
        </>
      )
      break
    default:
      fields = <p>{u?.serial_no}</p>
  }
  return (
    <form ref={formRef} className="asset-form" onSubmit={submit}>
      <h3>{titles[action]}</h3>
      {fields}
      {error && <p role="alert">{error}</p>}
      <footer>
        <button type="button" onClick={onCancel}>
          取消
        </button>
        <button className="primary" disabled={busy}>
          {busy ? '正在保存…' : '确认提交'}
        </button>
      </footer>
    </form>
  )
}
