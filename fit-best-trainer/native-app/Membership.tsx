import { useState } from 'react'
import { Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { getAccessUserId } from '../src/api/client'
import { benefitNames, changes, decisions, entryNames, states, units, type Card, type Change, type Entry } from '../src/api/membershipModel'
import { isCloudAuthed } from '../src/utils/auth'
import { useCloudQuery } from './useCloudQuery'

const api = '/me/membership'

export default function Membership({ onClose, onLogin }: { onClose: () => void; onLogin: () => void }) {
  const userId = isCloudAuthed() ? getAccessUserId() : null
  const [showChanges, setShowChanges] = useState(false)
  const [card, setCard] = useState<Card>()
  const [page, setPage] = useState(0)
  const [entryPage, setEntryPage] = useState(0)
  const collection = useCloudQuery<Card[] | Change[]>(`${api}/${showChanges ? 'changes' : 'cards'}?offset=${page * 50}`, userId)
  const entries = useCloudQuery<Entry[]>(card
    ? `${api}/entries?offset=${entryPage * 50}&cardId=${encodeURIComponent(card.id)}` : undefined, userId)

  function toggleChanges(value: boolean) {
    setPage(0)
    setShowChanges(value)
  }

  return <ScrollView contentContainerStyle={styles.page} refreshControl={<RefreshControl refreshing={collection.loading} onRefresh={collection.refresh} />}>
    <View style={styles.row}>
      <Pressable accessibilityRole="button" style={styles.action} onPress={showChanges ? () => toggleChanges(false) : onClose}><Text>‹ 返回</Text></Pressable>
      {!showChanges && <Pressable accessibilityRole="button" style={styles.action} onPress={() => toggleChanges(true)}><Text>卡务记录</Text></Pressable>}
    </View>
    <Text accessibilityRole="header" style={styles.title}>{showChanges ? '卡务记录' : '我的会员卡'}</Text>
    {collection.error && <Text accessibilityLiveRegion="polite" style={styles.error}>{collection.error}</Text>}
    {!userId && <Pressable accessibilityRole="button" style={styles.action} onPress={onLogin}><Text>去登录</Text></Pressable>}
    {collection.data?.length === 0 && <Text style={styles.muted}>{showChanges ? '暂无记录' : '暂无会员卡'}</Text>}
    {!showChanges && (collection.data as Card[] | undefined)?.map(item => {
      const stored = item.benefits.some(benefit => benefit.kind === 'stored') && !item.benefits.some(benefit => benefit.kind === 'term')
      return <View key={item.id} style={[styles.memberCard, stored ? styles.stored : styles.term]}>
        <View style={styles.row}>
          <Text style={styles.accent}>FITBEST</Text>
          <Text style={styles.accent}>{states[item.current_status] ?? states[item.state] ?? item.state}</Text>
        </View>
        <Text style={styles.cardTitle}>{item.name}</Text>
        {item.benefits.map(benefit => <Text key={benefit.id} style={styles.white}>
          {benefit.kind === 'term' ? '有效期内入场'
            : `${benefitNames[benefit.kind] ?? benefit.kind} · 可用 ${benefit.available} ${units[benefit.kind] ?? ''}`}
        </Text>)}
        <Text style={styles.white}>{item.gym_name}</Text>
        <View style={styles.row}>
          <Text style={styles.white}>{item.starts_on} — {item.ends_on ?? '长期'}</Text>
          <Pressable accessibilityRole="button" style={styles.action} onPress={() => { setEntryPage(0); setCard(item) }}>
            <Text style={styles.white}>查看明细 ›</Text>
          </Pressable>
        </View>
      </View>
    })}
    {showChanges && (collection.data as Change[] | undefined)?.map(change => <View style={styles.card} key={change.id}>
      <Text style={styles.name}>{change.card_name} · {changes[change.kind] ?? change.kind}</Text>
      <Text style={styles.muted}>{decisions[change.state] ?? change.state} · {new Date(change.requested_at).toLocaleString()}</Text>
      {!!change.reason && <Text>{change.reason}</Text>}
      {change.new_ends_on && <Text>{change.old_ends_on ?? '长期'} → {change.new_ends_on}</Text>}
    </View>)}
    <View style={styles.row}>
      {page > 0 && <Pressable accessibilityRole="button" style={styles.action} onPress={() => setPage(value => value - 1)}><Text>上一页</Text></Pressable>}
      {collection.data?.length === 50 && <Pressable accessibilityRole="button" style={styles.action} onPress={() => setPage(value => value + 1)}><Text>下一页</Text></Pressable>}
    </View>
    {card && <Modal transparent visible animationType="slide" onRequestClose={() => setCard(undefined)}>
      <View style={styles.overlay}>
        <View style={styles.sheet} accessibilityViewIsModal>
          <View style={styles.row}>
            <Text accessibilityRole="header" style={styles.name}>{card.name} · 卡项明细</Text>
            <Pressable accessibilityRole="button" style={styles.action} onPress={() => setCard(undefined)}><Text>关闭</Text></Pressable>
          </View>
          <ScrollView refreshControl={<RefreshControl refreshing={entries.loading} onRefresh={entries.refresh} />}>
            {entries.error && <Text style={styles.error}>{entries.error}</Text>}
            {entries.data?.length === 0 && <Text style={styles.muted}>暂无明细</Text>}
            {entries.data?.map(entry => <View key={entry.id} style={styles.card}>
              <Text style={styles.name}>{entryNames[entry.kind] ?? entry.kind}</Text>
              <Text style={styles.muted}>{new Date(entry.created_at).toLocaleString()} · {entry.gym_name}</Text>
              <Text>{entry.delta} {units[entry.benefit_kind ?? ''] ?? ''} · 剩余 {entry.remaining}</Text>
              {entry.details && <Text style={styles.muted}>{entry.details}</Text>}
            </View>)}
          </ScrollView>
          <View style={styles.row}>
            {entryPage > 0 && <Pressable accessibilityRole="button" style={styles.action} onPress={() => setEntryPage(value => value - 1)}><Text>上一页</Text></Pressable>}
            {entries.data?.length === 50 && <Pressable accessibilityRole="button" style={styles.action} onPress={() => setEntryPage(value => value + 1)}><Text>下一页</Text></Pressable>}
          </View>
        </View>
      </View>
    </Modal>}
  </ScrollView>
}

const styles = StyleSheet.create({
  page: { padding: 20, gap: 14, paddingBottom: 32 },
  title: { fontWeight: '700', fontSize: 25, color: '#0e0f11' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  memberCard: { padding: 18, borderRadius: 18, gap: 7, minHeight: 180 },
  term: { backgroundColor: '#292620' },
  stored: { backgroundColor: '#184652' },
  accent: { color: '#edcf9e', fontWeight: '700' },
  white: { color: '#fff' },
  cardTitle: { color: '#fff', fontSize: 24, fontWeight: '700' },
  action: { minHeight: 44, paddingHorizontal: 8, justifyContent: 'center' },
  muted: { color: '#6b7280' },
  error: { color: '#b42318' },
  name: { color: '#0e0f11', fontWeight: '700', fontSize: 16 },
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 12, marginBottom: 8, gap: 6 },
  overlay: { flex: 1, backgroundColor: '#0008', justifyContent: 'flex-end' },
  sheet: { padding: 20, height: '65%', gap: 8, backgroundColor: '#f5f6f7', borderTopLeftRadius: 20, borderTopRightRadius: 20 },
})
