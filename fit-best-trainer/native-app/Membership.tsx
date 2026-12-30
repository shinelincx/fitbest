import { localDateTime } from './localDateTime'
import CreditCard from 'lucide-react-native/icons/credit-card'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import { useTranslation } from 'react-i18next'
import { detailStyles as d } from './DetailUI'
import { ServicePage, ServiceButton, ServiceState } from './ServiceUI'
import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { getAccessUserId } from '../src/api/client'
import { benefitNames, changes, decisions, states, units, type Card, type Change, type Entry } from '../src/api/membershipModel'
import { isCloudAuthed } from '../src/utils/auth'
import { useCloudQuery } from './useCloudQuery'
import { membershipEntry } from './membershipEntry'

const api = '/me/membership'

function CardSummary({ item, onOpen }: { item: Card; onOpen?: () => void }) {
  const { t } = useTranslation()
  const stored = item.benefits.some(benefit => benefit.kind === 'stored') && !item.benefits.some(benefit => benefit.kind === 'term')
  const content = <View style={[styles.memberCard, stored && styles.stored]}>
    <View style={styles.orbit} />
    <View style={styles.row}>
      <Text style={styles.brand}>FITBEST</Text>
      <Text style={styles.status}>{t(states[item.current_status] ?? states[item.state] ?? item.state)}</Text>
    </View>
    <Text style={styles.cardTitle}>{item.name}</Text>
    {item.pending_change && <Text style={styles.white}>{t('卡务审批中')}</Text>}
    {item.benefits.map(benefit => {
      const unit = t(units[benefit.kind] ?? '')
      return <View key={benefit.id} style={styles.benefit}>
        <Text style={styles.white}>{benefit.kind === 'term' ? t('有效期内入场')
          : [t(benefitNames[benefit.kind] ?? benefit.kind), '·', t('可用'), benefit.available, unit].join(' ')}</Text>
        {benefit.held > 0 && <Text style={styles.date}>{t('已预占')} {benefit.held} {unit}</Text>}
      </View>
    })}
    <View style={styles.bottom}>
      <View style={styles.info}>
        <Text style={styles.white}>{item.gym_name}</Text>
        <Text style={styles.date}>{item.starts_on} — {item.ends_on ?? t('长期')}</Text>
      </View>
      {onOpen && <><Text style={styles.white}>{t('查看明细')}</Text><ChevronRight size={17} color="#fff" /></>}
    </View>
  </View>
  return onOpen ? <Pressable accessibilityRole="button" onPress={onOpen}>{content}</Pressable> : content
}

function Transaction({ entry }: { entry: Entry }) {
  const { t, i18n } = useTranslation()
  const { title, note, amount } = membershipEntry(entry)
  return <View style={d.card}>
    <View style={styles.row}>
      <Text style={[d.section, styles.info]}>{t(title)}</Text>
      {amount && <Text style={styles.amount}>{amount.delta} {t(amount.unit)}</Text>}
    </View>
    {amount && <Text style={styles.state}>{t(amount.label)} {amount.balance} {t(amount.unit)}</Text>}
    {!!note && <Text style={styles.note}>{note}</Text>}
    <Text style={d.muted}>{[localDateTime(new Date(entry.created_at), i18n.language), entry.gym_name].filter(Boolean).join(' · ')}</Text>
  </View>
}

type Props = { onClose: () => void; onLogin: () => void }

export default function Membership(props: Props) {
  const userId = isCloudAuthed() ? getAccessUserId() : null
  return <MembershipList key={userId ?? 'guest'} userId={userId} {...props} />
}

