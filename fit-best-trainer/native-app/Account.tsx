import Check from 'lucide-react-native/icons/check'
import ArrowLeft from 'lucide-react-native/icons/arrow-left'
import CircleHelp from 'lucide-react-native/icons/circle-question-mark'
import Eye from 'lucide-react-native/icons/eye'
import EyeOff from 'lucide-react-native/icons/eye-off'
import { DetailHeader, detailStyles as d } from './DetailUI'
import { ServiceSheet } from './ServiceUI'
import { applicationId, nativeApplicationVersion } from 'expo-application'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { ActivityIndicator, Alert, BackHandler, Keyboard, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import { flushMachineSessions } from '../src/api'
import {
  bindSocial, loginWithSocial, loginWithWechatCode, normalizeEmail, sendEmailCode,
  sendSmsCode, sendWechatBindCode, submitWechatPhone, updateAccount, type SocialLink,
} from '../src/utils/auth'
import { legalSections } from '../src/utils/legalSections'
import { checkAccount, contactError, signInTrainer } from './accountAccess'
import { authorizeWechat } from './wechatAuth'
import { authorizeSocial, availableProviders, type Provider } from './socialAuth'
import SocialMark from './SocialMark'
import { isWechatTestBuild, loginFlow, type LoginStep } from './loginFlow'
import LoginFeedback from './LoginFeedback'
import LoginWelcome, { WechatMark, type AccountEntry } from './LoginWelcome'
import VerificationEntry from './VerificationEntry'
import { useCodeCooldown } from './useCodeCooldown'

type ErrorField = 'social' | 'account' | 'password' | 'code' | 'agreement'
type WechatBinding = { ticket: string; expiresAt: number; origin: 'phone' | 'email' }
const device = `trainer-${Platform.OS}`
const wechatTest = Platform.OS === 'android' && isWechatTestBuild(applicationId, nativeApplicationVersion)
const expired = '绑定已过期，请重新授权微信登录'

export default function Account({ onSignedIn, onRecover }: {
  onSignedIn: () => void; onRecover: () => void
}) {
  const { t } = useTranslation()
  const insets = useSafeAreaInsets()
  const [account, setAccount] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [entry, setEntry] = useState<AccountEntry>()
  const registering = entry === 'register'
  const [step, setStep] = useState<LoginStep>('phone')
  const [bindingInfo, setBindingInfo] = useState<WechatBinding>()
  const [socialLink, setSocialLink] = useState<SocialLink>()
  const [authorization, setAuthorization] = useState<AbortController>()
  const { recovery, binding, enteringCode, password: usesPassword, contact, mode, codeStep, back, showOtherMethods } = loginFlow(step, wechatTest)
  const phone = contact === 'sms'
  const emailRegistration = registering && !phone
  const [reveal, setReveal] = useState(false)
  const [agreed, setAgreed] = useState(false)
  const [policy, setPolicy] = useState<'隐私政策' | '用户协议'>()
  const [supportOpen, setSupportOpen] = useState(false)
  const [feedback, setFeedback] = useState(false)
  const [region, setRegion] = useState(false)
  const target = phone ? account.trim() : normalizeEmail(account)
  const cooldown = useCodeCooldown(`${binding ? 'bind' : 'login'}:${contact}:${target}`)
  const [providers, setProviders] = useState<Provider[]>([])
  useEffect(() => {
    let active = true
    void availableProviders().then(items => { if (active) setProviders(items) })
    return () => { active = false }
  }, [])
  const [pendingAction, setPendingAction] = useState<'form' | 'wechat' | Provider>()
  const pending = !!pendingAction
  const socialBusy = pendingAction === 'apple' || pendingAction === 'google'
  const [error, setError] = useState<{ field: ErrorField; message: string }>()
  const inFlight = useRef(false)
  useEffect(() => () => authorization?.abort(), [authorization])

  function fieldError(field: ErrorField) {
    return error?.field === field && <Text accessibilityLiveRegion="polite"
      style={[d.error, field === 'agreement' && styles.agreementError]}>{t(error.message)}</Text>
  }

  function go(next: LoginStep) {
    if (inFlight.current) return
    if (next.startsWith('recover')) setSocialLink(undefined)
    Keyboard.dismiss()
    if (loginFlow(next).contact !== contact) setAccount('')
    setStep(next)
    setReveal(false)
    setPassword('')
    setCode('')
    setError(undefined)
  }

  function leaveBinding() {
    setBindingInfo(undefined)
    setAccount('')
    setCode('')
    setError(undefined)
    setStep(bindingInfo?.origin ?? 'phone')
  }

  function leaveForm() {
    if (authorization) return authorization.abort()
    if (pending || inFlight.current) return
    if (step === 'wechatPhone') return leaveBinding()
    if (back) return go(back)
    go('phone')
    setAccount('')
    setAgreed(false)
    setSocialLink(undefined)
    setEntry(undefined)
  }

  const handleBack = useEffectEvent(() => {
    if (!entry) return false
    leaveForm()
    return true
  })
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => handleBack())
    return () => listener.remove()
  }, [])

  function showWechatError(message: string) {
    Alert.alert(t('微信登录'), t(message), [{ text: t('知道了') }], { cancelable: true })
  }

  function finishLogin() {
    setSocialLink(undefined)
    void flushMachineSessions().catch(() => undefined)
    setPassword('')
    setCode('')
    setBindingInfo(undefined)
    if (recovery) onRecover()
    else onSignedIn()
  }

  async function startSocial(provider: Provider) {
    if (pending || inFlight.current) return
    Keyboard.dismiss()
    if (!agreed) return setError({ field: 'agreement', message: '请先阅读并同意用户协议与隐私政策' })
    setError(undefined)
    inFlight.current = true
    setPendingAction(provider)
    try {
      let appleName: string | undefined
      const result = await loginWithSocial(provider, device, async nonce => {
        const auth = await authorizeSocial(provider, nonce)
        if (auth === 'configuration') {
          setError({ field: 'social', message: 'Google 登录配置异常，请使用其他方式登录。' })
          return null
        }
        if (auth === 'cancelled') return null
        if (typeof auth !== 'object') throw new Error('Social authorization failed')
        if (provider === 'apple' && 'nickname' in auth) appleName = auth.nickname
        return auth.idToken
      })
      if (!result) return
      if ('account' in result) {
        const { id, nickname } = result.account
        checkAccount(id)
        if (appleName && appleName.length <= 20 && (!nickname.trim() || nickname === 'FitBest 用户')) {
          // This optional profile update must not turn a successful login into an error.
          await updateAccount(id, { nickname: appleName }).catch(() => undefined)
          checkAccount(id)
        }
        return finishLogin()
      }
      Alert.alert(provider === 'apple' ? t('关联 Apple 账号') : t('关联 Google 账号'), provider === 'apple' ? t('该邮箱已有 FitBest 账号。是否登录原账号并关联本次 Apple 授权？') : t('该邮箱已有 FitBest 账号。是否登录原账号并关联本次 Google 授权？'), [
        { text: t('取消'), style: 'cancel' },
        { text: t('确认关联'), onPress: () => {
          setEntry('login')
          setSocialLink(result)
          setStep('email')
          setAccount('')
          setPassword('')
          setCode('')
        } },
      ])
    } catch {
      setError({ field: 'social', message: provider === 'apple' ? 'Apple 登录失败，请重新授权。' : 'Google 登录失败，请重新授权。' })
    } finally {
      inFlight.current = false
      setPendingAction(undefined)
    }
  }

  async function startWechat() {
    if (!entry || !showOtherMethods || pending || inFlight.current || (step !== 'phone' && step !== 'email')) return
    Keyboard.dismiss()
    if (!agreed) return setError({ field: 'agreement', message: '请先阅读并同意用户协议与隐私政策' })
    const controller = new AbortController()
    inFlight.current = true
    setAuthorization(controller)
    setPendingAction('wechat')
    setError(undefined)
    try {
      const authCode = await authorizeWechat(controller.signal)
      if (!authCode || controller.signal.aborted) return
      setAuthorization(undefined)
      const result = await loginWithWechatCode(authCode, device)
      if ('account' in result) {
        checkAccount(result.account.id)
        finishLogin()
      } else {
        setBindingInfo({ ticket: result.bindTicket, origin: step, expiresAt: Date.now() + 600_000 })
        setStep('wechatPhone')
        setPassword('')
        setReveal(false)
        setAccount('')
      }
    } catch (reason) {
      showWechatError(reason instanceof Error ? reason.message : '微信授权失败，请重试。')
    } finally {
      inFlight.current = false
      setAuthorization(undefined)
      setPendingAction(undefined)
    }
  }

  function bindingExpired() {
    if (!binding || (bindingInfo && Date.now() < bindingInfo.expiresAt)) return false
    leaveBinding()
    showWechatError(expired)
    return true
  }

  async function signIn(secret: string) {
    if (emailRegistration || (!usesPassword && !enteringCode) || pending || inFlight.current) return
    if (bindingExpired()) return
    const invalid = contactError(contact, account)
    if (invalid) return setError({ field: 'account', message: invalid })
    if (!agreed) return setError({ field: 'agreement', message: '请先阅读并同意用户协议与隐私政策' })
    inFlight.current = true
    setPendingAction('form')
    setError(undefined)
    try {
      if (binding) {
        const user = await submitWechatPhone(bindingInfo?.ticket ?? '', target, secret, device)
        checkAccount(user.id)
      } else {
        const user = await signInTrainer(mode, account, secret, recovery || !!socialLink, device)
        if (socialLink) {
          setSocialLink(undefined)
          try {
            await bindSocial(user.id, socialLink)
          } catch {
            Alert.alert(socialLink.provider === 'apple' ? t('已登录原账号，Apple 关联失败，请重新授权。') : t('已登录原账号，Google 关联失败，请重新授权。'))
          }
          checkAccount(user.id)
        }
      }
      finishLogin()
    } catch (reason) {
      if (binding && reason instanceof Error && reason.message === expired) {
        leaveBinding()
        return showWechatError(expired)
      }
      if (enteringCode) setCode('')
      setError({ field: mode === 'password' ? 'password' : 'code', message: reason instanceof Error ? reason.message : '登录失败' })
    } finally {
      inFlight.current = false
      setPendingAction(undefined)
    }
  }

  async function sendCode() {
    if (!codeStep || pending || inFlight.current) return
    if (bindingExpired()) return
    const invalid = contactError(contact, account)
    if (invalid) return setError({ field: 'account', message: invalid })
    if (!agreed) {
      Keyboard.dismiss()
      return setError({ field: 'agreement', message: '请先阅读并同意用户协议与隐私政策' })
    }
    if (cooldown.seconds) {
      if (!enteringCode) go(codeStep)
      return
    }
    Keyboard.dismiss()
    inFlight.current = true
    setPendingAction('form')
    setError(undefined)
    try {
      const result = await (binding ? sendWechatBindCode(target) : phone ? sendSmsCode(target) : sendEmailCode(target))
      cooldown.start(result.cooldown)
      setCode('')
      setStep(codeStep)
    } catch (reason) {
      setError({ field: enteringCode ? 'code' : 'account', message: reason instanceof Error ? reason.message : '获取验证码失败' })
    } finally {
      inFlight.current = false
      setPendingAction(undefined)
    }
  }

  if (!entry) return <LoginWelcome onSelect={setEntry}/>

  const title = enteringCode ? (phone ? '手机号验证' : '邮箱验证') : binding ? '绑定手机号' : recovery ? '找回密码' : step === 'phonePassword' ? '手机密码登录'
    : registering ? '注册' : '登录'
  const accountLabel = t(phone ? '手机号' : '邮箱账号')
  const action = usesPassword ? (registering ? '账号注册' : '登录')
    : recovery || cooldown.seconds ? '继续' : '获取验证码'
  const disabled = pending || !target || (usesPassword && !password)
  const Visibility = reveal ? EyeOff : Eye
  const agreement = <View>
    <View style={styles.agreement}>
      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: agreed }} disabled={pending}
        style={styles.checkRow} onPress={() => {
          setAgreed(value => !value)
          if (error?.field === 'agreement') setError(undefined)
        }}>
        <View style={[styles.checkbox, agreed && styles.checked]}>
          {agreed && <Check color="white" size={14} strokeWidth={3}/>}
        </View>
        <Text style={styles.caption}>{t('我同意 FitBest 的')}</Text>
      </Pressable>
      <Pressable accessibilityRole="link" disabled={pending} onPress={() => setPolicy('隐私政策')} style={styles.legal}>
        <Text style={styles.link}>{t('隐私政策')}</Text>
      </Pressable>
      <Text style={styles.caption}>{t('和')}</Text>
      <Pressable accessibilityRole="link" disabled={pending} onPress={() => setPolicy('用户协议')} style={styles.legal}>
        <Text style={styles.link}>{t('用户协议')}</Text>
      </Pressable>
    </View>
    {fieldError('agreement')}
  </View>

  const policyModal = policy && <Modal visible animationType="slide" onRequestClose={() => setPolicy(undefined)}>
    <SafeAreaView style={d.screen}>
      <DetailHeader title={t(policy)} onBack={() => setPolicy(undefined)}/>
      <ScrollView contentContainerStyle={d.content}>
        {legalSections.filter(section => section.title === (policy === '隐私政策' ? '隐私说明' : '用户协议')).map(section =>
          <View key={section.title} style={d.card}>
            {section.body.map(line => <Text key={line} style={styles.paragraph}>{t(line)}</Text>)}
          </View>)}
      </ScrollView>
    </SafeAreaView>
  </Modal>

  return <SafeAreaView style={styles.page}>
    <View style={styles.header}>
      <Pressable accessibilityRole="button" accessibilityLabel={t(authorization ? '取消微信授权' : '返回')} style={styles.back} disabled={pending && !authorization}
        onPress={leaveForm}>
        <ArrowLeft size={26} color="#111" strokeWidth={2.2}/>
      </Pressable>
      {!back && <Pressable accessibilityRole="button" accessibilityLabel={t('问题反馈')} disabled={pending}
        onPress={() => { Keyboard.dismiss(); setFeedback(true) }} style={styles.feedback}>
        <CircleHelp color="#222" size={23} strokeWidth={1.6}/>
      </Pressable>}
    </View>
    <ScrollView key={step} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
      <Text accessibilityRole="header" style={styles.heading}>{t(title)}</Text>
      {step === 'wechatPhone' && <Text style={styles.bindingHint}>
        {t('首次微信登录，请验证手机号。验证后会关联该手机号对应的 FitBest 账号，没有账号将自动注册。')}
      </Text>}
      {!back && <View accessibilityRole="tablist" style={styles.tabs}>
        {([['phone', '手机'], ['email', '邮箱']] as const).map(([key, label]) =>
          <Pressable accessibilityRole="tab" accessibilityState={{ selected: step === key }} key={key}
            style={styles.tab} disabled={pending} onPress={() => { if (step !== key) go(key) }}>
            <Text style={[styles.tabText, step === key && styles.active]}>{t(label)}</Text>
            {step === key && <View style={styles.underline}/>}
          </Pressable>)}
      </View>}
      {enteringCode ? <VerificationEntry phone={phone} target={target} pending={pending}
        code={code} seconds={cooldown.seconds} error={error?.message}
        onChange={digits => { setCode(digits); setError(undefined) }}
        onComplete={digits => void signIn(digits)} onResend={() => void sendCode()}/> : <>
        <View style={[styles.form, phone && styles.phoneForm, back && styles.secondary]}>
          <View style={styles.field}>
            {phone && <Pressable accessibilityRole="button" accessibilityLabel={t('选择区号')}
              disabled={pending} onPress={() => { Keyboard.dismiss(); setRegion(true) }} style={styles.prefix}>
              <Text style={styles.number}>+86</Text>
            </Pressable>}
            <TextInput accessibilityLabel={accountLabel} style={styles.input} autoCapitalize="none" autoCorrect={false}
              placeholder={accountLabel} placeholderTextColor="#999a9e" keyboardType={phone ? 'phone-pad' : 'email-address'}
              maxLength={phone ? 11 : 254} autoComplete={phone ? 'tel' : 'email'} value={account} editable={!pending}
              onChangeText={value => { setAccount(phone ? value.replace(/\D/g, '') : value); setCode(''); setError(undefined) }}/>
          </View>
          {fieldError('account')}
          {usesPassword && <>
            <View style={[styles.field, styles.next]}>
              <TextInput accessibilityLabel={t('密码')} placeholder={t('密码')} placeholderTextColor="#999a9e"
                style={styles.input} secureTextEntry={!reveal} autoComplete={registering ? 'off' : 'current-password'} autoCapitalize="none" autoCorrect={false}
                maxLength={32} value={password} editable={!pending} onChangeText={value => { setPassword(value); setError(undefined) }}/>
              {!!password && <Pressable accessibilityRole="button" accessibilityLabel={t(reveal ? '隐藏密码' : '显示密码')}
                style={styles.eye} disabled={pending} onPress={() => setReveal(value => !value)}>
                <Visibility size={22} color="#85858a"/>
              </Pressable>}
            </View>
            {fieldError('password')}
          </>}
          <Pressable accessibilityRole="button" disabled={disabled || emailRegistration}
            accessibilityState={{ busy: pending, disabled: disabled || emailRegistration }}
            style={({ pressed }) => [styles.primary, step === 'phone' && styles.phoneButton, registering && !phone && styles.registerButton,
              disabled && pendingAction !== 'form' && styles.disabled, pressed && styles.pressed]}
            onPress={() => { Keyboard.dismiss(); void (usesPassword ? signIn(password) : sendCode()) }}>
            {pendingAction === 'form' ? <ActivityIndicator color="#fff"/> : <Text style={[styles.primaryText, disabled && styles.disabledText]}>{t(action)}</Text>}
          </Pressable>
          {usesPassword && !registering && <Pressable style={styles.help} accessibilityRole="button" disabled={pending}
            onPress={() => go(phone ? 'recoverPhone' : 'recoverEmail')}>
            <Text style={styles.forgot}>{t('忘记密码？')}</Text>
          </Pressable>}
          {recovery && <Pressable accessibilityRole="button" style={styles.help} disabled={pending}
            onPress={() => { Keyboard.dismiss(); setSupportOpen(true) }}>
            <Text style={styles.caption}>{t('联系支持')}</Text>
          </Pressable>}
        </View>
        <View style={[styles.footer, { paddingBottom: Math.max(16, 59 - insets.bottom) }]}>
          {agreement}
          {socialLink && <Pressable accessibilityRole="button" disabled={pending} onPress={() => setSocialLink(undefined)}>
            <Text style={styles.other}>{socialLink.provider === 'apple' ? t('登录后关联 Apple · 取消关联') : t('登录后关联 Google · 取消关联')}</Text>
          </Pressable>}
          {!socialLink && (showOtherMethods || (providers.length > 0 && (step === 'phone' || step === 'email'))) && <>
            <Text style={styles.other}>{t('其他登录方式')}</Text>
            {error?.field === 'social' && <Text accessibilityRole="alert" accessibilityLiveRegion="assertive"
              style={styles.socialError}>{t(error.message)}{error.message === 'Google 登录配置异常，请使用其他方式登录。' ? ' (DEVELOPER_ERROR)' : ''}</Text>}
            <View style={styles.methods}>
            {showOtherMethods && <Pressable accessibilityRole="button" accessibilityLabel={t(authorization ? '取消微信授权' : '微信一键登录')}
              accessibilityState={{ busy: pendingAction === 'wechat' }} disabled={pending && !authorization}
              onPress={() => authorization ? authorization.abort() : void startWechat()}
              style={({ pressed }) => [styles.method, pressed && styles.pressed]}>
              {pendingAction === 'wechat' ? <ActivityIndicator color="#07c160"/> : <WechatMark/>}
            </Pressable>}
            {providers.map(provider => <Pressable key={provider} accessibilityRole="button"
              accessibilityLabel={provider === 'google' ? t('使用 Google 登录') : t('使用 Apple 登录')}
              accessibilityState={{ busy: pendingAction === provider }} disabled={pending}
              onPress={() => void startSocial(provider)}
              style={({ pressed }) => [styles.method, pressed && styles.pressed]}>
              {pendingAction === provider && !socialBusy ? <ActivityIndicator color="#555"/> : <SocialMark provider={provider}/>}
            </Pressable>)}
            </View>
          </>}
        </View>
      </>}
    </ScrollView>
    {feedback && <LoginFeedback onClose={() => setFeedback(false)}/>}
    {region && <ServiceSheet title={t('选择区号')} onClose={() => setRegion(false)}>
      <Pressable accessibilityRole="radio" accessibilityState={{ checked: true }}
        style={[d.card, d.row]} onPress={() => setRegion(false)}>
        <Text style={[styles.paragraph, styles.grow]}>{t('中国大陆')}  +86</Text>
        <Check color="#f62839" size={20}/>
      </Pressable>
      <Text style={styles.paragraph}>{t('目前仅支持中国大陆手机号。')}</Text>
    </ServiceSheet>}
    {supportOpen && <ServiceSheet title={t('联系支持')} onClose={() => setSupportOpen(false)}>
      <View style={d.card}>
        <Text style={styles.paragraph}>{t('可通过 FitBest 官网联系支持。')}</Text>
        <Text style={styles.caption} selectable>https://cloud.thinkfiter.com/fitbestwebsite/#contact</Text>
      </View>
    </ServiceSheet>}
    {policyModal}
    {socialBusy && <View style={styles.busyBackdrop} accessibilityViewIsModal>
      <View accessible accessibilityRole="progressbar" accessibilityState={{ busy: true }}
        accessibilityLabel={t('正在登录…')} style={styles.busyCard}>
        <ActivityIndicator size="large" color="#f62839"/>
        <Text style={styles.busyText}>{t('正在登录…')}</Text>
      </View>
    </View>}
  </SafeAreaView>
}

