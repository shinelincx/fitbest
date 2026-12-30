import { hourCycle } from './localDateTime'
import CalendarDays from 'lucide-react-native/icons/calendar-days'
import MapPin from 'lucide-react-native/icons/map-pin'
import Check from 'lucide-react-native/icons/check'
import { useTranslation } from 'react-i18next'
import { detailStyles as d } from './DetailUI'
import { ServicePage, ServiceRow, ServiceState, ServiceButton, ServiceSheet } from './ServiceUI'
import { useEffect, useRef, useState } from 'react'
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native'
import { getAccessUserId, request } from '../src/api/client'
import { doorStatusLabels } from '../src/api/doorAccess'
import { canCancel, cardRequirement, memberDisabledMessage, optionLabel, requirements, states, time as reservationTime,
  type AdmissionOption, type Availability, type Booking, type Gym, type Slot } from '../src/api/storeReservationModel'
import { isCloudAuthed } from '../src/utils/auth'
import { useCloudQuery } from './useCloudQuery'
import { admissionMethods, reservationLabel, reservationPayment, sameReservation, slotStatus } from './reservationStatus'

const api = '/me/store-reservations'
const colors = { available: '#ffeff1', restricted: '#fff5e1', booked: '#e0f9ef', active: '#e6f3ff', closed: '#f3f4f5', pending: '#e0f9ef' }
const slotLabels = { available: '可预约', restricted: '条件未满足', booked: '已预约', active: '进行中', closed: '不可预约', pending: '取消待确认' }
type Card = { slot: Slot; booking?: Booking }
const time = (value: string, timezone: string) => reservationTime(value, timezone, hourCycle())
const clock = (value: string, timezone: string) => new Intl.DateTimeFormat(undefined, { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: hourCycle() }).format(new Date(value))
const date = (value: string, timezone: string) => new Intl.DateTimeFormat(undefined, { timeZone: timezone, month: 'long', day: 'numeric', weekday: 'short' }).format(new Date(value))

function bookingCard(booking: Booking): Card {
  return {
    booking,
    slot: { startsAt: booking.starts_at, endsAt: booking.ends_at, opensAt: booking.opens_at, cutoffAt: '', cards: [], bookable: false, remaining: 0 },
  }
}

