import ImagePlus from 'lucide-react-native/icons/image-plus'
import X from 'lucide-react-native/icons/x'
import { DetailHeader, detailStyles as d } from './DetailUI'
import { ServiceBrand, ServiceButton } from './ServiceUI'
import * as Application from 'expo-application'
import { launchImageLibraryAsync } from 'expo-image-picker'
import { randomUUID } from 'expo-crypto'
import { useEffect, useRef, useState } from 'react'
import { Alert, BackHandler, Image, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import ArrowLeft from 'lucide-react-native/icons/arrow-left'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import Check from 'lucide-react-native/icons/check'
import { useTranslation } from 'react-i18next'
import { checkForAppUpdate, type AppUpdate } from '../src/platform/appUpdates'
import { UpdatePrompt } from './UpdatePrompt'
import { getAccessUserId, request } from '../src/api/client'
import { getLangSetting, LANGS, setLanguage, type LangSetting } from '../src/i18n'
import { legalSections } from '../src/utils/legalSections'
import { getPrefs, updatePrefs, type Prefs } from '../src/utils/prefs'
import { isCloudAuthed, logoutAccount } from '../src/utils/auth'

export type SettingsLink = 'security' | 'identities' | 'data' | 'warehouse' | 'account'
type Section = 'main' | 'language' | 'reminder' | 'about' | 'feedback'
type Attachment = { uri: string; mimeType: string; name: string }

export default function Settings({ onClose, onLogout, navigate }: {
  onClose: () => void; onLogout: () => void; navigate: (key: SettingsLink) => void
}) {
  const { t, i18n } = useTranslation()
  const [section, setSection] = useState<Section>('main')
  const [prefs, setPrefs] = useState(getPrefs)
  const [reminder, setReminder] = useState(() => getPrefs().reminderTime)
  const [lang, setLang] = useState(getLangSetting)
  const [opened, setOpened] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [update, setUpdate] = useState<AppUpdate>()
  const [feedback, setFeedback] = useState('')
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const feedbackAttempt = useRef<{ content: string; key: string } | undefined>(undefined)
  const signedIn = isCloudAuthed()

  function change(next: Section) { setStatus(''); setSection(next) }
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (busy) return true
      if (section === 'main') return false
      change('main')
      return true
    })
    return () => listener.remove()
  }, [section, busy])
  function setPreference(patch: Partial<Prefs>) { setPrefs(updatePrefs(patch)) }
  async function selectLanguage(code: LangSetting) {
    try {
      await setLanguage(code)
      setLang(code)
    } catch {
      setStatus('语言切换失败，请重试。')
    }
  }

  async function checkUpdate() {
    if (busy) return
    setBusy(true)
    setStatus('')
    try {
      const next = await checkForAppUpdate()
      if (!next) setStatus('当前已是最新版本。')
      setUpdate(next)
    } catch {
      setStatus('暂时无法检查更新，请稍后重试。')
    } finally {
      setBusy(false)
    }
  }

  async function addImages() {
    const picked = await launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: 3 - attachments.length })
    if (picked.canceled) return
    const assets = picked.assets.filter(item => (item.fileSize ?? 0) <= 5 * 1024 * 1024
      && /^image\/(jpeg|png|webp)$/.test(item.mimeType ?? 'image/jpeg'))
    if (assets.length !== picked.assets.length) setStatus('支持 JPG、PNG、WebP，单张最大 5 MB。')
    setAttachments(previous => [...previous, ...assets.map(item => ({
      uri: item.uri, mimeType: item.mimeType ?? 'image/jpeg', name: item.fileName ?? 'feedback.jpg',
    }))].slice(0, 3))
  }

  async function sendFeedback() {
    if (busy) return
    const content = feedback.trim()
    if (!content) return
    setStatus('')
    setBusy(true)
    try {
      const owner = getAccessUserId()
      const fingerprint = JSON.stringify([owner, content, attachments])
      const key = feedbackAttempt.current?.content === fingerprint ? feedbackAttempt.current.key : randomUUID()
      feedbackAttempt.current = { content: fingerprint, key }
      const body = new FormData()
      body.append('source', 'fitbest')
      body.append('text', content)
      for (const item of attachments) body.append('images', { uri: item.uri, type: item.mimeType, name: item.name } as unknown as Blob)
      const result = await request<{ id: string }>('/feedback', {
        method: 'POST', body, headers: { 'Idempotency-Key': key }, userId: owner ?? undefined,
      })
      if (!result.id) throw new Error()
      feedbackAttempt.current = undefined
      setFeedback('')
      setAttachments([])
      setStatus('反馈已提交。')
    } catch (reason) {
      setStatus(reason instanceof Error && reason.message ? reason.message : '提交失败，请重试。')
    } finally {
      setBusy(false)
    }
  }

  async function signOut() {
    if (busy) return
    setBusy(true)
    try {
      await logoutAccount()
      onLogout()
    } catch {
      setStatus('退出失败，请重试。')
    } finally {
      setBusy(false)
    }
  }

  const titles = { main: '设置', language: '语言', reminder: '首页训练提醒', about: '关于 FITBEST', feedback: '意见反馈' }
  const language = LANGS.find(item => item.code === i18n.language)?.label ?? t('跟随系统')
  return <View style={styles.container}>
    {section === 'main' ? <View style={styles.header}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('返回')} style={styles.back} disabled={busy}
        onPress={onClose}>
        <ArrowLeft size={26} color="#141719" strokeWidth={2.4} />
      </Pressable>
      <Text accessibilityRole="header" style={styles.title} numberOfLines={1}>{t(titles[section])}</Text>
    </View> : <DetailHeader title={t(titles[section])} disabled={busy} onBack={() => change('main')} />}
    <ScrollView key={section} contentContainerStyle={section === 'main' ? styles.page : d.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
      pointerEvents={section === 'main' && busy ? 'none' : 'auto'}
      refreshControl={section === 'about' ? <RefreshControl refreshing={busy} onRefresh={() => void checkUpdate()} /> : undefined}>
      {section === 'main' && <>
        <View style={styles.card}>
          <Menu label={t('每天提醒时间')} value={prefs.reminderTime} action={() => change('reminder')} />
          <Menu border label={t('语言')} value={language} action={() => change('language')} />
        </View>
        <View style={styles.card}>
          <Toggle label={t('提示音')} checked={prefs.sound} onChange={sound => setPreference({ sound })} />
          <Toggle border label={t('震动反馈')} checked={prefs.vibration} onChange={vibration => setPreference({ vibration })} />
          <Toggle border label={t('首页训练提醒')} checked={prefs.reminderEnabled}
            onChange={reminderEnabled => setPreference({ reminderEnabled })} />
        </View>
        <View style={styles.card}>
          <Menu label={t('数据管理')} action={() => navigate('data')} />
          <Menu border label={t('仓储作业')} action={() => navigate('warehouse')} />
          <Menu border label={t('意见反馈')} action={() => change('feedback')} />
          <Menu border label={t('关于 FITBEST')} value={Application.nativeApplicationVersion ?? ''} action={() => change('about')} />
        </View>
        {signedIn && <View style={styles.card}>
          <Menu label={t('登录方式')} action={() => navigate('identities')} />
          <Menu border label={t('账号与安全')} action={() => navigate('security')} />
        </View>}
        <Pressable accessibilityRole="button" style={styles.account} disabled={busy} onPress={() => {
          if (!signedIn) { navigate('account'); return }
          Alert.alert(t('退出登录？'), undefined, [
            { text: t('取消'), style: 'cancel' },
            { text: t('退出登录'), style: 'destructive', onPress: () => void signOut() },
          ])
        }}>
          <Text style={styles.accountLabel}>{t(signedIn ? '退出登录' : '去登录')}</Text>
        </Pressable>
        {signedIn && <Pressable accessibilityRole="button" style={styles.link} disabled={busy} onPress={() => navigate('security')}>
          <Text style={styles.linkLabel}>{t('注销账号')}</Text>
        </Pressable>}
      </>}
      {section === 'language' && <View style={styles.card}>
        {[{ code: 'system', label: t('跟随系统') } as const, ...LANGS].map((item, index) =>
          <Pressable accessibilityRole="radio" accessibilityState={{ checked: lang === item.code }} key={item.code}
            style={[styles.row, index > 0 && styles.border]} onPress={() => void selectLanguage(item.code)}>
            <Text style={[styles.label, lang === item.code && styles.current]}>{item.label}</Text>
            {lang === item.code && <Check size={21} color="#fb2637" />}
          </Pressable>)}
      </View>}
      {section === 'reminder' && <>
        <View style={styles.card}>
          <Toggle label={t('训练提醒')} checked={prefs.reminderEnabled} onChange={reminderEnabled => setPreference({ reminderEnabled })} />
          <View style={[styles.row, styles.border]}>
            <Text style={styles.label}>{t('每天提醒时间')}</Text>
            <TextInput accessibilityLabel={t('每天提醒时间')} placeholder="HH:mm" value={reminder} style={[d.input, styles.clock]}
              editable={prefs.reminderEnabled} onChangeText={setReminder} maxLength={5} />
          </View>
        </View>
        <Text style={d.muted}>{t('到设定时间还没训练时，在首页提示你。')}</Text>
        <ServiceButton label={t('保存提醒时间')} disabled={!prefs.reminderEnabled} onPress={() => {
          if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(reminder)) { setStatus('请输入 24 小时制时间，例如 19:00。'); return }
          setPreference({ reminderTime: reminder })
          setStatus('提醒时间已保存。')
        }} />
      </>}
      {section === 'about' && <>
        <View style={styles.brand}>
          <ServiceBrand />
          <Text style={d.muted}>{t('版本')} {Application.nativeApplicationVersion ?? '—'}</Text>
        </View>
        <ServiceButton disabled={busy} onPress={checkUpdate} label={t(busy ? '正在检查…' : '检查更新')} kind="secondary" />
        {update && <UpdatePrompt update={update} onClose={() => setUpdate(undefined)} />}
        {!!status && <Text style={d.muted} accessibilityLiveRegion="polite">{t(status)}</Text>}
        <View style={styles.card}>
          {legalSections.map((item, index) => <View key={item.title}>
            <Menu border={index > 0} label={t(item.title)} expanded={opened === item.title} action={() => setOpened(opened === item.title ? '' : item.title)} />
            {opened === item.title && <View style={styles.form}>
              {item.body.map(text => <Text key={text} style={styles.muted}>{t(text)}</Text>)}
            </View>}
          </View>)}
        </View>
      </>}
      {section === 'feedback' && <>
        <View style={d.card}>
          <TextInput accessibilityLabel={t('意见反馈')} style={styles.feedback} placeholder={t('描述你遇到的问题或建议')} value={feedback}
            editable={!busy} onChangeText={setFeedback} multiline maxLength={2000} />
          <Text style={styles.count}>{feedback.length}/2000</Text>
          <View style={[styles.images, styles.border]}>
            {attachments.map((item, index) => <Pressable accessibilityRole="button" accessibilityLabel={t('移除图片')}
              disabled={busy} key={item.uri + index}
              onPress={() => setAttachments(items => items.filter((_, i) => i !== index))}>
              <Image source={{ uri: item.uri }} style={styles.thumbnail} />
              <View style={styles.remove}><X size={14} color="#fff" /></View>
            </Pressable>)}
            {attachments.length < 3 && <Pressable accessibilityRole="button" disabled={busy} accessibilityLabel={t('添加图片')}
              style={styles.add} onPress={() => void addImages().catch(() => setStatus('无法选择图片，请重试。'))}>
              <ImagePlus color="#80828a" size={25} /><Text style={d.muted}>{attachments.length}/3</Text>
            </Pressable>}
          </View>
          <Text style={d.muted}>{t('支持 JPG、PNG、WebP，单张最大 5 MB。')}</Text>
        </View>
        <ServiceButton label={t('提交反馈')} disabled={busy || !feedback.trim()} onPress={() => void sendFeedback()} />
      </>}
      {section !== 'about' && !!status && <Text style={styles.muted} accessibilityLiveRegion="polite">{t(status)}</Text>}
    </ScrollView>
  </View>
}

