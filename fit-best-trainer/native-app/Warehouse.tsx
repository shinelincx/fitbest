import { randomUUID } from 'expo-crypto'
import { useEffect, useRef, useState } from 'react'
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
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
  constructor(readonly status: number, message: string) { super(message) }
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
    : <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
      <Pressable accessibilityRole="button" style={styles.button} onPress={onClose}><Text>‹ 返回</Text></Pressable>
      <Text accessibilityRole="header" style={styles.title}>仓储员工登录</Text>
      <TextInput style={styles.input} accessibilityLabel="员工手机号" placeholder="员工手机号" value={phone} onChangeText={setPhone}
        keyboardType="phone-pad" autoComplete="username" />
      <TextInput style={styles.input} accessibilityLabel="密码" placeholder="密码" value={password} onChangeText={setPassword} secureTextEntry />
      {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
      <Pressable accessibilityRole="button" style={styles.primary} disabled={busy || !phone || !password}
        onPress={() => void login()}><Text style={styles.white}>登录</Text></Pressable>
    </ScrollView>
}

function Stocktake({ staff, signOut, onClose }: { staff: Staff; signOut: () => void; onClose: () => void }) {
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
  return <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
    <View style={styles.row}>
      <Pressable accessibilityRole="button" style={styles.button} onPress={onClose} disabled={busy}><Text>‹ 返回</Text></Pressable>
      <Pressable accessibilityRole="button" style={styles.button} onPress={signOut} disabled={busy}><Text>切换员工</Text></Pressable>
    </View>
    <Text accessibilityRole="header" style={styles.title}>仓储作业</Text>
    <Text>{staff.admin.name}</Text>
    <View style={styles.card}>
      <Text>业务</Text><View style={styles.row}>
        {(Object.keys(kinds) as Kind[]).map(kind => <Pressable key={kind} accessibilityRole="radio"
          accessibilityState={{ checked: draft.kind === kind }} style={[styles.button, draft.kind === kind && styles.selected]}
          disabled={immutable} onPress={() => edit({ kind, dealer: '' })}><Text>{kinds[kind]}</Text></Pressable>)}
      </View>
      <Text>仓库</Text><View style={styles.row}>{catalog.warehouses.map(item => <Pressable key={item.id} accessibilityRole="radio"
        accessibilityState={{ checked: draft.warehouse === item.id }} disabled={immutable}
        style={[styles.button, draft.warehouse === item.id && styles.selected]} onPress={() => edit({ warehouse: item.id, dealer: '' })}><Text>{item.name}</Text></Pressable>)}</View>
      <Text>{draft.kind === 'sale' ? '销售日期' : '入库日期'}</Text>
      <TextInput accessibilityLabel="作业日期" style={styles.input} editable={!immutable} value={draft.date}
        onChangeText={date => edit({ date })} placeholder="YYYY-MM-DD" />
      {draft.kind === 'inbound' && <TextInput accessibilityLabel="生产批次号" style={styles.input} editable={!immutable}
        value={draft.batch} onChangeText={batch => edit({ batch })} placeholder="生产批次号" />}
      {draft.kind === 'sale' && <View style={styles.row}>
        <Text>收货渠道商</Text>{dealers.map(item => <Pressable key={item.id} accessibilityRole="radio" disabled={immutable}
          accessibilityState={{ checked: draft.dealer === item.id }} style={[styles.button, draft.dealer === item.id && styles.selected]}
          onPress={() => edit({ dealer: item.id })}><Text>{item.name}{item.over_limit || item.overdue ? ' · 风险提示' : ''}</Text></Pressable>)}
      </View>}
    </View>
    <View style={styles.card}>
      <Text>扫码清单 · {draft.codes.length} 台</Text>
      <TextInput accessibilityLabel="器械标签" style={styles.input} value={code} editable={!immutable} onChangeText={setCode} placeholder="输入标签或序列号" />
      <View style={styles.row}>
        <Pressable accessibilityRole="button" style={styles.button} disabled={immutable} onPress={() => setScanning(true)}><Text>扫码添加</Text></Pressable>
        <Pressable accessibilityRole="button" style={styles.button} disabled={immutable || !code.trim()} onPress={() => add(code)}><Text>加入清单</Text></Pressable>
      </View>
      {draft.codes.map(item => <View style={styles.row} key={item}><Text>{item}{issues[item] ? ' · ' + issues[item] : ''}</Text>
        <Pressable accessibilityRole="button" style={styles.button} disabled={immutable}
          onPress={() => edit({ codes: draft.codes.filter(other => other !== item) })}><Text>移除</Text></Pressable></View>)}
    </View>
    {!!message && <Text accessibilityLiveRegion="polite">{message}</Text>}
    <Pressable accessibilityRole="button" style={styles.primary} disabled={busy || !allowed} onPress={() => {
      if (!checked && !draft.pending) { void submit(); return }
      Alert.alert('确认整单过账？', `${kinds[draft.kind]} · ${draft.codes.length} 台`, [
        { text: '取消', style: 'cancel' },
        { text: '确认过账', onPress: () => void submit() },
      ])
    }}><Text style={styles.white}>{draft.pending ? '重试过账' : checked ? '确认并过账' : '校验清单'}</Text></Pressable>
  </ScrollView>
}

const styles = StyleSheet.create({
  page: { padding: 20, paddingBottom: 32, gap: 12 },
  title: { fontSize: 24, fontWeight: '700', color: '#0e0f11' },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 14, gap: 8 },
  button: { minHeight: 44, borderRadius: 8, backgroundColor: '#eef0f3', paddingHorizontal: 10, justifyContent: 'center', alignSelf: 'flex-start' },
  selected: { backgroundColor: '#fff0e9' },
  input: { minHeight: 44, borderRadius: 8, borderColor: '#e1e4e9', borderWidth: 1, padding: 10 },
  primary: { minHeight: 44, borderRadius: 8, backgroundColor: '#0e0f11', alignItems: 'center', justifyContent: 'center' },
  white: { color: '#fff', fontWeight: '700' },
  error: { color: '#b42318' },
})