const styles = StyleSheet.create({
  socialError: { textAlign: 'center', color: '#b42318', fontSize: 14, lineHeight: 20, marginVertical: 6 },
  busyBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(15,18,25,0.22)', alignItems: 'center', justifyContent: 'center' },
  busyCard: { backgroundColor: '#fff', borderRadius: 20, minWidth: 142, padding: 24, gap: 14, alignItems: 'center' },
  busyText: { color: '#24262b', fontSize: 15, fontWeight: '600' },
  page: { flex: 1, backgroundColor: '#fff' },
  header: { height: 56, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  back: { width: 60, height: 56, alignItems: 'center', justifyContent: 'center' },
  feedback: { width: 48, height: 48, marginRight: 10, alignItems: 'center', justifyContent: 'center' },
  content: { flexGrow: 1, paddingTop: 20 },
  heading: { color: '#101012', fontWeight: '800', fontSize: 25, lineHeight: 36, paddingHorizontal: 15 },
  bindingHint: { color: '#68696e', fontSize: 14, lineHeight: 22, marginTop: 12, paddingHorizontal: 15 },
  tabs: { flexDirection: 'row', marginTop: 20 },
  tab: { minWidth: 68, paddingHorizontal: 15, minHeight: 54, alignItems: 'center', justifyContent: 'center' },
  tabText: { color: '#69696b', fontSize: 16, fontWeight: '500' },
  active: { color: '#101012', fontWeight: '700' },
  underline: { position: 'absolute', bottom: 9, width: 32, height: 2, borderRadius: 1, backgroundColor: '#111' },
  form: { paddingHorizontal: 15, marginTop: 16 },
  phoneForm: { marginTop: 10 },
  secondary: { marginTop: 40 },
  field: { minHeight: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 17, borderRadius: 10, backgroundColor: '#f6f6f7' },
  next: { marginTop: 36 },
  input: { flex: 1, minHeight: 48, fontSize: 16, color: '#151619', paddingVertical: 8, paddingHorizontal: 0 },
  prefix: { minHeight: 46, minWidth: 40, justifyContent: 'center' },
  number: { color: '#18181a', fontSize: 17, fontWeight: '500' },
  eye: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -10 },
  primary: { marginTop: 30, minHeight: 56, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#f62839', borderRadius: 11 },
  registerButton: { marginTop: 24 },
  phoneButton: { marginTop: 36 },
  disabled: { backgroundColor: '#e9e9eb' },
  disabledText: { color: '#88898c' },
  primaryText: { color: '#fff', fontSize: 18, fontWeight: '600', textAlign: 'center' },
  pressed: { opacity: .68 },
  help: { marginTop: 30, alignSelf: 'center', justifyContent: 'center', minHeight: 48, paddingHorizontal: 10 },
  forgot: { color: '#55565a', fontSize: 15, fontWeight: '400' },
  footer: { marginTop: 'auto', paddingHorizontal: 15, paddingTop: 30 },
  agreement: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', flexWrap: 'wrap', columnGap: 3 },
  agreementError: { textAlign: 'center' },
  checkRow: { flexDirection: 'row', alignItems: 'center', minHeight: 36, gap: 16 },
  checkbox: { width: 20, height: 20, borderRadius: 2, borderColor: '#b9babc', borderWidth: 1.2, alignItems: 'center', justifyContent: 'center' },
  checked: { backgroundColor: '#f62839', borderColor: '#f62839' },
  caption: { fontSize: 14, color: '#68696e', lineHeight: 20 },
  legal: { justifyContent: 'center', minHeight: 36 },
  link: { fontSize: 14, color: '#ed2335', lineHeight: 20, fontWeight: '500' },
  methods: { flexDirection: 'row', justifyContent: 'center', gap: 30 },
  other: { marginTop: 18, fontSize: 15, lineHeight: 21, color: '#8f9094', textAlign: 'center' },
  method: { alignSelf: 'center', marginTop: 16, width: 45, height: 45, borderRadius: 23, backgroundColor: '#f5f5f6',
    justifyContent: 'center', alignItems: 'center' },
  paragraph: { color: '#484a50', fontSize: 14, lineHeight: 23 },
  grow: { flex: 1 },
})
