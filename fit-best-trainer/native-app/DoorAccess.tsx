import { localDateTime } from './localDateTime'
import CreditCard from 'lucide-react-native/icons/credit-card'
import ShieldCheck from 'lucide-react-native/icons/shield-check'
import ScanFace from 'lucide-react-native/icons/scan-face'
import ClipboardList from 'lucide-react-native/icons/clipboard-list'
import Check from 'lucide-react-native/icons/check'
import { useTranslation } from 'react-i18next'
import { detailStyles as d } from './DetailUI'
import { ServicePage, ServiceRow, ServiceState, ServiceButton } from './ServiceUI'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Image, Pressable, StyleSheet, Text, View } from 'react-native'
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
  const { t } = useTranslation()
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
  const icon = <ShieldCheck color="#fb2637" size={36} />
  const icons = { card: <CreditCard size={21} color="#3b9aff" />, face: <ScanFace size={22} color="#10bca6" />,
    status: <ClipboardList size={21} color="#ffac24" /> }
  return <ServicePage key={section} title={t(section ? sections[section] : '门禁信息')} refreshing={loading} onRefresh={() => void load()}
    disabled={busy} nested={!!section} onBack={section ? () => setSection(undefined) : onClose}>
    {!!error && <Text accessibilityLiveRegion="polite" style={d.error}>{t(error)}</Text>}
    {!userId ? <ServiceState title={t('门禁信息')} icon={icon} onLogin={onLogin} />
      : !section ? <View style={styles.group}>
        {(Object.keys(sections) as Section[]).map((key, index) =>
          <ServiceRow border={index > 0} key={key} icon={icons[key]} label={t(sections[key])} onPress={() => setSection(key)} />)}
      </View>
      : snapshot && section !== 'status' && !snapshot.phoneReady
        ? <ServiceState title={t(sections[section])} icon={icon} description={t('开通门禁前请先绑定已验证的 11 位手机号。')} />
      : snapshot && section === 'card' ? <>
        {snapshot.cardHints?.length ? snapshot.cardHints.map(card => <View style={styles.accessCard} key={card}>
          <View style={styles.row}>
            <Text style={styles.brand}>FITBEST</Text><CreditCard size={24} color="#fff" />
          </View>
          <Text style={styles.cardNumber}>{card}</Text>
          <Text style={styles.white}>{t('门禁卡')}</Text>
        </View>) : <ServiceState title={t('门禁卡')} icon={<CreditCard size={36} color="#fb2637" />}
          description={t('请联系门店工作人员录入并关联门禁卡。')} />}
      </>
      : snapshot && section === 'face' ? <>
        <View style={styles.photo}>
          {candidate || savedPhoto ? <Image accessibilityLabel={t(candidate ? '待保存的人脸照片' : '当前人脸认证照片')}
            source={{ uri: candidate ?? savedPhoto }} style={styles.image} resizeMode="contain" />
            : <><ScanFace size={78} strokeWidth={1.2} color="#aaaeb6" />
              <Text style={d.muted}>{t(busy ? '正在检查照片…' : '请正视相机，保持头部端正')}</Text></>}
        </View>
        {candidate && <Text style={d.muted}>{t(snapshot.faceId ? '照片质量检查通过，保存后将替换旧照片。' : '照片质量检查通过。')}</Text>}
        <View style={d.card}>
          <Text style={d.section}>{t('人脸照片使用说明')}</Text>
          <Text style={d.muted}>{t('照片用于门禁通行，并会传输至海康互联以同步到门禁设备。保存后，原图将保存在私有存储中，直到你删除或替换。你也可以选择使用门禁卡。')}</Text>
          <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: consent }} disabled={busy}
            style={styles.checkRow} onPress={() => setConsent(value => !value)}>
            <View style={[styles.check, consent && styles.accepted]}>{consent && <Check size={14} color="#fff" />}</View>
            <Text style={styles.agreement}>{t('我已阅读并同意上述人脸照片使用说明')}</Text>
          </Pressable>
        </View>
        {candidate && <ServiceButton disabled={busy || !consent} label={t(snapshot.faceId ? '替换并删除旧照片' : '保存人脸照片')}
          onPress={() => savePhoto(candidate)} />}
        <ServiceButton disabled={busy || !consent} kind={candidate ? 'secondary' : 'primary'}
          label={t(snapshot.faceId || candidate ? '重新拍摄照片' : '打开相机')} onPress={() => setShowCamera(true)} />
        {snapshot.requests.some(item => item.kind === 'face' && item.state === 'approved') &&
          <ServiceButton label={t('删除人脸')} kind="destructive" disabled={busy} onPress={confirmDelete} />}
      </>
      : snapshot && section === 'status' ? <>
        {!hasRecords && <ServiceState title={t('暂无记录')} icon={icon} />}
        {snapshot.requests.map(item => <View key={item.id} style={[d.card, styles.row]}>
          <View style={styles.info}>
            <Text style={d.section}>{t(item.kind === 'face' ? '人脸' : '门禁卡')}</Text>
            <Text style={d.muted}>{t(item.id === snapshot.faceId ? '已保存' : doorStatusLabels[item.state] ?? item.state)}</Text>
          </View>
          {item.state === 'pending' && <ServiceButton label={t('撤回')} kind="link" disabled={busy}
            onPress={() => void action(async (id, signal) => {
              await request('/me/door-access/requests/' + encodeURIComponent(item.id), { userId: id, method: 'DELETE', signal })
              await load(signal)
            })} />}
        </View>)}
        {snapshot.grants.map(item => <View key={item.id} style={d.card}>
          <View style={styles.row}>
            <Text style={[d.section, styles.info]}>{item.gym_name}</Text>
            <Text style={d.muted}>{t(doorStatusLabels[item.state] ?? item.state)}</Text>
          </View>
          {item.expires_at && <Text style={d.muted}>{t('截止')} {localDateTime(new Date(item.expires_at))}</Text>}
        </View>)}
      </> : null}
  </ServicePage>
}

const styles = StyleSheet.create({
  group: { borderRadius: 14, paddingHorizontal: 15, backgroundColor: '#fff' },
  accessCard: { borderRadius: 16, backgroundColor: '#1c2c37', padding: 22, gap: 14 },
  brand: { fontSize: 18, fontStyle: 'italic', fontWeight: '900', color: '#fff', letterSpacing: 1.1 },
  cardNumber: { fontSize: 24, fontWeight: '700', color: '#fff', marginTop: 14, letterSpacing: 2 },
  white: { color: '#e0e2e6', fontSize: 13 },
  photo: { height: 240, justifyContent: 'center', alignItems: 'center', gap: 16, borderRadius: 16, backgroundColor: '#fff', overflow: 'hidden' },
  image: { height: '100%', width: '100%' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  info: { flex: 1, gap: 5 },
  checkRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 9, borderTopWidth: 1, borderTopColor: '#ededef', paddingTop: 8 },
  check: { borderRadius: 10, width: 20, height: 20, borderWidth: 1, borderColor: '#bdbec0', alignItems: 'center', justifyContent: 'center' },
  accepted: { borderColor: '#fb2637', backgroundColor: '#fb2637' },
  agreement: { color: '#16171b', fontSize: 13, flex: 1 },
})
