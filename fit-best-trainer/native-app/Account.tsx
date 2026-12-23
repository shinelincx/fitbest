import Check from 'lucide-react-native/icons/check'
import { DetailHeader, detailStyles as d } from './DetailUI'
import { ServiceBrand, ServiceButton, ServicePage } from './ServiceUI'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, BackHandler, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import { getAccessUserId } from '../src/api/client'
import { flushMachineSessions } from '../src/api'
import { fetchAccountProfile, getSessionUser, isCloudAuthed, logoutAccount, maskEmail, maskPhone, normalizeEmail, restoreSharedSession, sendEmailCode, sendSmsCode, type Account as UserProfile } from '../src/utils/auth'
import { subscribeToSessionCleared } from '../src/api/clientPlatform.native'
import { legalSections } from '../src/utils/legalSections'
import { contactError, signInTrainer, type LoginMode } from './accountAccess'
import { useCodeCooldown } from './useCodeCooldown'

type ErrorField = 'account' | 'password' | 'code' | 'agreement' | 'general'

export default function Account({ onClose, onSignedIn, onSignedOut, onRecover }: {
  onClose: () => void; onSignedIn: () => void; onSignedOut: () => void; onRecover: () => void
}) {
  const { t } = useTranslation()
  const [account, setAccount] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [mode, setMode] = useState<LoginMode>('sms')
  const [recovery, setRecovery] = useState(false)
  const [agreed, setAgreed] = useState(false)
  const [termsOpen, setTermsOpen] = useState(false)
  const target = mode === 'email' ? normalizeEmail(account) : account.trim()
  const cooldown = useCodeCooldown(`${mode}:${target}`)
  const [profile, setProfile] = useState<UserProfile | undefined>(() => isCloudAuthed() ? getSessionUser() ?? undefined : undefined)
  const [pending, setPending] = useState(Boolean(getAccessUserId()))
  const [error, setError] = useState<{ field: ErrorField; message: string }>()
  const inFlight = useRef(false)

  function fieldError(field: ErrorField) {
    return error?.field === field && <Text accessibilityLiveRegion="polite" style={d.error}>{t(error.message)}</Text>
  }

  const switchMode = useCallback((next: LoginMode, recovering = recovery) => {
    setMode(next)
    setRecovery(recovering)
    if (next !== 'password') setAccount(current => contactError(next, current) ? '' : current)
    setPassword('')
    setCode('')
    setError(undefined)
  }, [recovery])

  useEffect(() => subscribeToSessionCleared(() => setProfile(undefined)), [])

  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (pending) return true
      if (!recovery) return false
      switchMode('password', false)
      return true
    })
    return () => listener.remove()
  }, [pending, recovery, switchMode])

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
      .catch(reason => {
        if (!controller.signal.aborted) setError({ field: 'general', message: reason instanceof Error ? reason.message : '读取账号失败' })
      })
      .finally(() => { if (!controller.signal.aborted) setPending(false) })
    return () => controller.abort()
  }, [])

  async function signIn() {
    if (pending || inFlight.current) return
    const invalid = contactError(mode, account)
    if (invalid) return setError({ field: 'account', message: invalid })
    if (!agreed) return setError({ field: 'agreement', message: '请先阅读并同意用户协议与隐私政策' })
    inFlight.current = true
    setPending(true)
    setError(undefined)
    try {
      const device = `trainer-${Platform.OS}`
      const user = await signInTrainer(mode, account, mode === 'password' ? password : code, recovery, device)
      void flushMachineSessions()
      setProfile(user)
      setPassword('')
      setCode('')
      if (recovery) onRecover()
      else onSignedIn()
    } catch (reason) {
      setError({ field: mode === 'password' ? 'password' : 'code', message: reason instanceof Error ? reason.message : '登录失败' })
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  async function sendCode() {
    if (mode === 'password' || cooldown.seconds || pending || inFlight.current) return
    const invalid = contactError(mode, account)
    if (invalid) return setError({ field: 'account', message: invalid })
    inFlight.current = true
    setPending(true)
    setError(undefined)
    try {
      const result = await (mode === 'sms' ? sendSmsCode(target) : sendEmailCode(target))
      cooldown.start(result.cooldown)
      setCode('')
    } catch (reason) {
      setError({ field: 'account', message: reason instanceof Error ? reason.message : '获取验证码失败' })
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  async function signOut() {
    setPending(true)
    setError(undefined)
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

  const accountLabel = t(mode === 'sms' ? '手机号' : mode === 'email' ? '邮箱' : '手机号或邮箱')
  return <ServicePage title={t(profile ? '我的' : recovery ? '找回密码' : '登录')} disabled={pending}
    onBack={recovery ? () => switchMode('password', false) : onClose}>
    <ServiceBrand />
    {profile ? <>
      <Text style={styles.nickname}>{profile.nickname}</Text>
      <ServiceButton kind="destructive" disabled={pending} label={t('退出登录')} onPress={() => void signOut()} />
    </> : <>
      <View style={d.card}>
        <View style={styles.tabs} accessibilityRole="tablist">
          {([['sms', '手机号'], ['email', '邮箱'], ['password', '密码登录']] as const).map(([key, label]) =>
            recovery && key === 'password' ? null :
            <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: mode === key }}
              disabled={pending} style={[styles.tab, mode === key && styles.selectedTab]}
              onPress={() => switchMode(key)}>
              <Text style={mode === key ? styles.active : styles.label}>{t(label)}</Text>
            </Pressable>
          )}
        </View>
        <Text style={styles.label}>{accountLabel}</Text>
        <View style={styles.inputGroup}>
          <TextInput accessibilityLabel={accountLabel} style={d.input} autoCapitalize="none" autoCorrect={false}
            keyboardType={mode === 'sms' ? 'phone-pad' : 'email-address'} maxLength={mode === 'sms' ? 11 : undefined}
            autoComplete="username" value={account} editable={!pending}
            onChangeText={value => { setAccount(value); setCode(''); setError(undefined) }} />
          {fieldError('account')}
        </View>
        {mode === 'password' ? <>
          <Text style={styles.label}>{t('密码')}</Text>
          <View style={styles.inputGroup}>
            <TextInput accessibilityLabel={t('密码')} style={d.input} secureTextEntry autoComplete="current-password"
              maxLength={32} value={password} editable={!pending} onChangeText={value => { setPassword(value); setError(undefined) }} />
            {fieldError('password')}
          </View>
          <Pressable accessibilityRole="button" style={styles.help} disabled={pending}
            onPress={() => switchMode(account.includes('@') ? 'email' : 'sms', true)}>
            <Text style={styles.link}>{t('忘记密码')}</Text>
          </Pressable>
        </> : <>
          <Text style={styles.label}>{t('验证码')}</Text>
          <View style={styles.inputGroup}>
            <View style={styles.tabs}>
              <TextInput accessibilityLabel={t('验证码')} style={[d.input, styles.code]} keyboardType="number-pad"
                autoComplete="one-time-code" maxLength={6} value={code} editable={!pending}
                onChangeText={value => { setCode(value.replace(/\D/g, '')); setError(undefined) }} />
              <Pressable accessibilityRole="button" style={styles.send} disabled={pending || cooldown.seconds > 0}
                onPress={() => void sendCode()}><Text style={cooldown.seconds ? styles.label : styles.link}>{cooldown.seconds
                  ? t('{{count}} 秒后重发', { count: cooldown.seconds }) : t('获取验证码')}</Text></Pressable>
            </View>
            {fieldError('code')}
          </View>
          {cooldown.seconds > 0 && <Text accessibilityLiveRegion="polite" style={styles.label}>
            {t('已发送至 {{target}}。可编辑上方联系方式。', { target: mode === 'sms' ? maskPhone(target) : maskEmail(target) })}
          </Text>}
          <Text style={styles.label}>{t(recovery
            ? '请使用原账号已绑定的手机号或邮箱验证。找回密码流程仅用于已有账号。'
            : '首次验证此联系方式会创建账号。游客训练记录会保留在本机的游客空间。')}</Text>
          {recovery && <Pressable accessibilityRole="link" style={styles.help} disabled={pending}
            onPress={() => void Linking.openURL('https://cloud.thinkfiter.com/fitbestwebsite/#contact')
              .catch(() => setError({ field: 'general', message: '打开失败，请重试' }))}>
            <Text style={styles.label}>{t('无法使用已绑定的手机号和邮箱？')} <Text style={styles.link}>{t('联系支持')}</Text></Text>
          </Pressable>}
        </>}
      </View>
      <View style={styles.agreement}>
        <Pressable style={styles.checkRow} accessibilityRole="checkbox" accessibilityState={{ checked: agreed }} disabled={pending}
          onPress={() => { setAgreed(!agreed); setError(undefined) }}>
          <View style={[styles.checkbox, agreed && styles.checked]}>{agreed && <Check color="#fff" size={13} strokeWidth={3} />}</View>
          <Text style={styles.label}>{t('我已阅读并同意')}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" disabled={pending} onPress={() => setTermsOpen(true)}><Text style={styles.link}>{t('用户协议与隐私政策')}</Text></Pressable>
      </View>
      {fieldError('agreement')}
      <Pressable accessibilityRole="button" style={d.primary} onPress={() => void signIn()} disabled={pending}>
        {pending ? <ActivityIndicator color="#fff" /> : <Text style={d.primaryText}>{t(recovery ? '验证并继续' : '登录')}</Text>}
      </Pressable>
    </>}
    {fieldError('general')}
    <Modal visible={termsOpen} animationType="slide" onRequestClose={() => setTermsOpen(false)}>
      <SafeAreaView style={d.screen}>
        <DetailHeader title={t('用户协议与隐私政策')} onBack={() => setTermsOpen(false)} />
        <ScrollView contentContainerStyle={d.content}>
          {legalSections.map(section => <View key={section.title} style={d.card}>
            <Text accessibilityRole="header" style={d.section}>{t(section.title)}</Text>
            {section.body.map(line => <Text key={line} style={styles.paragraph}>{t(line)}</Text>)}
          </View>)}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  </ServicePage>
}

const styles = StyleSheet.create({
  inputGroup: { gap: 4 },
  help: { minHeight: 40, justifyContent: 'center', alignSelf: 'flex-end' },
  nickname: { fontSize: 21, fontWeight: '600', color: '#0e0f11', textAlign: 'center' },
  label: { color: '#60636a', fontSize: 13, lineHeight: 20 },
  active: { color: '#111', fontWeight: '700', fontSize: 15 },
  tabs: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tab: { flex: 1, minHeight: 46, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 2, borderBottomColor: '#f1f2f4' },
  selectedTab: { borderBottomColor: '#16191c' },
  send: { maxWidth: '48%', minHeight: 46, justifyContent: 'center', paddingHorizontal: 8 },
  code: { flex: 1 },
  agreement: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 5, paddingHorizontal: 4 },
  checkRow: { minHeight: 44, alignItems: 'center', flexDirection: 'row', gap: 7 },
  checkbox: { alignItems: 'center', justifyContent: 'center', borderColor: '#bcbec2', borderWidth: 1, width: 18, height: 18, borderRadius: 9 },
  checked: { backgroundColor: '#fb2637', borderColor: '#fb2637' },
  link: { color: '#ed2236', fontWeight: '500', fontSize: 14 },
  paragraph: { color: '#484a50', fontSize: 14, lineHeight: 23 },
})
