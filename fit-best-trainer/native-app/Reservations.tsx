import { useEffect, useRef, useState } from 'react'
import { Alert, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { getAccessUserId, request } from '../src/api/client'
import { canCancel, cardRequirement, memberDisabledMessage, optionLabel, requirements, states, time,
  type AdmissionOption, type Availability, type Booking, type Gym, type Slot } from '../src/api/storeReservationModel'
import { isCloudAuthed } from '../src/utils/auth'
import { useCloudQuery } from './useCloudQuery'

const api = '/me/store-reservations'
const colors = { available: '#fff0e9', booked: '#e1f5ea', active: '#deedff', closed: '#eef0f3' }
type Card = { slot: Slot; booking?: Booking }
const clock = (value: string, timezone: string) => new Intl.DateTimeFormat(undefined, { timeZone: timezone, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(value))
const date = (value: string, timezone: string) => new Intl.DateTimeFormat(undefined, { timeZone: timezone, month: 'long', day: 'numeric', weekday: 'short' }).format(new Date(value))

export default function Reservations({ onClose, onLogin, onLockers, focusId }: {
  onClose: () => void; onLogin: () => void; onLockers: (gymId: string) => void; focusId?: string
}) {
  const userId = isCloudAuthed() ? getAccessUserId() : null
  const [gymId, setGymId] = useState<string>()
  const [gymPicker, setGymPicker] = useState(false)
  const [candidateGym, setCandidateGym] = useState<string>()
  const [records, setRecords] = useState(Boolean(focusId))
  const [detail, setDetail] = useState<Card>()
  const [receipt, setReceipt] = useState<Booking>()
  const [chosen, setChosen] = useState<string>()
  const [error, setError] = useState('')
  const [now, setNow] = useState(Date.now)
  const [busy, setBusy] = useState(false)
  const working = useRef(false)
  const gyms = useCloudQuery<Gym[]>(api + '/gyms', userId)
  const gym = gyms.data?.find(item => item.id === gymId) ?? gyms.data?.[0]
  const slots = useCloudQuery<Availability>(gym ? api + '/gyms/' + encodeURIComponent(gym.id) + '/slots' : undefined, userId)
  const history = useCloudQuery<Booking[]>(api, userId)
  const focused = useCloudQuery<Booking>(focusId ? api + '/' + encodeURIComponent(focusId) : undefined, userId)

  function showBooking(booking: Booking) {
    setDetail({
      booking,
      slot: { startsAt: booking.starts_at, endsAt: booking.ends_at, opensAt: booking.opens_at, cutoffAt: '', cards: [], bookable: false, remaining: 0 },
    })
  }

  useEffect(() => {
    if (focused.data) showBooking(focused.data)
  }, [focused.data])

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(timer)
  }, [])

  const eligibility = slots.data?.eligibility
  const requirement = eligibility && eligibility !== 'ready' && eligibility !== 'member_disabled' ? requirements[eligibility] : undefined
  const sameBooking = (slot: Slot) => history.data?.find(item => item.gym_id === gym?.id && item.starts_at === slot.startsAt
    && item.ends_at === slot.endsAt && (item.state === 'confirmed' || item.state === 'cancel_pending'))
  const slotTone = ({ slot, booking }: Card) => {
    if (booking) return now >= Date.parse(booking.starts_at) && now < Date.parse(booking.ends_at) ? 'active' : 'booked'
    if (eligibility === 'member_disabled') return 'closed'
    return Date.parse(slot.cutoffAt) > now && slot.remaining > 0 && (slot.bookable || requirement || !slot.cards.length)
      ? 'available' : 'closed'
  }
  const groups = new Map<string, Card[]>()
  if (gym) for (const slot of slots.data?.slots ?? []) {
    const key = date(slot.startsAt, gym.timezone)
    const batch = groups.get(key) ?? []
    batch.push({ slot, booking: sameBooking(slot) })
    groups.set(key, batch)
  }

  function reload() {
    gyms.refresh()
    slots.refresh()
    history.refresh()
  }

  async function mutate(action: () => Promise<void>) {
    if (working.current) return
    working.current = true
    setBusy(true)
    setError('')
    try {
      await action()
      slots.refresh()
      history.refresh()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '操作失败，请重试。')
    } finally {
      working.current = false
      setBusy(false)
    }
  }

  function confirm(slot: Slot, option: AdmissionOption) {
    if (!gym || !userId) return
    Alert.alert('确认预约？', `${gym.name} · ${time(slot.startsAt, gym.timezone)}\n${optionLabel(option)}`, [
      { text: '返回', style: 'cancel' },
      { text: '确认预约', onPress: () => void mutate(async () => {
        if (Date.parse(slot.cutoffAt) <= Date.now() || !slot.bookable || eligibility !== 'ready') throw new Error('当前时段已不可预约。')
        setReceipt(await request<Booking>(api, {
          method: 'POST', userId,
          body: { gymId: gym.id, startsAt: slot.startsAt, endsAt: slot.endsAt, benefitId: option.benefitId, quotedAmount: option.amount },
        }))
        setDetail(undefined)
      }) },
    ])
  }

  function cancel(booking: Booking) {
    if (!userId || !canCancel(booking, Date.now())) return
    Alert.alert('取消预约？', `${booking.gym_name} · ${time(booking.starts_at, booking.timezone)}`, [
      { text: '返回', style: 'cancel' },
      { text: '确认取消', style: 'destructive', onPress: () => void mutate(async () => {
        const result = await request<Booking>(api + '/' + encodeURIComponent(booking.id) + '/cancel', { method: 'POST', userId })
        if (result.entered_at || result.state === 'cancel_pending') throw new Error(result.entered_at ? '已经入场不能取消' : states.cancel_pending)
        setDetail(undefined)
      }) },
    ])
  }

  const option = detail?.slot.cards.find(item => item.benefitId === chosen)
  const blocked = detail && !detail.booking && (requirement ?? (detail.slot.cards.length === 0 ? cardRequirement(detail.slot.cardIssue) : undefined))
  const displayedBooking = receipt ?? detail?.booking

  return <ScrollView contentContainerStyle={styles.page}
    refreshControl={<RefreshControl refreshing={gyms.loading || slots.loading || history.loading} onRefresh={reload} />}>
    <View style={styles.row}>
      <Pressable accessibilityRole="button" style={styles.link} onPress={records ? () => setRecords(false) : onClose}><Text>‹ 返回</Text></Pressable>
      {!records && <Pressable accessibilityRole="button" style={styles.link} onPress={() => setRecords(true)}><Text>预约记录</Text></Pressable>}
    </View>
    <Pressable accessibilityRole="button" disabled={!gym || records} onPress={() => { setCandidateGym(gym?.id); setGymPicker(true) }}>
      <Text accessibilityRole="header" style={styles.title}>{records ? '预约记录' : gym ? gym.name + ' ▾' : '门店预约'}</Text>
    </Pressable>
    {!!gym?.address && !records && <Text style={styles.muted}>{gym.address}</Text>}
    {!userId && <Pressable accessibilityRole="button" style={styles.button} onPress={onLogin}><Text>去登录</Text></Pressable>}
    {!!(error || gyms.error || slots.error || history.error || focused.error) && <Text accessibilityLiveRegion="polite" style={styles.error}>
      {error || gyms.error || slots.error || history.error || focused.error}
    </Text>}
    {!records && eligibility === 'member_disabled' && <Text style={styles.error}>{memberDisabledMessage}</Text>}
    {!records && requirement && <View style={styles.card}><Text style={styles.name}>{requirement.title}</Text><Text style={styles.muted}>{requirement.description}</Text></View>}
    {!records && gym && <>
      <View style={styles.grid}>
        {([['available','可预约'],['booked','已预约'],['active','进行中'],['closed','不可预约']] as const).map(([tone, label]) =>
          <Text key={tone} style={[styles.legend, { backgroundColor: colors[tone] }]}>{label}</Text>)}
      </View>
      <Text style={styles.muted}>各时段的最晚预约时间请查看时段详情。</Text>
      {[...groups].map(([day, items]) => <View key={day} style={styles.card}>
        <Text style={styles.name}>{day}</Text>
        <View style={styles.grid}>{items.map(card => {
          const tone = slotTone(card)
          return <Pressable accessibilityRole="button" key={card.slot.startsAt} style={[styles.slot, { backgroundColor: colors[tone] }]}
            onPress={() => { setError(''); setDetail(card); setChosen(card.slot.cards[0]?.benefitId) }}>
            <Text numberOfLines={1} adjustsFontSizeToFit style={styles.times}>
              {clock(card.slot.startsAt, gym.timezone)}–{clock(card.slot.endsAt, gym.timezone)}
            </Text>
            <Text style={styles.name}>{tone === 'available' ? `名额 ${card.slot.remaining}` : tone === 'booked' ? '已预约' : tone === 'active' ? '进行中' : '不可预约'}</Text>
          </Pressable>
        })}</View>
      </View>)}
      {slots.data?.slots.length === 0 && <Text style={styles.muted}>暂无可展示时段</Text>}
    </>}
    {records && history.data?.length === 0 && <View style={styles.card}><Text style={styles.muted}>暂无记录</Text></View>}
    {records && history.data?.map(booking => <Pressable accessibilityRole="button" style={styles.card} key={booking.id}
      onPress={() => showBooking(booking)}>
      <View style={styles.row}><Text style={styles.name}>{booking.gym_name}</Text><Text>{states[booking.state] ?? booking.state} ›</Text></View>
      <Text style={styles.muted}>{time(booking.starts_at, booking.timezone)} – {clock(booking.ends_at, booking.timezone)}</Text>
    </Pressable>)}
    {gymPicker && <Modal transparent animationType="fade" visible onRequestClose={() => setGymPicker(false)}>
      <View style={styles.overlay}><View style={[styles.dialog, styles.picker]}>
        <Text accessibilityRole="header" style={styles.title}>选择门店</Text>
        <ScrollView>
          <Text style={styles.muted}>当前门店</Text>
          {gym && <GymOption gym={gym} selected={candidateGym === gym.id} onPress={() => setCandidateGym(gym.id)} />}
          <Text style={styles.muted}>其他门店</Text>
          {gyms.data?.filter(item => item.id !== gym?.id).map(item => <GymOption key={item.id} gym={item}
            selected={candidateGym === item.id} onPress={() => setCandidateGym(item.id)} />)}
          {gyms.data?.length === 1 && <Text style={styles.muted}>暂无其他门店</Text>}
        </ScrollView>
        <View style={styles.row}>
          <Pressable accessibilityRole="button" style={styles.button} onPress={() => setGymPicker(false)}><Text>取消</Text></Pressable>
          <Pressable accessibilityRole="button" style={styles.primary} disabled={!candidateGym || candidateGym === gym?.id}
            onPress={() => { setGymId(candidateGym); setGymPicker(false) }}><Text style={styles.white}>切换</Text></Pressable>
        </View>
      </View></View>
    </Modal>}
    {(detail || receipt) && <Modal transparent visible animationType="fade" onRequestClose={() => { if (!busy) { setDetail(undefined); setReceipt(undefined) } }}>
      <View style={styles.overlay}><ScrollView contentContainerStyle={styles.modalScroll}><View style={styles.dialog}>
        <Text accessibilityRole="header" style={styles.title}>{receipt ? '预约成功' : '预约详情'}</Text>
        <Text style={styles.name}>{displayedBooking?.gym_name ?? gym?.name}</Text>
        {displayedBooking ? <Text>{time(displayedBooking.starts_at, displayedBooking.timezone)} – {clock(displayedBooking.ends_at, displayedBooking.timezone)}</Text>
          : detail && gym ? <>
            <Text>{time(detail.slot.startsAt, gym.timezone)} – {clock(detail.slot.endsAt, gym.timezone)}</Text>
            <Text style={styles.muted}>入场 {time(detail.slot.opensAt, gym.timezone)} · 截止 {time(detail.slot.cutoffAt, gym.timezone)}</Text>
            <Text>剩余名额 {detail.slot.remaining}</Text>
          </> : null}
        {blocked && <View style={styles.card}><Text style={styles.name}>{blocked.title}</Text><Text>{blocked.description}</Text></View>}
        {displayedBooking?.state === 'confirmed' && now < Date.parse(displayedBooking.ends_at) && <Pressable accessibilityRole="button"
          style={styles.button} onPress={() => onLockers(displayedBooking.gym_id)}><Text>门店储物柜 ›</Text></Pressable>}
        {!displayedBooking && eligibility === 'ready' && detail?.slot.cards.map(item => <Pressable key={item.benefitId}
          accessibilityRole="radio" accessibilityState={{ checked: chosen === item.benefitId }}
          style={[styles.button, chosen === item.benefitId && styles.selected]} onPress={() => setChosen(item.benefitId)}>
          <Text>{optionLabel(item)}</Text>
        </Pressable>)}
        {!!error && <Text style={styles.error}>{error}</Text>}
        <View style={styles.row}>
          <Pressable accessibilityRole="button" style={styles.button} disabled={busy}
            onPress={() => { setDetail(undefined); setReceipt(undefined) }}><Text>返回</Text></Pressable>
          {!receipt && displayedBooking && canCancel(displayedBooking, now) && <Pressable accessibilityRole="button"
            style={styles.button} disabled={busy} onPress={() => cancel(displayedBooking)}><Text style={styles.error}>取消预约</Text></Pressable>}
          {!blocked && !displayedBooking && detail?.slot.bookable && option && eligibility === 'ready'
            && <Pressable accessibilityRole="button" style={styles.primary} disabled={busy || slotTone(detail) !== 'available'}
              onPress={() => confirm(detail.slot, option)}><Text style={styles.white}>确认预约</Text></Pressable>}
        </View>
      </View></ScrollView></View>
    </Modal>}
  </ScrollView>
}