export default function Reservations({ onClose, onLogin, onLockers, focusId }: {
  onClose: () => void; onLogin: () => void; onLockers: (gymId: string) => void; focusId?: string
}) {
  const { t } = useTranslation()
  const userId = isCloudAuthed() ? getAccessUserId() : null
  const [gymId, setGymId] = useState<string>()
  const [gymPicker, setGymPicker] = useState(false)
  const [candidateGym, setCandidateGym] = useState<string>()
  const [records, setRecords] = useState(Boolean(focusId))
  const [selected, setDetail] = useState<Card>()
  const [dismissedFocus, setDismissedFocus] = useState<string>()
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

  const detail = selected ?? (focused.data && dismissedFocus !== focusId ? bookingCard(focused.data) : undefined)

  function closeDetail() {
    setDismissedFocus(focusId)
    setDetail(undefined)
    setReceipt(undefined)
  }

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(timer)
  }, [])

  const eligibility = slots.data?.eligibility
  const requirement = eligibility && eligibility !== 'ready' && eligibility !== 'member_disabled' ? requirements[eligibility] : undefined
  const groups = new Map<string, Card[]>()
  if (gym) for (const slot of slots.data?.slots ?? []) {
    if (Date.parse(slot.endsAt) <= now) continue
    const key = date(slot.startsAt, gym.timezone)
    const batch = groups.get(key) ?? []
    batch.push({ slot, booking: history.data?.find(item => sameReservation(item, gym.id, slot)) })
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
        if (slotStatus(slot, eligibility, Date.now()) !== 'available') throw new Error('当前时段已不可预约。')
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
        if (!canCancel(booking, Date.now())) return
        const result = await request<Booking>(api + '/' + encodeURIComponent(booking.id) + '/cancel', { method: 'POST', userId })
        if (result.entered_at || result.state === 'cancel_pending') {
          setDetail(bookingCard(result))
          setError(result.entered_at ? '已经入场不能取消' : states.cancel_pending)
          return
        }
        closeDetail()
      }) },
    ])
  }

  const option = detail?.slot.cards.find(item => item.benefitId === chosen)
  const displayedBooking = receipt ?? detail?.booking ?? (detail && gym && history.data?.find(item => sameReservation(item, gym.id, detail.slot)))
  const selectedStatus = detail && !displayedBooking ? slotStatus(detail.slot, eligibility, now) : undefined
  const blocked = detail && selectedStatus === 'restricted' && (requirement ?? cardRequirement(detail.slot.cardIssue))

  const icon = <CalendarDays size={34} color="#fb2637" />
  const failure = error || gyms.error || slots.error || history.error || focused.error
  return <ServicePage key={records ? 'history' : 'slots'} title={t(records ? '预约记录' : '门店预约')}
    onBack={records ? () => setRecords(false) : onClose} nested={records} disabled={busy}
    right={!records && !!userId && <ServiceButton kind="link" label={t('预约记录')} onPress={() => setRecords(true)} />}
    refreshing={gyms.loading || slots.loading || history.loading} onRefresh={reload}>
    {!userId && <ServiceState title={t('门店预约')} icon={icon} onLogin={onLogin} />}
    {!records && gym && <View style={styles.gym}>
      <ServiceRow label={gym.name} icon={<MapPin size={21} color="#fb2637" />}
        onPress={() => { setCandidateGym(gym.id); setGymPicker(true) }} />
      {!!gym.address && <Text style={[d.muted, styles.address]}>{gym.address}</Text>}
    </View>}
    {!!failure && <Text accessibilityLiveRegion="polite" style={d.error}>{t(failure)}</Text>}
    {!records && gyms.data?.length === 0 && <ServiceState title={t('暂无可预约门店')} icon={icon} />}
    {!records && eligibility === 'member_disabled' && <Text style={d.error}>{t(memberDisabledMessage)}</Text>}
    {!records && requirement && <View style={d.card}><Text style={d.section}>{t(requirement.title)}</Text><Text style={d.muted}>{t(requirement.description)}</Text></View>}
    {!records && gym && <>
      <View style={styles.grid}>
        {(['available','booked','active','closed','restricted'] as const).map(tone =>
          <View key={tone} style={styles.legend}>
            <View style={[styles.swatch, { backgroundColor: colors[tone] }]} /><Text style={styles.legendText}>{t(slotLabels[tone])}</Text>
          </View>)}
      </View>
      <Text style={d.muted}>{t('各时段的最晚预约时间请查看时段详情。')}</Text>
      {[...groups].map(([day, items]) => <View key={day} style={d.card}>
        <Text style={d.section}>{day}</Text>
        <View style={styles.grid}>{items.map(card => {
          const tone = slotStatus(card.slot, eligibility, now, card.booking)
          return <Pressable accessibilityRole="button" key={card.slot.startsAt} style={[styles.slot, { backgroundColor: colors[tone] }]}
            onPress={() => { setError(''); setDetail(card); setChosen(card.slot.cards[0]?.benefitId) }}>
            <Text numberOfLines={1} adjustsFontSizeToFit style={styles.times}>
              {clock(card.slot.startsAt, gym.timezone)}–{clock(card.slot.endsAt, gym.timezone)}
            </Text>
            <Text style={[styles.legendText, tone === 'available' && styles.red]}>
              {tone === 'available' ? t('名额 {{count}}', { count: card.slot.remaining }) : t(slotLabels[tone])}
            </Text>
          </Pressable>
        })}</View>
      </View>)}
      {slots.data && groups.size === 0 && <ServiceState title={t('暂无可展示时段')} icon={icon} />}
    </>}
    {records && history.data?.length === 0 && <ServiceState title={t('暂无记录')} icon={icon} />}
    {records && history.data?.map(booking => <View style={styles.gym} key={booking.id}>
      <ServiceRow label={booking.gym_name} value={t(reservationLabel(booking, now))} onPress={() => { setError(''); setDetail(bookingCard(booking)) }} />
      <Text style={styles.bookingTime}>{time(booking.starts_at, booking.timezone)} – {clock(booking.ends_at, booking.timezone)}</Text>
    </View>)}
    {gymPicker && <ServiceSheet title={t('选择门店')} onClose={() => setGymPicker(false)}
      footer={<View style={styles.actions}>
        <View style={styles.grow}><ServiceButton label={t('取消')} kind="secondary" onPress={() => setGymPicker(false)} /></View>
        <View style={styles.grow}><ServiceButton label={t('切换')} disabled={!candidateGym || candidateGym === gym?.id}
          onPress={() => { setGymId(candidateGym); setGymPicker(false) }} /></View>
      </View>}>
      <Text style={d.muted}>{t('当前门店')}</Text>
      {gym && <GymOption gym={gym} selected={candidateGym === gym.id} onPress={() => setCandidateGym(gym.id)} />}
      <Text style={d.muted}>{t('其他门店')}</Text>
      {gyms.data?.filter(item => item.id !== gym?.id).map(item => <GymOption key={item.id} gym={item}
        selected={candidateGym === item.id} onPress={() => setCandidateGym(item.id)} />)}
      {gyms.data?.length === 1 && <Text style={d.muted}>{t('暂无其他门店')}</Text>}
    </ServiceSheet>}
    {(detail || receipt) && !!userId && <ServiceSheet title={t(receipt ? '预约成功' : '预约详情')} onClose={closeDetail} disabled={busy}
      footer={<View style={styles.actions}>
        <View style={styles.grow}><ServiceButton label={t('返回')} kind="secondary" disabled={busy} onPress={closeDetail} /></View>
        {!receipt && displayedBooking && canCancel(displayedBooking, now) && <View style={styles.grow}>
          <ServiceButton label={t('取消预约')} kind="destructive" disabled={busy} onPress={() => cancel(displayedBooking)} />
        </View>}
        {detail && selectedStatus === 'available' && option && <View style={styles.grow}>
          <ServiceButton label={t('确认预约')} disabled={busy} onPress={() => confirm(detail.slot, option)} />
        </View>}
      </View>}>
      <View style={d.card}>
        <Text style={d.section}>{displayedBooking?.gym_name ?? gym?.name}</Text>
        {displayedBooking ? <BookingDetails booking={displayedBooking} now={now} />
          : detail && gym ? <>
            <Text style={styles.time}>{time(detail.slot.startsAt, gym.timezone)} – {clock(detail.slot.endsAt, gym.timezone)}</Text>
            <Text style={d.muted}>{t('入场')} {time(detail.slot.opensAt, gym.timezone)} · {t('截止')} {time(detail.slot.cutoffAt, gym.timezone)}</Text>
            <Text>{t('剩余名额')} {detail.slot.remaining}</Text>
            {selectedStatus === 'closed' && <Text style={d.error}>{t(eligibility === 'member_disabled' ? memberDisabledMessage : '当前时段已不可预约。')}</Text>}
          </> : null}
        {displayedBooking?.state === 'confirmed' && now < Date.parse(displayedBooking.ends_at) && <ServiceRow border
          label={t('门店储物柜')} disabled={busy} onPress={() => onLockers(displayedBooking.gym_id)} />}
      </View>
      {blocked && <View style={d.card}><Text style={d.section}>{t(blocked.title)}</Text><Text style={d.muted}>{t(blocked.description)}</Text></View>}
      {selectedStatus === 'available' && detail?.slot.cards.map(item => <Pressable key={item.benefitId}
        accessibilityRole="radio" accessibilityState={{ checked: chosen === item.benefitId }} disabled={busy}
        style={[styles.option, chosen === item.benefitId && styles.selected]} onPress={() => setChosen(item.benefitId)}>
        <Text style={styles.grow}>{optionLabel(item)}</Text>
        {chosen === item.benefitId && <Check color="#fb2637" size={18} />}
      </Pressable>)}
      {!!error && <Text style={d.error}>{t(error)}</Text>}
    </ServiceSheet>}
  </ServicePage>
}

