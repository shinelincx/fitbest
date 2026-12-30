import { themedStyles, usePalette } from './appTheme'
import ShieldCheck from 'lucide-react-native/icons/shield-check'
import { detailStylesFor } from './DetailUI'
import { ServicePage, ServiceButton, ServiceRow, ServiceState } from './ServiceUI'
import { useEffect, useRef, useState } from 'react'
import { Alert, BackHandler, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import {
  deleteAccount, getSessionUser, isCloudAuthed, logoutAccount, maskEmail, maskPhone,
  sendSecurityCode, type Account, type Verification,
} from '../src/utils/auth'
import { checkAccount, saveAccountPassword } from './accountAccess'
import { useCodeCooldown } from './useCodeCooldown'

type Props = {
  onClose: () => void
  onLogin: () => void
} & ({
  recovery: true
  deletion?: never
  onLogout?: never
  onIdentities?: never
  onData?: never
} | {
  recovery?: false
  deletion?: boolean
  onLogout: () => void
  onIdentities: () => void
  onData: () => void
})
type Page = 'menu' | 'password' | 'recover' | 'delete'

export default function Security(props: Props) {
  const palette = usePalette()
  const { t } = useTranslation()
  const user = isCloudAuthed() ? getSessionUser() : null
  if (!user) return <ServicePage dark={palette.dark} title={t('账号与安全')} onBack={props.onClose}>
    <ServiceState dark={palette.dark} icon={<ShieldCheck color="#fb2637" size={36} />} title={t('账号与安全')} onLogin={props.onLogin} />
  </ServicePage>
  return <SecurityForm key={user.id} user={user} {...props} />
}

function SecurityForm({ user, recovery, deletion, onClose, onLogin, onLogout, onIdentities, onData }: Props & { user: Account }) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const d = detailStylesFor(palette)
  const { t } = useTranslation()
  const [view, setView] = useState<Page>(recovery ? 'recover' : deletion ? 'delete' : 'menu')
  const [old, setOld] = useState('')
  const [next, setNext] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [channel, setChannel] = useState<Verification['channel']>(user.phone ? 'phone' : 'email')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const cooldown = useCodeCooldown(channel)
  const recovering = view === 'recover' && !!user.passwordHash
  const needsCode = recovering || (view === 'delete' && !user.passwordHash)
  const phone = maskPhone(user.phone)
  const email = maskEmail(user.email)
  const contact = channel === 'phone' ? phone : email
  const passwordTitle = !user.passwordHash ? '设置密码' : recovering ? '重设密码' : '修改密码'

  function open(page: Page) {
    setView(page)
    setOld('')
    setNext('')
    setConfirmation('')
    setCode('')
    setError('')
    setNotice('')
  }

  const leaveScreen = view === 'menu' || (recovery && view === 'recover') || (deletion && view === 'delete')
  useEffect(() => {
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      if (inFlight.current) return true
      if (leaveScreen) return false
      open('menu')
      return true
    })
    return () => handler.remove()
  }, [leaveScreen])

  async function perform(task: () => Promise<void>) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError('')
    setNotice('')
    try {
      checkAccount(user.id)
      await task()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '操作失败，请重试。')
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  async function send() {
    if (!contact || cooldown.seconds) return
    const sent = await sendSecurityCode(user.id, channel)
    cooldown.start(sent.cooldown)
    setCode('')
    setNotice(t('已向 {{contact}} 发送身份验证码', { contact }))
  }

  async function save() {
    const result = await saveAccountPassword(user, {
      old, next, confirmation, verification: recovering ? { channel, code } : undefined,
    })
    if (result === 'reauth') {
      Alert.alert(t('密码已重设，请重新登录'))
      onLogin()
    } else if (recovery) {
      onClose()
    } else {
      open('menu')
      setNotice(t(user.passwordHash ? '密码已更新' : '密码已设置'))
    }
  }

  function confirmDelete() {
    if (recovery) return
    Alert.alert(t('确认注销账号？'), t('注销后不可恢复'), [
      { text: t('取消'), style: 'cancel' },
      { text: t('确认注销'), style: 'destructive', onPress: () => void perform(async () => {
        await deleteAccount(user.id, user.passwordHash ? old : undefined, user.passwordHash ? undefined : { channel, code })
        onLogout()
      }) },
    ])
  }

  function passwordField(label: string, value: string, change: (value: string) => void, current = false) {
    return <View style={styles.field}><Text style={styles.label}>{t(label)}</Text>
      <TextInput placeholderTextColor={palette.muted} keyboardAppearance={palette.dark ? 'dark' : 'light'} accessibilityLabel={t(label)} value={value} editable={!busy} onChangeText={change}
        autoComplete={current ? 'current-password' : 'new-password'} maxLength={32} secureTextEntry style={d.input} />
    </View>
  }

  return <ServicePage dark={palette.dark} key={view} title={t(view === 'menu' ? '账号与安全' : view === 'delete' ? '注销账号' : passwordTitle)}
    disabled={busy} onBack={leaveScreen ? onClose : () => open('menu')}>
    {!recovery && view === 'menu' ? <>
      <View style={styles.group}>
        <View style={styles.identity}>
          <ShieldCheck size={23} color="#20bf84" />
          <Text style={d.section}>{user.nickname}</Text>
        </View>
        {!!phone && <ServiceRow dark={palette.dark} border label={t('手机号')} value={phone} />}
        {!!email && <ServiceRow dark={palette.dark} border label={t('邮箱')} value={email} />}
      </View>
      <View style={styles.group}>
        <ServiceRow dark={palette.dark} label={t('登录方式')} disabled={busy} onPress={onIdentities} />
        <ServiceRow dark={palette.dark} border label={t(passwordTitle)} disabled={busy} onPress={() => open('password')} />
        <ServiceRow dark={palette.dark} border label={t('注销账号')} disabled={busy} onPress={() => open('delete')} />
      </View>
      <ServiceButton dark={palette.dark} label={t('退出登录')} kind="destructive" disabled={busy}
        onPress={() => Alert.alert(t('退出登录？'), undefined, [
          { text: t('取消'), style: 'cancel' },
          { text: t('退出登录'), style: 'destructive', onPress: () => void perform(async () => { await logoutAccount(); onLogout() }) },
        ])} />
    </> : <View style={d.card}>
      {view === 'delete' ? <>
        <Text style={d.error}>{t('注销后账号停止使用，云端训练记录将无法访问。本机数据和已分享的记录可能仍会保留。')}</Text>
        <ServiceRow dark={palette.dark} border label={t('数据管理')} value={t('导出备份')} disabled={busy} onPress={onData} />
        {!!user.passwordHash && passwordField('当前密码', old, setOld, true)}
      </> : <>
        {recovering && <Text style={d.muted}>{t('请重新获取身份验证码。重设密码后需要重新登录。')}</Text>}
        {view === 'recover' && !user.passwordHash && <Text style={d.muted}>{t('该账号尚未设置密码')}</Text>}
        {!!user.passwordHash && !recovering && passwordField('原密码', old, setOld, true)}
        {passwordField('新密码', next, setNext)}
        {passwordField('确认新密码', confirmation, setConfirmation)}
      </>}
      {needsCode && <>
        <Text style={d.section}>{t('验证已有登录方式')}</Text>
        {!phone && !email && <>
          <Text style={d.error}>{t('该账号没有可验证的联系方式')}</Text>
          {!recovery && <ServiceRow dark={palette.dark} label={t('登录方式')} value={t('去绑定')} onPress={onIdentities} disabled={busy}/>}
        </>}
        {(['phone', 'email'] as const).filter(item => user[item]).map(item =>
          <Pressable key={item} accessibilityRole="radio" accessibilityState={{ checked: channel === item }}
            disabled={busy} style={[styles.action, channel === item && styles.selected]}
            onPress={() => { if (item !== channel) { setChannel(item); setCode(''); setNotice(''); setError('') } }}>
            <Text style={styles.label}>{channel === item ? '●' : '○'} {item === 'phone' ? phone : email}</Text>
          </Pressable>)}
        {!!contact && <View style={styles.row}>
          <TextInput placeholderTextColor={palette.muted} keyboardAppearance={palette.dark ? 'dark' : 'light'} accessibilityLabel={t('身份验证码')} keyboardType="number-pad" value={code}
            onChangeText={value => setCode(value.replace(/\D/g, ''))} autoComplete="one-time-code"
            editable={!busy} maxLength={6} style={[d.input, styles.code]} placeholder={t('6 位验证码')} />
          <Pressable accessibilityRole="button" disabled={busy || !contact || cooldown.seconds > 0}
            onPress={() => void perform(send)} style={styles.send}>
            <Text style={styles.link}>{cooldown.seconds ? t('{{count}} 秒后重发', { count: cooldown.seconds }) : t('发送身份验证码')}</Text>
          </Pressable>
        </View>}
      </>}
    </View>}
    {!!notice && <Text accessibilityLiveRegion="polite" style={d.muted}>{notice}</Text>}
    {!!error && <Text accessibilityLiveRegion="polite" style={d.error}>{t(error)}</Text>}
    {view === 'delete' ? <ServiceButton dark={palette.dark} label={t('注销账号')}
      disabled={busy || (user.passwordHash ? !old : !contact || !/^\d{6}$/.test(code))} onPress={confirmDelete} />
      : view !== 'menu' && <>
        <ServiceButton dark={palette.dark} disabled={busy} label={t(recovering ? '确认重设密码' : '保存密码')} onPress={() => void perform(save)} />
        {!recovery && !!user.passwordHash && <ServiceButton dark={palette.dark} disabled={busy} kind="link" onPress={() => open(recovering ? 'password' : 'recover')}
          label={t(recovering ? '返回修改密码' : '忘记原密码')} />}
      </>}
  </ServicePage>
}

const stylesFor = themedStyles(palette => StyleSheet.create({
  group: { borderRadius: 14, paddingHorizontal: 15, backgroundColor: palette.card },
  identity: { flexDirection: 'row', alignItems: 'center', minHeight: 66, gap: 12 },
  field: { gap: 7 },
  label: { fontSize: 14, fontWeight: '500', color: palette.text },
  action: { minHeight: 46, borderRadius: 10, justifyContent: 'center', paddingHorizontal: 13, backgroundColor: palette.subtle },
  selected: { backgroundColor: palette.selected },
  row: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  send: { minHeight: 44, justifyContent: 'center', maxWidth: '50%' },
  link: { fontSize: 14, color: palette.accent, fontWeight: '600' },
  code: { flex: 1 },
}))