function Menu({ label, value, action, border, expanded }: {
  label: string; value?: string; action: () => void; border?: boolean; expanded?: boolean
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{ expanded }} style={[styles.row, border && styles.border]} onPress={action}>
    <Text style={[styles.label, styles.grow]}>{label}</Text>
    {!!value && <Text style={styles.value}>{value}</Text>}
    <ChevronRight size={18} color="#999" style={expanded ? styles.rotated : undefined} />
  </Pressable>
}

function Toggle({ label, checked, onChange, border }: {
  label: string; checked: boolean; onChange: (value: boolean) => void; border?: boolean
}) {
  return <Pressable accessibilityRole="switch" accessibilityState={{ checked }} style={[styles.row, border && styles.border]}
    onPress={() => onChange(!checked)}>
    <Text style={[styles.label, styles.grow]}>{label}</Text>
    <View style={[styles.track, checked && styles.active]}>
      <View style={styles.thumb} />
    </View>
  </Pressable>
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8f8f8' },
  header: { height: 56, backgroundColor: '#fff', paddingHorizontal: 56, justifyContent: 'center', alignItems: 'center' },
  back: { position: 'absolute', left: 5, width: 44, height: 46, alignItems: 'center', justifyContent: 'center' },
  page: { padding: 15, paddingBottom: 32, gap: 15 },
  title: { color: '#030305', fontWeight: '500', fontSize: 18 },
  muted: { color: '#707174', lineHeight: 21 },
  card: { backgroundColor: '#fff', paddingHorizontal: 14, borderRadius: 13 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 60 },
  label: { fontSize: 14, fontWeight: '500', color: '#08090a' },
  grow: { flex: 1, marginRight: 10 },
  value: { fontSize: 13, color: '#999', maxWidth: '48%' },
  border: { borderTopWidth: 1, borderColor: '#e8eaed' },
  rotated: { transform: [{ rotate: '90deg' }] },
  track: { minWidth: 51, minHeight: 31, borderRadius: 16, backgroundColor: '#dbdce1', padding: 1.5, marginRight: 4 },
  active: { alignItems: 'flex-end', backgroundColor: '#f52939' },
  thumb: { width: 28, height: 28, backgroundColor: '#fff', borderRadius: 14, elevation: 1 },
  account: { minHeight: 60, justifyContent: 'center', alignItems: 'center', backgroundColor: '#fff', borderRadius: 13 },
  accountLabel: { color: '#f52939', fontSize: 20 },
  link: { minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  linkLabel: { color: '#999', textDecorationLine: 'underline', fontSize: 14 },
  form: { paddingVertical: 14, gap: 12 },
  current: { color: '#fb2637' },
  brand: { paddingVertical: 18, alignItems: 'center' },
  clock: { minWidth: 94, textAlign: 'center', fontWeight: '600', fontVariant: ['tabular-nums'] },
  feedback: { minHeight: 158, textAlignVertical: 'top', padding: 0, fontSize: 15, color: '#141719' },
  count: { color: '#888b91', alignSelf: 'flex-end', fontSize: 12 },
  images: { flexDirection: 'row', gap: 12, flexWrap: 'wrap', paddingTop: 16 },
  thumbnail: { width: 80, height: 80, borderRadius: 10 },
  remove: { position: 'absolute', top: 3, right: 3, backgroundColor: '#0009', borderRadius: 11, width: 22, height: 22,
    alignItems: 'center', justifyContent: 'center' },
  add: { backgroundColor: '#f4f5f6', alignItems: 'center', justifyContent: 'center', width: 80, height: 80, borderRadius: 10, gap: 5 },
})
