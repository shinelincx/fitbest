import { useEffect, useState } from 'react'
import { ActivityIndicator, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { getAccessUserId } from '../src/api/client'
import { flushMachineSessions } from '../src/api'
import { fetchAccountProfile, getSessionUser, isCloudAuthed, loginAccount, loginWithEmail, loginWithSms, logoutAccount, restoreSharedSession, sendEmailCode, sendSmsCode, type Account as UserProfile } from '../src/utils/auth'
import { subscribeToSessionCleared } from '../src/api/clientPlatform.native'
import { legalSections } from '../src/utils/legalSections'

export default function Account({ onClose, onSignedIn, onSignedOut }: {
  onClose: () => void; onSignedIn: () => void; onSignedOut: () => void
}) {
  const [account, setAccount] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [mode, setMode] = useState<'sms' | 'email' | 'password'>('sms')
  const [agreed, setAgreed] = useState(false)
  const [termsOpen, setTermsOpen] = useState(false)
  const [nextCodeAt, setNextCodeAt] = useState(0)
  const [now, setNow] = useState(Date.now)
  const cooldown = Math.max(0, Math.ceil((nextCodeAt - now) / 1000))
  const [profile, setProfile] = useState<UserProfile | undefined>(() => isCloudAuthed() ? getSessionUser() ?? undefined : undefined)
  const [pending, setPending] = useState(Boolean(getAccessUserId()))
  const [error, setError] = useState('')

  useEffect(() => subscribeToSessionCleared(() => setProfile(undefined)), [])

  useEffect(() => {
    if (!cooldown) return
    const timer = setTimeout(() => setNow(Date.now()), 1000)
    return () => clearTimeout(timer)
  }, [cooldown, now])

  useEffect(() => {
    const id = getAccessUserId()
    if (!id) return
    const controller = new AbortController()
    const cached = getSessionUser()
    const load = cached?.id === id ? fetchAccountProfile(id, controller.signal) : restoreSharedSession()
    void load
      .then(value => {
        if (controller.signal.aborted || getAccessUserId() !== id) return
        if (value?.id !== id) throw new Error('账号信息不匹配，请重新登录。')
        setProfile(value)
      })
      .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '读取账号失败') })
      .finally(() => { if (!controller.signal.aborted) setPending(false) })
    return () => controller.abort()
  }, [])

  async function signIn() {
    if (!agreed) {
      setError('请先阅读并同意用户协议与隐私政策。')
      return
    }
    setPending(true)
    setError('')
    try {
      const device = `trainer-${Platform.OS}`
      const user = mode === 'password' ? await loginAccount(account, password, device)
        : mode === 'sms' ? await loginWithSms(account, code, undefined, device)
          : await loginWithEmail(account, code, undefined, device)
      void flushMachineSessions()
      setProfile(user)
      setPassword('')
      setCode('')
      onSignedIn()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '登录失败')
    } finally {
      setPending(false)
    }
  }

  async function sendCode() {
    if (mode === 'password' || cooldown) return
    const target = account.trim()
    const valid = mode === 'sms' ? /^1[3-9]\d{9}$/.test(target) : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target)
    if (!valid) {
      setError(mode === 'sms' ? '请输入正确的 11 位手机号。' : '请输入正确的邮箱地址。')
      return
    }
    setPending(true)
    setError('')
    try {
      const result = await (mode === 'sms' ? sendSmsCode(target) : sendEmailCode(target))
      const sentAt = Date.now()
      setNow(sentAt)
      setNextCodeAt(sentAt + 1000 * (result.cooldown ?? 60))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '获取验证码失败')
    } finally {
      setPending(false)
    }
  }

  async function signOut() {
    setPending(true)
    setError('')
    try {
      await logoutAccount()
    } catch {
      // A failed remote revoke must still sign out on this phone.
    } finally {
      setProfile(undefined)
      setPending(false)
      onSignedOut()
    }
  }

  const accountLabel = mode === 'sms' ? '手机号' : mode === 'email' ? '邮箱' : '手机号或邮箱'
  return <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
    <Pressable accessibilityRole="button" onPress={onClose} disabled={pending}><Text style={styles.back}>‹ 返回</Text></Pressable>
    <Text accessibilityRole="header" style={styles.title}>{profile ? '我的' : '登录'}</Text>
    {profile ? <>
      <Text style={styles.nickname}>{profile.nickname}</Text>
      <Pressable accessibilityRole="button" style={styles.button} disabled={pending}
        onPress={() => void signOut()}><Text style={styles.buttonText}>退出登录</Text></Pressable>
    </> : <>
      <View style={styles.tabs}>
        {([['sms', '手机号'], ['email', '邮箱'], ['password', '密码登录']] as const).map(([key, label]) =>
          <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: mode === key }}
            disabled={pending} style={[styles.tab, mode === key && styles.selectedTab]}
            onPress={() => { setMode(key); setAccount(''); setCode(''); setPassword(''); setError('') }}>
            <Text style={mode === key ? styles.buttonText : styles.label}>{label}</Text>
          </Pressable>
        )}
      </View>
      <Text style={styles.label}>{accountLabel}</Text>
      <TextInput accessibilityLabel={accountLabel} style={styles.field} autoCapitalize="none" autoCorrect={false}
        keyboardType={mode === 'sms' ? 'phone-pad' : 'email-address'} maxLength={mode === 'sms' ? 11 : undefined}
        autoComplete="username" value={account} editable={!pending} onChangeText={setAccount} />
      {mode === 'password' ? <>
        <Text style={styles.label}>密码</Text>
        <TextInput accessibilityLabel="密码" style={styles.field} secureTextEntry autoComplete="current-password"
          value={password} editable={!pending} onChangeText={setPassword} />
      </> : <>
        <Text style={styles.label}>验证码</Text>
        <View style={styles.tabs}>
          <TextInput accessibilityLabel="验证码" style={[styles.field, styles.code]} keyboardType="number-pad"
            autoComplete="one-time-code" maxLength={6} value={code} editable={!pending} onChangeText={setCode} />
          <Pressable accessibilityRole="button" style={styles.tab} disabled={pending || cooldown > 0}
            onPress={() => void sendCode()}><Text>{cooldown ? `${cooldown} 秒后重试` : '获取验证码'}</Text></Pressable>
        </View>
      </>}
      <View style={styles.agreement}>
        <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: agreed }} onPress={() => setAgreed(!agreed)}>
          <Text>{agreed ? '☑' : '☐'} 我已阅读并同意</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => setTermsOpen(true)}><Text style={styles.link}>用户协议与隐私政策</Text></Pressable>
      </View>
      <Pressable accessibilityRole="button" style={styles.button} onPress={() => void signIn()}
        disabled={pending || !account.trim() || (mode === 'password' ? !password : !/^\d{6}$/.test(code))}>
        {pending ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>登录</Text>}
      </Pressable>
    </>}
    {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
    <Modal visible={termsOpen} animationType="slide" onRequestClose={() => setTermsOpen(false)}>
      <ScrollView contentContainerStyle={styles.page}>
        <Pressable accessibilityRole="button" onPress={() => setTermsOpen(false)}><Text style={styles.back}>‹ 返回</Text></Pressable>
        {legalSections.map(section => <View key={section.title}>
          <Text accessibilityRole="header" style={styles.nickname}>{section.title}</Text>
          {section.body.map(line => <Text key={line} style={styles.paragraph}>{line}</Text>)}
        </View>)}
      </ScrollView>
    </Modal>
  </ScrollView>
}

const styles = StyleSheet.create({
  page: { padding: 24, gap: 12 },
  back: { color: '#6b7280', fontSize: 16, minHeight: 44 },
  title: { fontSize: 28, fontWeight: '700', color: '#0e0f11', marginBottom: 8 },
  nickname: { fontSize: 19, fontWeight: '600', color: '#0e0f11' },
  label: { color: '#6b7280', fontSize: 14 },
  tabs: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tab: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: '#eef0f3' },
  selectedTab: { backgroundColor: '#0e0f11' },
  code: { flex: 1.5 },
  agreement: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, paddingVertical: 8 },
  link: { color: '#a93217', textDecorationLine: 'underline' },
  paragraph: { marginTop: 12, color: '#4b5563', lineHeight: 21 },
  field: { borderWidth: 1, borderColor: '#d9dce1', borderRadius: 12, color: '#0e0f11', backgroundColor: '#fff', padding: 12, minHeight: 48 },
  button: { minHeight: 48, borderRadius: 12, backgroundColor: '#0e0f11', alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  buttonText: { fontWeight: '700', color: '#fff', fontSize: 16 },
  error: { color: '#b42318' },
})
