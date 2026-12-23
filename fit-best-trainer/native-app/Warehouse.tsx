import ScanLine from 'lucide-react-native/icons/scan-line'
import X from 'lucide-react-native/icons/x'
import { useTranslation } from 'react-i18next'
import { detailStyles as d } from './DetailUI'
import { ServicePage, ServiceBrand, ServiceButton } from './ServiceUI'
import { randomUUID } from 'expo-crypto'
import { useEffect, useRef, useState } from 'react'
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { apiBase, fetchApi } from '../src/api/clientPlatform'
import { loadJSON } from '../src/utils/storage'
import { localData } from '../src/platform/localData'
import NativeCamera from './NativeCamera'

type Staff = { token: string; admin: { id: string; name: string } }
type Site = { id: string; name: string; factory_id: string }
type Dealer = Site & { over_limit: boolean | null; overdue: boolean | null }
type Catalog = { warehouses: Site[]; dealers: Dealer[] }
type Unit = { serial_no: string; stage: string; warehouse_id: string | null; factory_id: string; batch: string }
type Kind = 'inbound' | 'sale' | 'returnStock'
type Draft = { id: string; kind: Kind; warehouse: string; dealer: string; date: string; batch: string; codes: string[]; pending?: boolean }

const kinds: Record<Kind, string> = { inbound: '成品入库', sale: '销售出库', returnStock: '拒收退回入库' }
const stages = { inbound: 'coded', sale: 'stored', returnStock: 'rejected' }
const fresh = (): Draft => ({
  id: randomUUID(), kind: 'inbound', warehouse: '', dealer: '', batch: '', codes: [],
  date: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10),
})