function BookingDetails({ booking, now }: { booking: Booking; now: number }) {
  const { t } = useTranslation()
  const methods = admissionMethods(booking, now)
  const payment = reservationPayment(booking)
  const { timezone, door_state: doorState } = booking
  const doorLabel = states[doorState] ?? doorStatusLabels[doorState] ?? '待核对'
  return <>
    {!!booking.entrance_name && <Text style={d.muted}>{booking.entrance_name}</Text>}
    <Text style={styles.time}>{time(booking.starts_at, timezone)} – {clock(booking.ends_at, timezone)}</Text>
    <View style={styles.summary}>
      <BookingRow label={t('预约状态')} value={t(reservationLabel(booking, now))} />
      {booking.state === 'confirmed' && !booking.entered_at && now < Date.parse(booking.ends_at)
        && Date.parse(booking.opens_at) !== Date.parse(booking.starts_at) &&
        <BookingRow label={t('最早入场时间')} value={time(booking.opens_at, timezone)} />}
      {!!booking.entered_at && <BookingRow label={t('已入场')} value={time(booking.entered_at, timezone)} />}
      {methods.length > 0
        ? <BookingRow label={t('可用通行方式')} value={methods.map(method => t(method)).join(' / ')} />
        : <BookingRow label={t('门禁状态')} value={t(doorLabel)} />}
    </View>
    {payment && <View style={styles.summary}>
      <BookingRow label={t('本次入场用卡')} value={payment.name} />
      <Text style={styles.payment}>{t(payment.label)}{payment.amount && ` · ${payment.amount.value} ${t(payment.amount.unit)}`}</Text>
    </View>}
    {booking.member_disabled && <Text style={d.error}>{t(memberDisabledMessage)}</Text>}
  </>
}

