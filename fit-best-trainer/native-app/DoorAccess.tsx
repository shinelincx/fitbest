import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Image, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { getAccessUserId, request } from '../src/api/client'
import { doorStatusLabels, faceQualityLabels, type DoorAccessSnapshot } from '../src/api/doorAccess'
import { isCloudAuthed } from '../src/utils/auth'
import NativeCamera from './NativeCamera'

type Section = 'card' | 'face' | 'status'
const sections: Record<Section, string> = { card: '门禁卡', face: '人脸通行', status: '门禁记录' }

function photoForm(uri: string, withConsent = false) {
  const form = new FormData()
  if (withConsent) form.append('consent', 'true')
  // React Native FormData accepts a local file URI and streams it as a multipart file.
  form.append('photo', { uri, name: 'face.jpg', type: 'image/jpeg' } as unknown as Blob)
  return form
}

export default function DoorAccess({ onClose, onLogin }: { onClose: () => void; onLogin: () => void }) {
  const userId = isCloudAuthed() ? getAccessUserId() : null
  const [section, setSection] = useState<Section>()
  const [snapshot, setSnapshot] = useState<DoorAccessSnapshot>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(false)
  const [consent, setConsent] = useState(false)
  const [showCamera, setShowCamera] = useState(false)
  const [candidate, setCandidate] = useState<string>()
  const [savedPhoto, setSavedPhoto] = useState<string>()
  const pending = useRef<AbortController | undefined>(undefined)

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!userId) return
    setLoading(true)
    setError('')
    try {
      const data = await request<DoorAccessSnapshot>('/me/door-access', { userId, signal })
      if (!signal?.aborted) setSnapshot(data)
    } catch (reason) {
      if (!signal?.aborted) setError(reason instanceof Error ? reason.message : '无法获取门禁信息。')
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [userId])

  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    return () => {
      controller.abort()
      pending.current?.abort()
    }
  }, [load])

  useEffect(() => {
    setSavedPhoto(undefined)
    if (!userId || !snapshot?.faceId || section !== 'face') return
    const controller = new AbortController()
    void request<{ image: string }>('/me/door-access/face/' + encodeURIComponent(snapshot.faceId), {
      userId, signal: controller.signal,
    }).then(({ image }) => {
      if (!controller.signal.aborted) setSavedPhoto('data:image/jpeg;base64,' + image)
    }).catch(() => undefined)
    return () => controller.abort()
  }, [userId, snapshot?.faceId, section])

  async function action(task: (id: string, signal: AbortSignal) => Promise<unknown>) {
    if (!userId || pending.current) return
    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    setError('')
    const timeout = setTimeout(() => controller.abort(), 20_000)
    try {
      await task(userId, controller.signal)
    } catch (reason) {
      setError(controller.signal.aborted ? '操作超时，请刷新后核对结果。'
        : reason instanceof Error ? reason.message : '门禁操作失败。')
    } finally {
      clearTimeout(timeout)
      pending.current = undefined
      setBusy(false)
    }
  }

  function checkPhoto(uri: string) {
    setShowCamera(false)
    setCandidate(undefined)
    void action(async (id, signal) => {
      const result = await request<{ passed: boolean; reasons: string[] }>('/me/door-access/face-quality', {
        userId: id, method: 'POST', body: photoForm(uri), signal,
      })
      if (!result.passed) throw new Error(result.reasons.map(reason => faceQualityLabels[reason] ?? '请重新拍摄人脸照片').join('。'))
      setCandidate(uri)
    })
  }

  function savePhoto(uri: string) {
    if (!consent) return
    void action(async (id, signal) => {
      await request('/me/door-access/face', { method: 'POST', userId: id, body: photoForm(uri, true), signal })
      setCandidate(undefined)
      await load(signal)
    })
  }

  function confirmDelete() {
    Alert.alert('删除人脸？', '删除后将撤销人脸通行权限。如需再次刷脸通行，请重新录入。', [
      { text: '取消', style: 'cancel' },
      { text: '确认删除', style: 'destructive', onPress: () => void action(async (id, signal) => {
        await request('/me/door-access/face', { method: 'DELETE', userId: id, signal })
        setCandidate(undefined)
        await load(signal)
      }) },
    ])
  }

  if (showCamera) return <NativeCamera mode="photo" onClose={() => setShowCamera(false)} onPhoto={photo => checkPhoto(photo.uri)} />

  const hasRecords = Boolean(snapshot?.requests.length || snapshot?.grants.length)
  return <ScrollView contentContainerStyle={styles.page} refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}>
    <Pressable accessibilityRole="button" style={styles.button} onPress={section ? () => setSection(undefined) : onClose}
      disabled={busy}><Text>‹ 返回</Text></Pressable>
    <Text accessibilityRole="header" style={styles.title}>{section ? sections[section] : '门禁信息'}</Text>
    {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
    {!userId ? <Pressable accessibilityRole="button" style={styles.button} onPress={onLogin}><Text>先登录 FitBest</Text></Pressable>
      : !section ? <View style={styles.card}>
        {(Object.keys(sections) as Section[]).map(key => <Pressable accessibilityRole="button" key={key} style={styles.row}
          onPress={() => setSection(key)}><Text style={styles.name}>{sections[key]}</Text><Text>›</Text></Pressable>)}
      </View>
      : snapshot && section !== 'status' && !snapshot.phoneReady ? <Text style={styles.muted}>开通门禁前请先绑定已验证的 11 位手机号。</Text>
      : snapshot && section === 'card' ? <View style={styles.card}>
        {snapshot.cardHints?.length ? snapshot.cardHints.map(card => <Text style={styles.cardNumber} key={card}>{card}</Text>)
          : <Text style={styles.muted}>请联系门店工作人员录入并关联门禁卡。</Text>}
      </View>
      : snapshot && section === 'face' ? <View style={styles.card}>
        <View style={styles.photo}>
          {candidate || savedPhoto ? <Image accessibilityLabel={candidate ? '待保存的人脸照片' : '当前人脸认证照片'}
            source={{ uri: candidate ?? savedPhoto }} style={styles.image} resizeMode="contain" />
            : <Text style={styles.muted}>{busy ? '正在检查照片…' : '请正视相机，保持头部端正'}</Text>}
        </View>
        {candidate && <Text style={styles.muted}>照片质量检查通过{snapshot.faceId ? '，保存后将替换旧照片。' : '。'}</Text>}
        <Text style={styles.name}>人脸照片使用说明</Text>
        <Text style={styles.muted}>照片用于门禁通行，并会传输至海康互联以同步到门禁设备。保存后，原图将保存在私有存储中，直到你删除或替换。你也可以选择使用门禁卡。</Text>
        <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: consent }} disabled={busy}
          style={styles.row} onPress={() => setConsent(value => !value)}>
          <Text>{consent ? '☑' : '☐'} 我已阅读并同意上述人脸照片使用说明</Text>
        </Pressable>
        {candidate && <Pressable accessibilityRole="button" disabled={busy || !consent} style={styles.primary}
          onPress={() => savePhoto(candidate)}><Text style={styles.white}>{snapshot.faceId ? '替换并删除旧照片' : '保存人脸照片'}</Text></Pressable>}
        <Pressable accessibilityRole="button" disabled={busy || !consent} style={styles.button}
          onPress={() => setShowCamera(true)}><Text>{snapshot.faceId || candidate ? '重新拍摄照片' : '打开相机'}</Text></Pressable>
        {snapshot.requests.some(item => item.kind === 'face' && item.state === 'approved') && <Pressable accessibilityRole="button"
          disabled={busy} style={styles.delete} onPress={confirmDelete}><Text style={styles.error}>删除人脸</Text></Pressable>}
      </View>
      : snapshot && section === 'status' ? <View style={styles.card}>
        {!hasRecords && <Text style={styles.muted}>暂无记录</Text>}
        {snapshot.requests.map(item => <View key={item.id} style={styles.row}>
          <Text style={styles.name}>{item.kind === 'face' ? '人脸' : '门禁卡'} · {item.id === snapshot.faceId ? '已保存' : doorStatusLabels[item.state] ?? item.state}</Text>
          {item.state === 'pending' && <Pressable accessibilityRole="button" style={styles.button} disabled={busy}
            onPress={() => void action(async (id, signal) => {
              await request('/me/door-access/requests/' + encodeURIComponent(item.id), { userId: id, method: 'DELETE', signal })
              await load(signal)
            })}><Text>撤回</Text></Pressable>}
        </View>)}
        {snapshot.grants.map(item => <View key={item.id} style={styles.grant}>
          <Text style={styles.name}>{item.gym_name} · {doorStatusLabels[item.state] ?? item.state}</Text>
          {item.expires_at && <Text style={styles.muted}>截止 {new Date(item.expires_at).toLocaleString()}</Text>}
        </View>)}
      </View> : null}
  </ScrollView>
}

const styles = StyleSheet.create({
  page: { padding: 20, paddingBottom: 32, gap: 12 },
  title: { fontSize: 25, fontWeight: '700', color: '#0e0f11' },
  card: { backgroundColor: '#fff', padding: 14, borderRadius: 12, gap: 12 },
  name: { color: '#0e0f11', fontSize: 16, fontWeight: '600' },
  cardNumber: { textAlign: 'right', color: '#0e0f11', fontSize: 17 },
  muted: { color: '#6b7280', lineHeight: 21 },
  error: { color: '#b42318' },
  row: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  grant: { gap: 4, paddingVertical: 8 },
  button: { minHeight: 44, alignSelf: 'flex-start', paddingHorizontal: 14, justifyContent: 'center', borderRadius: 8, backgroundColor: '#eef0f3' },
  primary: { minHeight: 44, justifyContent: 'center', alignItems: 'center', borderRadius: 8, backgroundColor: '#0e0f11' },
  white: { color: '#fff', fontWeight: '700' },
  delete: { minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  photo: { width: '72%', maxWidth: 300, aspectRatio: 0.75, alignSelf: 'center', borderRadius: 12, backgroundColor: '#eef0f3', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  image: { width: '100%', height: '100%' },
})