class WarehouseError extends Error {
  readonly status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

async function call<T>(path: string, token?: string, body?: unknown, key?: string) {
  const controller = new AbortController()
  const deadline = setTimeout(() => controller.abort(), 25_000)
  try {
    const response = await fetchApi(apiBase + path, {
      method: body ? 'POST' : 'GET',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(key ? { 'Idempotency-Key': key } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
    const data = await response.json()
    if (!response.ok) throw new WarehouseError(response.status, data?.message ?? `请求失败 ${response.status}`)
    return data as T
  } finally {
    clearTimeout(deadline)
  }
}

export default function Warehouse({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const [staff, setStaff] = useState<Staff>()
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function login() {
    if (busy) return
    setBusy(true)
    setError('')
    try { setStaff(await call<Staff>('/admin/auth/login', undefined, { phone: phone.trim(), password })); setPassword('') }
    catch (reason) { setError(reason instanceof Error ? reason.message : '员工登录失败。') }
    finally { setBusy(false) }
  }

  return staff ? <Stocktake key={staff.admin.id} staff={staff} signOut={() => setStaff(undefined)} onClose={onClose} />
    : <ServicePage title={t('仓储员工登录')} onBack={onClose} disabled={busy}>
      <ServiceBrand />
      <View style={d.card}>
        <Text style={styles.label}>{t('员工手机号')}</Text>
        <TextInput style={d.input} accessibilityLabel={t('员工手机号')} value={phone} onChangeText={setPhone} editable={!busy}
          keyboardType="phone-pad" autoComplete="username" />
        <Text style={styles.label}>{t('密码')}</Text>
        <TextInput style={d.input} accessibilityLabel={t('密码')} value={password} onChangeText={setPassword}
          secureTextEntry editable={!busy} autoComplete="current-password" />
        {!!error && <Text accessibilityLiveRegion="polite" style={d.error}>{t(error)}</Text>}
      </View>
      <ServiceButton disabled={busy || !phone || !password} onPress={() => void login()} label={t('登录')} />
    </ServicePage>
}

function Stocktake({ staff, signOut, onClose }: { staff: Staff; signOut: () => void; onClose: () => void }) {
  const { t } = useTranslation()
  const key = 'warehouse.' + staff.admin.id + '.draft'
  const [catalog, setCatalog] = useState<Catalog>({ warehouses: [], dealers: [] })
  const [draft, setDraft] = useState(() => loadJSON(key, fresh()))
  const [scanning, setScanning] = useState(false)
  const [code, setCode] = useState('')
  const [message, setMessage] = useState('')
  const [checked, setChecked] = useState(false)
  const [issues, setIssues] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const working = useRef(false)
  const warehouse = catalog.warehouses.find(item => item.id === draft.warehouse)
  const dealers = catalog.dealers.filter(item => item.factory_id === warehouse?.factory_id)
  const selectedDealer = dealers.find(item => item.id === draft.dealer)
  const allowed = !!warehouse && !!draft.codes.length && /^\d{4}-\d{2}-\d{2}$/.test(draft.date)
    && (draft.kind !== 'inbound' || !!draft.batch.trim()) && (draft.kind !== 'sale' || !!selectedDealer)

  useEffect(() => {
    let open = true
    void call<Catalog>('/admin/assets/context', staff.token)
      .then(data => { if (open) setCatalog(data) })
      .catch(reason => { if (open) setMessage(reason instanceof Error ? reason.message : '仓储权限信息加载失败。') })
    return () => { open = false }
  }, [staff.token])

  function store(value: Draft) {
    localData.setItem(key, JSON.stringify(value))
    setDraft(value)
  }

  function edit(patch: Partial<Draft>) {
    if (draft.pending || working.current) return
    try {
      store({ ...draft, ...patch, id: randomUUID() })
      setChecked(false)
      setIssues({})
    } catch { setMessage('清单无法保存到本机。') }
  }

  function add(value: string) {
    const entry = value.trim()
    setScanning(false)
    if (!entry) return
    if (draft.codes.includes(entry)) { setMessage('此标签已在清单中'); return }
    if (draft.codes.length >= 500) { setMessage('每单最多 500 台'); return }
    edit({ codes: [...draft.codes, entry] })
    setCode('')
  }

  async function submit() {
    if (working.current || !allowed) return
    working.current = true
    setBusy(true)
    setMessage('')
    try {
      if (!checked && !draft.pending) {
        const failures: Record<string, string> = {}
        const normalized = new Set<string>()
        for (const input of draft.codes) {
          try {
            const { unit } = await call<{ unit: Unit }>('/admin/assets/lookup?code=' + encodeURIComponent(input), staff.token)
            if (normalized.has(unit.serial_no)) continue
            normalized.add(unit.serial_no)
            if (unit.stage !== stages[draft.kind]) failures[unit.serial_no] = '器械状态不符'
            else if (unit.factory_id !== warehouse?.factory_id || (draft.kind !== 'inbound' && unit.warehouse_id !== draft.warehouse)) {
              failures[unit.serial_no] = '仓库不符'
            } else if (draft.kind === 'inbound' && unit.batch !== draft.batch.trim()) failures[unit.serial_no] = '生产批次不符'
          } catch (reason) {
            failures[input] = reason instanceof Error ? reason.message : '标签核对失败'
            normalized.add(input)
          }
        }
        store({ ...draft, codes: [...normalized] })
        setIssues(failures)
        setChecked(!Object.keys(failures).length)
        setMessage(Object.keys(failures).length ? '请纠正或移除异常行' : `已核对 ${normalized.size} 台，可整单过账`)
        return
      }
      store({ ...draft, pending: true })
      const result = await call<{ quantity: number }>('/admin/assets/actions/' + draft.kind,
        staff.token, { warehouse: draft.warehouse, dealer: draft.dealer, batch: draft.batch.trim(), date: draft.date, sns: draft.codes }, draft.id)
      store(fresh())
      setChecked(false)
      setIssues({})
      setMessage(`已过账 ${result.quantity} 台`)
    } catch (reason) {
      if (reason instanceof WarehouseError && reason.status >= 400 && reason.status < 500) {
        try { store({ ...draft, pending: false }) } catch { /* The previous pending key remains available for retry. */ }
        setChecked(false)
      }
      setMessage(reason instanceof Error ? reason.message : '操作失败，请重试。')
    } finally {
      working.current = false
      setBusy(false)
    }
  }

  if (scanning) return <NativeCamera mode="scan" inventory onClose={() => setScanning(false)} onScan={add} />
  const immutable = busy || Boolean(draft.pending)
  return <ServicePage title={t('仓储作业')} onBack={onClose} disabled={busy}
    right={<ServiceButton label={t('切换员工')} kind="link" disabled={busy} onPress={signOut} />}>
    <View style={d.card}>
      <View style={styles.row}>
        <Text style={[d.section, styles.grow]}>{t('业务')}</Text><Text style={d.muted}>{staff.admin.name}</Text>
      </View>
      <View style={styles.choices}>
        {(Object.keys(kinds) as Kind[]).map(kind => <Choice key={kind} selected={draft.kind === kind} label={t(kinds[kind])}
          disabled={immutable} onPress={() => edit({ kind, dealer: '' })} />)}
      </View>
      <Text style={styles.label}>{t('仓库')}</Text>
      <View style={styles.choices}>
        {catalog.warehouses.map(item => <Choice key={item.id} selected={draft.warehouse === item.id} label={item.name}
          disabled={immutable} onPress={() => edit({ warehouse: item.id, dealer: '' })} />)}
      </View>
      <Text style={styles.label}>{t(draft.kind === 'sale' ? '销售日期' : '入库日期')}</Text>
      <TextInput accessibilityLabel={t('作业日期')} style={d.input} editable={!immutable} value={draft.date}
        onChangeText={date => edit({ date })} placeholder="YYYY-MM-DD" />
      {draft.kind === 'inbound' && <TextInput accessibilityLabel={t('生产批次号')} style={d.input} editable={!immutable}
        value={draft.batch} onChangeText={batch => edit({ batch })} placeholder={t('生产批次号')} />}
      {draft.kind === 'sale' && <>
        <Text style={styles.label}>{t('收货渠道商')}</Text>
        <View style={styles.choices}>
          {dealers.map(item => <Choice key={item.id} selected={draft.dealer === item.id}
            label={item.name + (item.over_limit || item.overdue ? ' · ' + t('风险提示') : '')}
            disabled={immutable} onPress={() => edit({ dealer: item.id })} />)}
        </View>
      </>}
    </View>
    <View style={d.card}>
      <View style={styles.row}>
        <Text style={[d.section, styles.grow]}>{t('扫码清单')} · {draft.codes.length} {t('台')}</Text>
        <Pressable accessibilityRole="button" style={styles.scan} disabled={immutable} onPress={() => setScanning(true)}>
          <ScanLine size={19} color="#fb2637" /><Text style={styles.red}>{t('扫码添加')}</Text>
        </Pressable>
      </View>
      <View style={styles.row}>
        <TextInput accessibilityLabel={t('器械标签')} style={[d.input, styles.grow]} value={code} editable={!immutable} onChangeText={setCode}
          placeholder={t('输入标签或序列号')} />
        <ServiceButton kind="link" disabled={immutable || !code.trim()} label={t('加入清单')} onPress={() => add(code)} />
      </View>
      {draft.codes.map(item => <View style={styles.item} key={item}>
        <View style={styles.grow}>
          <Text style={styles.label}>{item}</Text>
          {!!issues[item] && <Text style={d.error}>{t(issues[item])}</Text>}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={t('移除')} style={styles.remove} disabled={immutable}
          onPress={() => edit({ codes: draft.codes.filter(other => other !== item) })}><X size={18} color="#858789" /></Pressable>
      </View>)}
    </View>
    {!!message && <Text accessibilityLiveRegion="polite" style={d.muted}>{t(message)}</Text>}
    <ServiceButton label={t(draft.pending ? '重试过账' : checked ? '确认并过账' : '校验清单')} disabled={busy || !allowed} onPress={() => {
      if (!checked && !draft.pending) { void submit(); return }
      Alert.alert(t('确认整单过账？'), `${t(kinds[draft.kind])} · ${draft.codes.length} ${t('台')}`, [
        { text: t('取消'), style: 'cancel' },
        { text: t('确认过账'), onPress: () => void submit() },
      ])
    }} />
  </ServicePage>
}

function Choice({ selected, label, onPress, disabled }: { selected: boolean; label: string; onPress: () => void; disabled: boolean }) {
  return <Pressable accessibilityRole="radio" accessibilityState={{ checked: selected }}
    style={[styles.choice, selected && styles.selected]} disabled={disabled} onPress={onPress}>
    <Text style={[styles.label, selected && styles.red]}>{label}</Text>
  </Pressable>
}

const styles = StyleSheet.create({
  choice: { minHeight: 44, borderRadius: 11, paddingHorizontal: 12, paddingVertical: 9, justifyContent: 'center', backgroundColor: '#f4f5f6' },
  choices: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  selected: { backgroundColor: '#fff0f1' },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  label: { fontSize: 14, color: '#141518', fontWeight: '500' },
  red: { color: '#e72236', fontWeight: '600' },
  grow: { flex: 1, gap: 5 },
  scan: { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 6 },
  item: { flexDirection: 'row', gap: 12, alignItems: 'center', borderTopWidth: 1, borderColor: '#eee', paddingTop: 8 },
  remove: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
})
