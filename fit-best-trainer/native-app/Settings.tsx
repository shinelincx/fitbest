import * as Application from 'expo-application'
import { launchImageLibraryAsync } from 'expo-image-picker'
import { randomUUID } from 'expo-crypto'
import { useRef, useState } from 'react'
import { Alert, Image, Linking, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native'
import { getAccessUserId, request } from '../src/api/client'
import { getLangSetting, LANGS, setLanguage, type LangSetting } from '../src/i18n'
import { legalSections } from '../src/utils/legalSections'
import { getPrefs, updatePrefs, type Prefs } from '../src/utils/prefs'
import { isCloudAuthed } from '../src/utils/auth'

export type SettingsLink = 'security' | 'identities' | 'data' | 'warehouse'
type Section = 'main' | 'preferences' | 'language' | 'reminder' | 'about' | 'feedback'
type Attachment = { uri: string; mimeType: string; name: string }
type Update = { versionName: string; buildNumber: number; downloadUrl: string; notes: Record<string, string> }

export default function Settings({ onClose, navigate }: { onClose: () => void; navigate: (key: SettingsLink) => void }) {
  const [section, setSection] = useState<Section>('main')
  const [prefs, setPrefs] = useState(getPrefs)
  const [reminder, setReminder] = useState(() => getPrefs().reminderTime)
  const [lang, setLang] = useState(getLangSetting)
  const [opened, setOpened] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const feedbackAttempt = useRef<{ content: string; key: string } | undefined>(undefined)
  const signedIn = isCloudAuthed()

  function change(next: Section) { setStatus(''); setSection(next) }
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
      const build = Number(Application.nativeBuildVersion)
      if (!Number.isSafeInteger(build) || build < 1) throw new Error()
      const update = await request<Update | undefined>('/app-releases/latest?platform=' + Platform.OS, { noRefresh: true })
      if (!update || update.buildNumber <= build) { setStatus('当前已是最新版本。'); return }
      if (!Number.isSafeInteger(update.buildNumber) || new URL(update.downloadUrl).protocol !== 'https:') throw new Error()
      Alert.alert(`发现新版本 ${update.versionName}`, update.notes.zh ?? update.notes['zh-CN'], [
        { text: '稍后', style: 'cancel' },
        { text: '下载更新', onPress: () => { void Linking.openURL(update.downloadUrl).catch(() => setStatus('更新链接无法打开。')) } },
      ])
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

  const titles = { main: '设置', preferences: '训练偏好', language: '语言', reminder: '首页训练提醒', about: '关于 FITBEST', feedback: '意见反馈' }
  return <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled"
    refreshControl={section === 'about' ? <RefreshControl refreshing={busy} onRefresh={() => void checkUpdate()} /> : undefined}>
    <Pressable accessibilityRole="button" style={styles.action} disabled={busy}
      onPress={section === 'main' ? onClose : () => change('main')}><Text>‹ 返回</Text></Pressable>
    <Text accessibilityRole="header" style={styles.title}>{titles[section]}</Text>
    {section === 'main' && <View style={styles.card}>
      {signedIn && <Menu label="登录方式" action={() => navigate('identities')} />}
      <Menu label="首页训练提醒" action={() => change('reminder')} />
      {signedIn && <Menu label="账号与安全" action={() => navigate('security')} />}
      <Menu label="训练偏好" action={() => change('preferences')} />
      <Menu label="语言" action={() => change('language')} />
      <Menu label="数据管理" action={() => navigate('data')} />
      <Menu label="仓储作业" action={() => navigate('warehouse')} />
      <Menu label="意见反馈" action={() => change('feedback')} />
      <Menu label="关于 FITBEST" action={() => change('about')} />
    </View>}
    {section === 'preferences' && <View style={styles.card}>
      <View style={styles.row}><Text>提示音</Text><Switch accessibilityLabel="提示音" value={prefs.sound}
        onValueChange={sound => setPreference({ sound })} /></View>
      <View style={styles.row}><Text>震动反馈</Text><Switch accessibilityLabel="震动反馈" value={prefs.vibration}
        onValueChange={vibration => setPreference({ vibration })} /></View>
    </View>}
    {section === 'language' && <View style={styles.card}>
      {[{ code: 'system', label: '跟随系统' } as const, ...LANGS].map(item =>
        <Pressable accessibilityRole="radio" accessibilityState={{ checked: lang === item.code }} key={item.code}
          style={styles.row} onPress={() => void selectLanguage(item.code)}>
          <Text>{item.label}</Text>{lang === item.code && <Text style={styles.accent}>✓</Text>}
        </Pressable>)}
    </View>}
    {section === 'reminder' && <View style={styles.card}>
      <View style={styles.row}><Text>训练提醒</Text><Switch value={prefs.reminderEnabled} accessibilityLabel="训练提醒"
        onValueChange={reminderEnabled => setPreference({ reminderEnabled })} /></View>
      <Text style={styles.muted}>到设定时间还没训练时，在首页提示你。</Text>
      <TextInput accessibilityLabel="每天提醒时间" placeholder="HH:mm" value={reminder} style={styles.input}
        editable={prefs.reminderEnabled} onChangeText={setReminder} maxLength={5} />
      <Pressable accessibilityRole="button" style={styles.action} disabled={!prefs.reminderEnabled}
        onPress={() => {
          if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(reminder)) { setStatus('请输入 24 小时制时间，例如 19:00。'); return }
          setPreference({ reminderTime: reminder })
          setStatus('提醒时间已保存。')
        }}><Text>保存提醒时间</Text></Pressable>
    </View>}
    {section === 'about' && <>
      <View style={styles.card}><Text style={styles.title}>FITBEST</Text><Text style={styles.muted}>版本 {Application.nativeApplicationVersion ?? '—'}</Text></View>
      {legalSections.map(item => <View key={item.title} style={styles.card}>
        <Menu label={item.title} action={() => setOpened(opened === item.title ? '' : item.title)} />
        {opened === item.title && item.body.map(text => <Text key={text} style={styles.muted}>{text}</Text>)}
      </View>)}
    </>}
    {section === 'feedback' && <View style={styles.card}>
      <TextInput accessibilityLabel="意见反馈" style={styles.input} placeholder="描述你遇到的问题或建议" value={feedback}
        editable={!busy} onChangeText={setFeedback} multiline maxLength={2000} />
      <View style={styles.row}>{attachments.map(item => <Pressable accessibilityRole="button" accessibilityLabel="移除图片"
        disabled={busy} key={item.uri} onPress={() => setAttachments(items => items.filter(other => other.uri !== item.uri))}>
        <Image source={{ uri: item.uri }} style={styles.thumbnail} />
      </Pressable>)}</View>
      {attachments.length < 3 && <Pressable accessibilityRole="button" disabled={busy}
        style={styles.action} onPress={() => void addImages().catch(() => setStatus('无法选择图片，请重试。'))}><Text>添加图片</Text></Pressable>}
      <Pressable accessibilityRole="button" disabled={busy || !feedback.trim()} style={styles.primary}
        onPress={() => void sendFeedback()}><Text style={styles.white}>提交反馈</Text></Pressable>
    </View>}
    {!!status && <Text style={styles.muted} accessibilityLiveRegion="polite">{status}</Text>}
  </ScrollView>
}

function Menu({ label, action }: { label: string; action: () => void }) {
  return <Pressable accessibilityRole="button" style={styles.row} onPress={action}><Text>{label}</Text><Text style={styles.muted}>›</Text></Pressable>
}

const styles = StyleSheet.create({
  page: { padding: 20, paddingBottom: 32, gap: 12 },
  title: { color: '#0e0f11', fontWeight: '700', fontSize: 24 },
  muted: { color: '#6b7280', lineHeight: 21 },
  card: { backgroundColor: '#fff', padding: 14, borderRadius: 12, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, gap: 8 },
  action: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start', paddingHorizontal: 10 },
  accent: { color: '#b74122', fontWeight: '600' },
  input: { minHeight: 44, borderWidth: 1, borderColor: '#e1e4e9', borderRadius: 8, padding: 10 },
  primary: { minHeight: 44, justifyContent: 'center', alignItems: 'center', backgroundColor: '#0e0f11', borderRadius: 8 },
  white: { color: '#fff', fontWeight: '700' },
  thumbnail: { width: 56, height: 56, borderRadius: 6 },
})
