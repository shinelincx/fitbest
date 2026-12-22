import { useEffect, useState } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { getAccessUserId, request } from '../src/api/client'
import { isCloudAuthed } from '../src/utils/auth'
import { useCloudQuery } from './useCloudQuery'

const endpoint = '/me/notifications'
const reservationLink = /^\/profile\/store-reservations\?reservation=([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i
type Message = { id: string; title: string; body: string | null; type: string; link: string | null; createdAt: string; readAt: string | null }

function formatTime(iso: string) {
  return new Date(/(?:Z|[+-]\d{2}:\d{2})$/.test(iso) ? iso : iso + 'Z').toLocaleString()
}

export default function Messages({ onClose, onLogin, onMembership, onReservation }: {
  onClose: () => void; onLogin: () => void; onMembership: () => void; onReservation: (id: string) => void
}) {
  const userId = isCloudAuthed() ? getAccessUserId() : null
  const [page, setPage] = useState(1)
  const [id, setId] = useState<string>()
  const [marking, setMarking] = useState(false)
  const [error, setError] = useState('')
  const inbox = useCloudQuery<{ items: Message[]; unreadCount: number; hasMore: boolean }>(`${endpoint}?page=${page}`, userId)
  const message = useCloudQuery<Message>(id ? endpoint + '/' + encodeURIComponent(id) : undefined, userId)

  useEffect(() => {
    if (!userId || !id || message.data?.readAt !== null) return
    const controller = new AbortController()
    void request(`${endpoint}/${encodeURIComponent(id)}/read`, { method: 'POST', userId, signal: controller.signal })
      .then(inbox.refresh)
      .catch(() => { if (!controller.signal.aborted) setError('标记已读失败，请重试') })
    return () => controller.abort()
  }, [id, userId, message.data?.readAt, inbox.refresh])

  async function markAll() {
    if (marking || !userId) return
    setMarking(true)
    setError('')
    try {
      await request(endpoint + '/read-all', { method: 'POST', userId })
      inbox.refresh()
    } catch {
      setError('标记已读失败，请重试')
    } finally {
      setMarking(false)
    }
  }

  const link = message.data?.link
  const reservation = link && ['membership','store_reservation'].includes(message.data?.type ?? '') ? reservationLink.exec(link)?.[1] : null
  return <ScrollView contentContainerStyle={styles.page}
    refreshControl={<RefreshControl refreshing={id ? message.loading : inbox.loading} onRefresh={id ? message.refresh : inbox.refresh} />}>
    <View style={styles.row}>
      <Pressable accessibilityRole="button" style={styles.action} onPress={id ? () => setId(undefined) : onClose}><Text>‹ 返回</Text></Pressable>
      {!id && !!inbox.data?.unreadCount && <Pressable accessibilityRole="button" style={styles.action} disabled={marking}
        onPress={() => void markAll()}><Text>全部已读</Text></Pressable>}
    </View>
    <Text accessibilityRole="header" style={styles.title}>{id ? '消息详情' : '消息中心'}</Text>
    {!userId && <Pressable accessibilityRole="button" style={styles.action} onPress={onLogin}><Text>先登录 FitBest</Text></Pressable>}
    {!!(error || inbox.error || message.error) && <Text accessibilityLiveRegion="polite" style={styles.error}>{error || inbox.error || message.error}</Text>}
    {!id && inbox.data?.items.map(item => <Pressable key={item.id} accessibilityRole="button" style={styles.card} onPress={() => setId(item.id)}>
      <Text style={styles.name}>{item.title}　›</Text>
      <Text style={styles.muted}>{formatTime(item.createdAt)}{item.readAt ? '' : ' · 未读'}</Text>
    </Pressable>)}
    {!id && inbox.data?.items.length === 0 && <Text style={styles.muted}>暂无消息</Text>}
    {!id && (page > 1 || inbox.data?.hasMore) && <View style={styles.row}>
      {page > 1 && <Pressable accessibilityRole="button" style={styles.action} onPress={() => setPage(value => value - 1)}><Text>上一页</Text></Pressable>}
      {inbox.data?.hasMore && <Pressable accessibilityRole="button" style={styles.action} onPress={() => setPage(value => value + 1)}><Text>下一页</Text></Pressable>}
    </View>}
    {id && message.data && <View style={styles.card}>
      <Text style={styles.name}>{message.data.title}</Text>
      <Text style={styles.muted}>{formatTime(message.data.createdAt)}</Text>
      {!!message.data.body && <Text>{message.data.body}</Text>}
      {message.data.type === 'membership' && link === '/profile/membership' &&
        <Pressable accessibilityRole="button" style={styles.action} onPress={onMembership}><Text>查看会员卡</Text></Pressable>}
      {!!reservation && <Pressable accessibilityRole="button" style={styles.action} onPress={() => onReservation(reservation)}><Text>查看预约</Text></Pressable>}
    </View>}
  </ScrollView>
}

const styles = StyleSheet.create({
  page: { padding: 20, paddingBottom: 32, gap: 12 },
  title: { color: '#0e0f11', fontSize: 24, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  muted: { color: '#6b7280' },
  name: { color: '#0e0f11', fontWeight: '600', fontSize: 16 },
  error: { color: '#b42318' },
  action: { minHeight: 44, paddingHorizontal: 10, justifyContent: 'center', alignSelf: 'flex-start', backgroundColor: '#eef0f3', borderRadius: 8 },
  card: { padding: 14, gap: 8, backgroundColor: '#fff', borderRadius: 12 },
})