function GymOption({ gym, selected, onPress }: { gym: Gym; selected: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="radio" accessibilityState={{ checked: selected }} style={[styles.gym, selected && styles.selected]} onPress={onPress}>
    <Text style={styles.name}>{gym.name}</Text>
    {!!gym.address && <Text style={styles.muted}>{gym.address}</Text>}
  </Pressable>
}

const styles = StyleSheet.create({
  page: { padding: 20, paddingBottom: 32, gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  title: { color: '#0e0f11', fontWeight: '700', fontSize: 24 },
  name: { fontWeight: '600', color: '#0e0f11' },
  muted: { color: '#6b7280' },
  error: { color: '#b42318' },
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 12, gap: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  legend: { borderRadius: 6, padding: 5, color: '#4b5563', fontSize: 12 },
  slot: { width: '31%', padding: 8, minHeight: 58, justifyContent: 'center', borderRadius: 8, gap: 4 },
  times: { fontSize: 13, fontWeight: '600' },
  link: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  button: { backgroundColor: '#eef0f3', borderRadius: 8, minHeight: 44, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 10 },
  selected: { backgroundColor: '#fff0e9', borderColor: '#bc4528', borderWidth: 1 },
  primary: { backgroundColor: '#0e0f11', borderRadius: 8, minHeight: 44, justifyContent: 'center', paddingHorizontal: 14 },
  white: { color: '#fff', fontWeight: '700' },
  overlay: { flex: 1, justifyContent: 'center', padding: 20, backgroundColor: '#0008' },
  modalScroll: { flexGrow: 1, justifyContent: 'center' },
  dialog: { padding: 16, gap: 12, backgroundColor: '#fff', borderRadius: 16 },
  picker: { maxHeight: '50%' },
  gym: { marginVertical: 4, padding: 12, gap: 4, borderRadius: 8, borderWidth: 1, borderColor: '#e1e4e9' },
})
