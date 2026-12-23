import LockKeyhole from 'lucide-react-native/icons/lock-keyhole'
import MapPin from 'lucide-react-native/icons/map-pin'
import Check from 'lucide-react-native/icons/check'
import { useTranslation } from 'react-i18next'
import { detailStyles as d } from './DetailUI'
import { ServicePage, ServiceButton, ServiceRow, ServiceSheet, ServiceState } from './ServiceUI'
import { randomUUID } from 'expo-crypto'
import { useEffect, useRef, useState } from 'react'
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native'
import { getAccessUserId, request } from '../src/api/client'
import { nextStorageWindow } from '../src/api/lockerWindow'
import { time, type Booking } from '../src/api/storeReservationModel'
import { isCloudAuthed } from '../src/utils/auth'
import { useCloudQuery } from './useCloudQuery'
import { pendingReleaseId, pickupAccepted } from './lockerRelease'

const api = '/me/lockers'
const labels = { mine: '我在使用', available: '空闲', occupied: '使用中', unavailable: '暂不可用' }
const colors = { mine: '#ffeff1', available: '#e0f9ef', occupied: '#e6f3ff', unavailable: '#f3f4f5' }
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
  const { t } = useTranslation()
  const userId = isCloudAuthed() ? getAccessUserId() : null
  const [gymId, setGymId] = useState(initialGym)
  const [showGyms, setShowGyms] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(Date.now)
  const [release, setRelease] = useState<string>()
  const working = useRef(false)
  const retry = useRef<{ path: string; id: string } | undefined>(undefined)
  const gyms = useCloudQuery<Gym[]>(api, userId)
  const gym = gyms.data?.find(item => item.id === gymId) ?? gyms.data?.[0]
  const detail = useCloudQuery<Detail>(gym ? api + '/gyms/' + encodeURIComponent(gym.id) : undefined, userId)
  const refreshDetail = detail.refresh
  const bookings = useCloudQuery<Booking[]>('/me/store-reservations', userId)

  useEffect(() => {
    if (!gym || busy) return
    const timer = setInterval(() => {
      setNow(Date.now())
      refreshDetail()
    }, 20_000)
    return () => clearInterval(timer)
  }, [gym, busy, refreshDetail])

  const own = detail.data?.boxes.find(box => box.state === 'mine')
  const retryRelease = pendingReleaseId(own, release)
  const window = gym && nextStorageWindow(bookings.data ?? [], gym.id, now)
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
      refreshDetail()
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
    if (retryRelease) return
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
      if (action === 'pickup' && box.lockTelemetry === false && box.useId && pickupAccepted(result.result)) {
        setRelease(box.useId)
        setNotice('柜机已响应，正在核对箱格是否空闲')
        await finish(box.useId)
      } else setNotice(openLabels[result.result] ?? '开柜结果待核实')
    })
  }

  const icon = <LockKeyhole size={36} color="#fb2637" />
  const failure = error || gyms.error || detail.error || bookings.error
  const offline = busy || !own?.online || !own.gymActive
  return <ServicePage title={t('门店储物柜')} disabled={busy} onBack={onClose} refreshing={gyms.loading || detail.loading}
    onRefresh={() => { setNow(Date.now()); gyms.refresh(); refreshDetail(); bookings.refresh() }}>
    {!userId && <ServiceState icon={icon} title={t('门店储物柜')} onLogin={onLogin} />}
    {gym && <View style={styles.group}>
      <ServiceRow label={t('当前门店')} icon={<MapPin size={21} color="#fb2637" />} value={gym.name} disabled={busy} onPress={() => setShowGyms(true)} />
    </View>}
    {!!failure && <Text accessibilityLiveRegion="polite" style={d.error}>{t(failure)}</Text>}
    {!!notice && <Text accessibilityLiveRegion="polite" style={d.muted}>{t(notice)}</Text>}
    {gyms.data?.length === 0 && <ServiceState icon={icon} title={t('暂无门店')} />}
    {own && <View style={d.card}>
      <View style={styles.row}>
        <View style={styles.grow}><Text style={d.muted}>{t('我的箱格')}</Text><Text style={d.section}>{own.cabinet}</Text></View>
        <Text style={styles.bigNumber}>{own.lockNo}</Text>
      </View>
      {own.lastResult && <Text style={d.muted}>{t(openLabels[own.lastResult] ?? '已登记现场处置')}</Text>}
      {(!own.online || !own.gymActive) && <Text style={d.error}>{t('柜机暂不可远程开柜，请联系门店。')}</Text>}
      {retryRelease ? <ServiceButton disabled={busy} label={t('重新核对箱格')}
        onPress={() => void perform(() => finish(retryRelease))} />
        : <ServiceButton disabled={offline} label={t(own.lockTelemetry === false ? '取出' : '取物开柜')} onPress={() => open(own, 'pickup')} />}
      {detail.data?.canStore && !retryRelease && <ServiceButton disabled={offline} label={t('继续存物 / 补放')}
        kind="link" onPress={() => open(own, 'add')} />}
      {own.lockTelemetry !== false && own.lastKind === 'pickup' && own.lastResult === 'opened' && own.useId &&
        <ServiceButton label={t('确认已取完并关门')} kind="link" disabled={busy} onPress={() => {
          const id = own.useId
          if (id) void perform(() => finish(id))
        }} />}
      {!!own.contact && <Text style={d.muted}>{t('联系门店')} · {own.contact}</Text>}
    </View>}
    {userId && <View style={d.card}>
      <Text style={d.section}>{t('存物规则')}</Text>
      <Text style={d.muted}>{t('从预约可入场时起至预约结束前可存物，结束后仍可取物。')}</Text>
      {window ? <View style={styles.time}>
        <Text style={d.muted}>{t('最近可存时间段')}</Text>
        <Text style={styles.timeText}>{time(new Date(window.opensAt).toISOString(), window.timezone)}
          {' – '}{time(new Date(window.endsAt).toISOString(), window.timezone)}</Text>
      </View> : !bookings.loading && !bookings.error &&
        <ServiceRow border label={t('若需使用，请提前预约门店')} value={t('去预约')} disabled={busy} onPress={onReserve} />}
    </View>}
    {[...groups].map(([cabinet, boxes]) => <View style={d.card} key={cabinet}>
      <View style={styles.row}>
        <Text style={[styles.grow, d.section]}>{cabinet}</Text>
        <Text style={d.muted}>{t('空闲')} · {boxes.filter(item => item.state === 'available').length}</Text>
      </View>
      <View style={styles.grid}>{boxes.map(box => <View key={box.id} style={[styles.box, { backgroundColor: colors[box.state] }]}>
        <Text style={styles.number}>{box.lockNo}</Text>
        <Text style={styles.status}>{t(labels[box.state])}</Text>
        {box.state === 'available' && detail.data?.canStore && !own && box.online && box.gymActive && <Pressable accessibilityRole="button"
          style={styles.store} disabled={busy} onPress={() => Alert.alert(t('确认存物？'), `${cabinet} · ${box.lockNo} ${t('号箱格')}`, [
            { text: t('取消'), style: 'cancel' }, { text: t('确认开柜'), onPress: () => open(box, 'deposit') },
          ])}><Text style={styles.storeLabel}>{t('存物')}</Text></Pressable>}
      </View>)}</View>
    </View>)}
    {detail.data?.boxes.length === 0 && <ServiceState title={t('该门店暂无可用箱格。')} icon={icon} />}
    {showGyms && <ServiceSheet title={t('选择门店')} onClose={() => setShowGyms(false)}>
      <View style={styles.group}>
        {gyms.data?.map((item, index) => <Pressable accessibilityRole="radio" accessibilityState={{ checked: gym?.id === item.id }}
          key={item.id} style={[styles.gymRow, index > 0 && styles.border]}
          onPress={() => {
            setGymId(item.id); setShowGyms(false); setError(''); setNotice(''); setRelease(undefined); retry.current = undefined
          }}>
          <Text style={[styles.grow, d.secondaryText]}>{item.name}</Text>
          {gym?.id === item.id && <Check size={19} color="#fb2637" />}
        </Pressable>)}
      </View>
    </ServiceSheet>}
  </ServicePage>
}

const styles = StyleSheet.create({
  group: { backgroundColor: '#fff', borderRadius: 14, paddingHorizontal: 15 },
  gymRow: { flexDirection: 'row', alignItems: 'center', minHeight: 60, gap: 10 },
  border: { borderTopColor: '#ededef', borderTopWidth: 1 },
  grow: { flex: 1, gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  bigNumber: { fontSize: 34, fontWeight: '700', color: '#101215' },
  time: { backgroundColor: '#f5f6f7', borderRadius: 10, padding: 13, gap: 4 },
  timeText: { fontWeight: '600', color: '#151719' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  box: { width: '31%', minHeight: 76, borderRadius: 11, alignItems: 'center', justifyContent: 'center', padding: 7, gap: 4 },
  number: { fontWeight: '700', fontSize: 18, color: '#171819' },
  status: { fontSize: 12, color: '#62666f' },
  store: { minHeight: 42, justifyContent: 'center', alignItems: 'center', alignSelf: 'stretch' },
  storeLabel: { fontSize: 14, fontWeight: '700', color: '#027654' },
})