function MembershipList({ onClose, onLogin, userId }: Props & { userId: string | null }) {
  const { t } = useTranslation()
  const [showChanges, setShowChanges] = useState(false)
  const [cardId, setCardId] = useState<string>()
  const [page, setPage] = useState(0)
  const [entryPage, setEntryPage] = useState(0)
  const collection = useCloudQuery<Card[] | Change[]>(`${api}/${showChanges ? 'changes' : 'cards'}?offset=${page * 50}`, userId)
  const entries = useCloudQuery<Entry[]>(cardId
    ? `${api}/entries?offset=${entryPage * 50}&cardId=${encodeURIComponent(cardId)}` : undefined, userId)

  function toggleChanges(value: boolean) {
    setPage(0)
    setShowChanges(value)
  }

  const title = t(showChanges ? '卡务记录' : '我的会员卡')
  const icon = <CreditCard color="#fb2637" size={35} />
  function pages(current: number, hasNext: boolean, change: (next: number) => void) {
    if (!hasNext && current === 0) return null
    return <View style={styles.pages}>
      {current > 0 && <ServiceButton label={t('上一页')} kind="link" onPress={() => change(current - 1)} />}
      {hasNext && <ServiceButton label={t('下一页')} kind="link" onPress={() => change(current + 1)} />}
    </View>
  }

  if (cardId && userId) {
    const selected = (collection.data as Card[] | undefined)?.find(item => item.id === cardId)
    const refresh = () => { collection.refresh(); entries.refresh() }
    return <ServicePage key={cardId + ':' + entryPage} title={selected?.name ?? t('我的会员卡')} nested
      onBack={() => setCardId(undefined)} refreshing={entries.loading || collection.loading} onRefresh={refresh}>
      {selected && <CardSummary item={selected} />}
      <Text style={d.section}>{t('卡项明细')}</Text>
      {(entries.error || collection.error) && <View style={d.card}>
        <Text style={d.error}>{t('会员卡数据加载失败')}</Text>
        <ServiceButton label={t('重试')} onPress={refresh} kind="secondary" />
      </View>}
      {entries.data?.length === 0 && <ServiceState title={t('暂无明细')} icon={icon} />}
      {entries.data?.map(entry => <Transaction key={entry.id} entry={entry} />)}
      {pages(entryPage, entries.data?.length === 50, setEntryPage)}
    </ServicePage>
  }

  return <ServicePage key={title + page} title={title} onBack={showChanges ? () => toggleChanges(false) : onClose} nested={showChanges}
    right={!showChanges && !!userId && <ServiceButton kind="link" label={t('卡务记录')} onPress={() => toggleChanges(true)} />}
    refreshing={collection.loading} onRefresh={collection.refresh}>
    {collection.error && <Text accessibilityLiveRegion="polite" style={d.error}>{t(collection.error)}</Text>}
    {!userId && <ServiceState title={title} icon={icon} onLogin={onLogin} />}
    {collection.data?.length === 0 && <ServiceState title={t(showChanges ? '暂无记录' : '暂无会员卡')} icon={icon} />}
    {!showChanges && (collection.data as Card[] | undefined)?.map(item => <CardSummary key={item.id} item={item}
      onOpen={() => { setEntryPage(0); setCardId(item.id) }} />)}
    {showChanges && (collection.data as Change[] | undefined)?.map(change => <View style={d.card} key={change.id}>
      <View style={styles.row}>
        <Text style={[d.section, styles.info]}>{change.card_name} · {t(changes[change.kind] ?? change.kind)}</Text>
        <Text style={styles.state}>{t(decisions[change.state] ?? change.state)}</Text>
      </View>
      <Text style={d.muted}>{localDateTime(new Date(change.requested_at))}</Text>
      {!!change.reason && <Text>{change.reason}</Text>}
      {change.new_ends_on && <Text>{change.old_ends_on ?? t('长期')} → {change.new_ends_on}</Text>}
    </View>)}
    {pages(page, collection.data?.length === 50, setPage)}
  </ServicePage>
}

const styles = StyleSheet.create({
  pages: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  memberCard: { backgroundColor: '#20262e', borderRadius: 16, overflow: 'hidden', padding: 20, gap: 9 },
  orbit: { position: 'absolute', width: 290, height: 290, borderRadius: 145, top: -110, right: -120, borderWidth: 44, borderColor: '#ffffff0d' },
  stored: { backgroundColor: '#134f56' },
  brand: { color: '#f9e0ba', fontSize: 17, fontWeight: '900', fontStyle: 'italic', letterSpacing: 1.1 },
  status: { color: '#fff', fontSize: 12, paddingHorizontal: 12, paddingVertical: 4, backgroundColor: '#ffffff22', borderRadius: 14, overflow: 'hidden' },
  cardTitle: { color: '#fff', fontWeight: '700', fontSize: 21, marginTop: 6 },
  white: { color: '#fff', fontSize: 14 },
  bottom: { flexDirection: 'row', alignItems: 'center', marginTop: 9, paddingTop: 14, borderTopColor: '#ffffff35', borderTopWidth: 1 },
  info: { flex: 1, gap: 4, marginRight: 5 },
  benefit: { gap: 4 },
  date: { color: '#ffffffbb', fontSize: 12 },
  state: { fontSize: 13, color: '#70747c' },
  note: { fontSize: 14, color: '#34363b', lineHeight: 21 },
  amount: { fontSize: 17, fontWeight: '700', color: '#141719' },
})
