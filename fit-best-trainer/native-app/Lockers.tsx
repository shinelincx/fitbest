import { randomUUID } from 'expo-crypto'
import { useEffect, useRef, useState } from 'react'
import { Alert, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { getAccessUserId, request } from '../src/api/client'
import { nextStorageWindow } from '../src/api/lockerWindow'
import { time, type Booking } from '../src/api/storeReservationModel'
import { isCloudAuthed } from '../src/utils/auth'
import { useCloudQuery } from './useCloudQuery'

const api = '/me/lockers'
const labels = { mine: '我在使用', available: '空闲', occupied: '使用中', unavailable: '暂不可用' }
const colors = { mine: '#fff0e9', available: '#e1f5ea', occupied: '#deedff', unavailable: '#eef0f3' }
const openLabels: Record<string, string> = {
  pending: '正在确认开柜结果', opened: '已开柜', not_opened: '柜门未打开',
  unknown: '开柜结果待核实', acknowledged: '柜机已受理开柜',
}

type Gym = { id: string; name: string; can_store: boolean }
type Box = {
  id: string; cabinet: string; lockNo: number; state: keyof typeof labels; useId: string | null
  online: boolean; gymActive: boolean; contact: string; lastKind: string | null; lastResult: string | null
  lockTelemetry?: boolean
}
type Detail = { gym: Gym; canStore: boolean; boxes: Box[] }
type Action = 'deposit' | 'add' | 'pickup'

export default function Lockers({ initialGym, onClose, onLogin, onReserve }: {
  initialGym?: string; onClose: () => void; onLogin: () => void; onReserve: () => void
}) {
  const userId = isCloudAuthed() ? getAccessUserId() : null
  const [gymId, setGymId] = useState(initialGym)
  const [showGyms, setShowGyms] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [release, setRelease] = useState<string>()
  const working = useRef(false)
  const retry = useRef<{ path: string; id: string } | undefined>(undefined)
  const gyms = useCloudQuery<Gym[]>(api, userId)
  const gym = gyms.data?.find(item => item.id === gymId) ?? gyms.data?.[0]
  const detail = useCloudQuery<Detail>(gym ? api + '/gyms/' + encodeURIComponent(gym.id) : undefined, userId)
  const bookings = useCloudQuery<Booking[]>('/me/store-reservations', userId)

  useEffect(() => {
    if (!gym || busy) return
    const timer = setInterval(detail.refresh, 20_000)
    return () => clearInterval(timer)
  }, [gym?.id, busy, detail.refresh])

  const own = detail.data?.boxes.find(box => box.state === 'mine')
  const window = gym && nextStorageWindow(bookings.data ?? [], gym.id, Date.now())
  const groups = new Map<string, Box[]>()
  for (const box of detail.data?.boxes ?? []) {
    const group = groups.get(box.cabinet) ?? []
    group.push(box)
    groups.set(box.cabinet, group)
  }

  async function perform(task: () => Promise<void>) {
    if (working.current) return
    working.current = true
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await task()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '储物柜操作失败，请重试。')
    } finally {
      working.current = false
      setBusy(false)
      detail.refresh()
    }
  }

  async function finish(useId: string) {
    if (!userId) return
    await request(api + '/uses/' + encodeURIComponent(useId) + '/finish', { method: 'POST', userId })
    setRelease(undefined)
    retry.current = undefined
    setNotice('已结束使用，箱格已释放')
  }

  function open(box: Box, action: Action) {
    if (!userId || !gym || !box.online || !box.gymActive) return
    if ((action === 'deposit' || action === 'add') && !detail.data?.canStore) return
    if (action !== 'deposit' && !box.useId) return
    const path = action === 'deposit' ? `${api}/gyms/${encodeURIComponent(gym.id)}/boxes/${encodeURIComponent(box.id)}/deposit`
      : `${api}/uses/${encodeURIComponent(box.useId ?? '')}/${action}`
    void perform(async () => {
      const id = retry.current?.path === path ? retry.current.id : randomUUID()
      retry.current = { path, id }
      if (action === 'add') setRelease(undefined)
      const result = await request<{ result: string }>(path, { method: 'POST', userId, body: { requestId: id } })
      if (result.result !== 'pending') retry.current = undefined
      if (action === 'pickup' && box.lockTelemetry === false && box.useId
        && (result.result === 'opened' || result.result === 'acknowledged')) {
        setRelease(box.useId)
        setNotice('柜机已响应，正在核对箱格是否空闲')
        await finish(box.useId)
      } else setNotice(openLabels[result.result] ?? '开柜结果待核实')
    })
  }

  return <ScrollView contentContainerStyle={styles.page}
    refreshControl={<RefreshControl refreshing={gyms.loading || detail.loading} onRefresh={() => { gyms.refresh(); detail.refresh(); bookings.refresh() }} />}>
    <Pressable accessibilityRole="button" style={styles.action} onPress={onClose} disabled={busy}><Text>‹ 返回</Text></Pressable>
    <Text accessibilityRole="header" style={styles.title}>门店储物柜</Text>
    {!userId && <Pressable accessibilityRole="button" style={styles.action} onPress={onLogin}><Text>先登录 FitBest</Text></Pressable>}
    {gym && <Pressable accessibilityRole="button" style={styles.card} disabled={busy} onPress={() => setShowGyms(true)}>
      <Text style={styles.muted}>当前门店</Text><Text style={styles.name}>{gym.name}　›</Text>
    </Pressable>}
    {!!(error || gyms.error || detail.error) && <Text accessibilityLiveRegion="polite" style={styles.error}>{error || gyms.error || detail.error}</Text>}
    {!!notice && <Text accessibilityLiveRegion="polite" style={styles.muted}>{notice}</Text>}
    {own && <View style={styles.card}>
      <Text style={styles.name}>{own.cabinet}</Text>
      <Text style={styles.title}>{own.lockNo}</Text>
      <Text style={styles.muted}>我的箱格</Text>
      {own.lastResult && <Text style={styles.muted}>{openLabels[own.lastResult] ?? '已登记现场处置'}</Text>}
      {(!own.online || !own.gymActive) && <Text style={styles.error}>柜机暂不可远程开柜，请联系门店。</Text>}
      <View style={styles.row}>
        {detail.data?.canStore && release !== own.useId && <Pressable accessibilityRole="button" style={styles.action}
          disabled={busy || !own.online || !own.gymActive} onPress={() => open(own, 'add')}><Text>继续存物 / 补放</Text></Pressable>}
        {release && release === own.useId ? <Pressable accessibilityRole="button" style={styles.primary} disabled={busy}
          onPress={() => void perform(() => finish(release))}><Text style={styles.white}>重新核对箱格</Text></Pressable>
          : <Pressable accessibilityRole="button" style={styles.primary} disabled={busy || !own.online || !own.gymActive}
            onPress={() => open(own, 'pickup')}><Text style={styles.white}>{own.lockTelemetry === false ? '取出' : '取物开柜'}</Text></Pressable>}
      </View>
      {own.lockTelemetry !== false && own.lastKind === 'pickup' && own.lastResult === 'opened' && own.useId &&
        <Pressable accessibilityRole="button" style={styles.action} disabled={busy} onPress={() => {
          const id = own.useId
          if (id) void perform(() => finish(id))
        }}><Text>确认已取完并关门</Text></Pressable>}
      {!!own.contact && <Text style={styles.muted}>联系门店 · {own.contact}</Text>}
    </View>}
    {userId && <>
      <Text style={styles.muted}>存物规则 · 从预约可入场时起至预约结束前可存物，结束后仍可取物。</Text>
      {window ? <Text style={styles.name}>最近可存时间段 · {time(new Date(window.opensAt).toISOString(), window.timezone)}
        {' – '}{time(new Date(window.endsAt).toISOString(), window.timezone)}</Text>
        : <View style={styles.row}>
          <Text style={styles.muted}>若需使用，请提前预约门店</Text>
          <Pressable accessibilityRole="button" style={styles.action} onPress={onReserve}><Text>去预约 ›</Text></Pressable>
        </View>}
    </>}
    {[...groups].map(([cabinet, boxes]) => <View style={styles.card} key={cabinet}>
      <View style={styles.row}><Text style={styles.name}>{cabinet}</Text>
        <Text style={styles.muted}>空闲 · {boxes.filter(item => item.state === 'available').length}</Text></View>
      <View style={styles.grid}>{boxes.map(box => <View key={box.id} style={[styles.box, { backgroundColor: colors[box.state] }]}>
        <Text style={styles.name}>{box.lockNo} · {labels[box.state]}</Text>
        {box.state === 'available' && detail.data?.canStore && !own && box.online && box.gymActive && <Pressable accessibilityRole="button"
          style={styles.action} disabled={busy} onPress={() => Alert.alert('确认存物？', `${cabinet} · ${box.lockNo} 号箱格`, [
            { text: '取消', style: 'cancel' }, { text: '确认开柜', onPress: () => open(box, 'deposit') },
          ])}><Text>存物</Text></Pressable>}
      </View>)}</View>
    </View>)}
    {detail.data?.boxes.length === 0 && <Text style={styles.muted}>该门店暂无可用箱格。</Text>}
    {showGyms && <Modal transparent visible onRequestClose={() => setShowGyms(false)}>
      <View style={styles.overlay}><View style={styles.dialog}>
        <Text accessibilityRole="header" style={styles.title}>选择门店</Text>
        <ScrollView>{gyms.data?.map(item => <Pressable accessibilityRole="radio" accessibilityState={{ checked: gym?.id === item.id }}
          key={item.id} style={styles.action}
          onPress={() => {
            setGymId(item.id); setShowGyms(false); setError(''); setNotice(''); setRelease(undefined); retry.current = undefined
          }}><Text style={styles.name}>{item.name}</Text></Pressable>)}</ScrollView>
        <Pressable accessibilityRole="button" style={styles.action} onPress={() => setShowGyms(false)}><Text>关闭</Text></Pressable>
      </View></View>
    </Modal>}
  </ScrollView>
}

const styles = StyleSheet.create({
  page: { padding: 20, paddingBottom: 32, gap: 12 },
  title: { fontSize: 24, fontWeight: '700', color: '#0e0f11' },
  name: { fontWeight: '600', color: '#0e0f11' },
  muted: { color: '#6b7280' },
  error: { color: '#b42318' },
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 14, gap: 8 },
  action: { minHeight: 44, paddingHorizontal: 10, justifyContent: 'center', alignSelf: 'flex-start', backgroundColor: '#eef0f3', borderRadius: 8 },
  primary: { minHeight: 44, paddingHorizontal: 14, justifyContent: 'center', backgroundColor: '#0e0f11', borderRadius: 8 },
  white: { color: '#fff', fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  box: { width: '47%', minHeight: 52, padding: 10, borderRadius: 8, gap: 4 },
  overlay: { flex: 1, justifyContent: 'center', padding: 20, backgroundColor: '#0008' },
  dialog: { padding: 18, gap: 12, backgroundColor: '#fff', maxHeight: '50%', borderRadius: 16 },
})