function BookingRow({ label, value }: { label: string; value: string }) {
  return <View style={styles.bookingRow}>
    <Text style={[d.muted, styles.grow]}>{label}</Text>
    <Text style={styles.bookingValue}>{value}</Text>
  </View>
}

function GymOption({ gym, selected, onPress }: { gym: Gym; selected: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="radio" accessibilityState={{ checked: selected }} style={[styles.option, selected && styles.selected]} onPress={onPress}>
    <View style={styles.grow}>
      <Text style={d.section}>{gym.name}</Text>
      {!!gym.address && <Text style={d.muted}>{gym.address}</Text>}
    </View>
    {selected && <Check size={19} color="#fb2637" />}
  </Pressable>
}

const styles = StyleSheet.create({
  gym: { backgroundColor: '#fff', borderRadius: 14, paddingHorizontal: 15 },
  address: { paddingLeft: 40, marginTop: -6, paddingBottom: 16 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 5, marginRight: 3 },
  legendText: { fontSize: 12, color: '#57595e' },
  swatch: { width: 14, height: 14, borderRadius: 4, borderWidth: 1, borderColor: '#0000000c' },
  slot: { alignItems: 'center', justifyContent: 'center', width: '31.2%', minHeight: 71, gap: 7, borderRadius: 10, padding: 6 },
  times: { fontSize: 14, fontWeight: '600', color: '#151719', fontVariant: ['tabular-nums'] },
  red: { color: '#da1b2e', fontWeight: '600' },
  bookingTime: { color: '#727479', fontSize: 13, marginTop: -5, paddingBottom: 15 },
  summary: { borderTopWidth: 1, borderTopColor: '#ededef', paddingTop: 14, gap: 12 },
  bookingRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  bookingValue: { fontSize: 14, color: '#151719', fontWeight: '500', maxWidth: '60%', textAlign: 'right' },
  payment: { fontSize: 13, color: '#727479', textAlign: 'right' },
  time: { fontSize: 18, fontWeight: '600', color: '#141519' },
  actions: { flexDirection: 'row', gap: 12, alignItems: 'center', paddingTop: 5 },
  grow: { flex: 1, gap: 5 },
  option: { backgroundColor: '#fff', borderRadius: 12, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 8,
    borderWidth: 1, borderColor: '#fff', minHeight: 50 },
  selected: { backgroundColor: '#fff3f4', borderColor: '#fb2637' },
})
