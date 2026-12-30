import { localDateTime } from './localDateTime'
import Bell from 'lucide-react-native/icons/bell'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import { useTranslation } from 'react-i18next'
import { detailStyles as d } from './DetailUI'
import { ServicePage, ServiceButton, ServiceState } from './ServiceUI'
import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { getAccessUserId, request } from '../src/api/client'
import { isCloudAuthed } from '../src/utils/auth'
import { useCloudQuery } from './useCloudQuery'

const endpoint = '/me/notifications'
const reservationLink = /^\/profile\/store-reservations\?reservation=([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i
type Message = { id: string; title: string; body: string | null; type: string; link: string | null; createdAt: string; readAt: string | null }

function formatTime(iso: string) {
  return localDateTime(new Date(/(?:Z|[+-]\d{2}:\d{2})$/.test(iso) ? iso : iso + 'Z'))
}

export default function Messages({ onClose, onLogin, onMembership, onReservation }: {
  onClose: () => void; onLogin: () => void; onMembership: () => void; onReservation: (id: string) => void
}) {
  const { t } = useTranslation()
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
  const failure = error || inbox.error || message.error
  return <ServicePage key={id ?? page} title={t(id ? '消息详情' : '消息中心')} nested={!!id} onBack={id ? () => setId(undefined) : onClose}
    refreshing={id ? message.loading : inbox.loading} onRefresh={id ? message.refresh : inbox.refresh}
    right={!id && !!inbox.data?.unreadCount && <ServiceButton kind="link" label={t('全部已读')} disabled={marking} onPress={() => void markAll()} />}>
    {!userId && <ServiceState icon={<Bell size={34} color="#fb2637" />} title={t('消息中心')} onLogin={onLogin} />}
    {!!failure && <Text accessibilityLiveRegion="polite" style={d.error}>{t(failure)}</Text>}
    {!id && inbox.data?.items.map(item => <Pressable key={item.id} accessibilityRole="button" style={d.card} onPress={() => setId(item.id)}>
      <View style={styles.row}>
        <View style={[styles.bell, !item.readAt && styles.newBell]}>
          <Bell size={20} color={item.readAt ? '#92959a' : '#fb2637'} />
        </View>
        <View style={styles.body}>
          <Text style={d.section} numberOfLines={2}>{item.title}</Text>
          <Text style={d.muted}>{formatTime(item.createdAt)}</Text>
        </View>
        {!item.readAt && <View style={styles.dot} accessibilityLabel={t('未读')} />}
        <ChevronRight size={18} color="#999" />
      </View>
      {!!item.body && <Text numberOfLines={2} style={styles.preview}>{item.body}</Text>}
    </Pressable>)}
    {!id && inbox.data?.items.length === 0 && <ServiceState title={t('暂无消息')} icon={<Bell size={34} color="#fb2637" />} />}
    {!id && (page > 1 || inbox.data?.hasMore) && <View style={styles.pages}>
      {page > 1 && <ServiceButton kind="link" label={t('上一页')} onPress={() => setPage(value => value - 1)} />}
      {inbox.data?.hasMore && <ServiceButton kind="link" label={t('下一页')} onPress={() => setPage(value => value + 1)} />}
    </View>}
    {id && message.data && <>
      <View style={d.card}>
        <Text style={styles.title}>{message.data.title}</Text>
        <Text style={d.muted}>{formatTime(message.data.createdAt)}</Text>
        {!!message.data.body && <Text selectable style={styles.article}>{message.data.body}</Text>}
      </View>
      {message.data.type === 'membership' && link === '/profile/membership' &&
        <ServiceButton label={t('查看会员卡')} onPress={onMembership} />}
      {!!reservation && <ServiceButton label={t('查看预约')} onPress={() => onReservation(reservation)} />}
    </>}
  </ServicePage>
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  bell: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f4f4f5' },
  newBell: { backgroundColor: '#fff0f1' },
  body: { flex: 1, gap: 5 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#fb2637' },
  preview: { color: '#62656c', lineHeight: 21, fontSize: 14 },
  title: { fontSize: 20, fontWeight: '700', color: '#101214' },
  article: { fontSize: 15, lineHeight: 26, color: '#25272c', paddingTop: 15, borderTopWidth: 1, borderTopColor: '#ededee' },
  pages: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around' },
})
