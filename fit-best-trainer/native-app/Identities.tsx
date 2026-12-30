import { themedStyles, usePalette } from './appTheme'
import UserRound from 'lucide-react-native/icons/user-round'
import { useTranslation } from 'react-i18next'
import { detailStylesFor } from './DetailUI'
import { ServicePage, ServiceButton, ServiceRow, ServiceState } from './ServiceUI'
import { useState } from 'react'
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { bindEmail, bindPhone, getSessionUser, isCloudAuthed, maskEmail, maskPhone,
  sendEmailCode, sendSecurityCode, sendSmsCode, unbindEmail, type Verification } from '../src/utils/auth'

type Action = 'phone' | 'email' | 'unbind-email'
export default function Identities({ onClose, onLogin }: { onClose: () => void; onLogin: () => void }) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const d = detailStylesFor(palette)
  const { t } = useTranslation()
  const user = isCloudAuthed() ? getSessionUser() : null
  const [action, setAction] = useState<Action>()
  const [entry, setEntry] = useState('')
  const [code, setCode] = useState('')
  const [originalCode, setOriginalCode] = useState('')
  const [channel, setChannel] = useState<Verification['channel']>(user?.phone ? 'phone' : 'email')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const requiresOriginal = Boolean(action === 'unbind-email' || (action === 'phone' && user?.phone))

  function open(next?: Action) {
    setAction(next); setEntry(''); setCode(''); setOriginalCode(''); setMessage('')
  }

  async function run(task: () => Promise<unknown>, done: string) {
    if (busy) return
    setBusy(true)
    setMessage('')
    try { await task(); setMessage(done) }
    catch (reason) { setMessage(reason instanceof Error ? reason.message : '操作失败，请重试。') }
    finally { setBusy(false) }
  }

  function save() {
    if (!user || !action) return
    const verify = requiresOriginal ? { channel, code: originalCode } : undefined
    const perform = () => void run(async () => {
      if (action === 'phone') await bindPhone(user.id, entry, code, verify, Boolean(user.phone))
      else if (action === 'email') await bindEmail(user.id, entry, code)
      else await unbindEmail(user.id, verify)
      open(undefined)
    }, '登录方式已更新。')
    if (action === 'unbind-email') Alert.alert(t('解除邮箱绑定？'), undefined, [
      { text: t('取消'), style: 'cancel' }, { text: t('确认解绑'), style: 'destructive', onPress: perform },
    ])
    else perform()
  }

  const label = t(action === 'phone' ? '新手机号' : action === 'email' ? '新邮箱' : action === 'unbind-email' ? '解绑邮箱' : '登录方式')
  return <ServicePage dark={palette.dark} title={label} nested={!!action} disabled={busy} onBack={action ? () => open(undefined) : onClose}>
    {!user ? <ServiceState dark={palette.dark} title={t('登录方式')} icon={<UserRound color="#fb2637" size={36} />} onLogin={onLogin} />
      : !action ? <>
        <View style={styles.group}>
          <ServiceRow dark={palette.dark} label={t('手机号')} value={maskPhone(user.phone) || t('去绑定')} onPress={() => open('phone')} />
          <ServiceRow dark={palette.dark} border label={t('邮箱')} value={maskEmail(user.email) || t('去绑定')} onPress={() => open('email')} />
          <ServiceRow dark={palette.dark} border label={t('微信')} value={t(user.wechatOpenid ? '已绑定' : '未绑定')} />
        </View>
        {!!user.email && !!user.phone && <ServiceButton dark={palette.dark} label={t('解绑邮箱')} kind="destructive" onPress={() => open('unbind-email')} />}
      </> : <>
        {action !== 'unbind-email' && <View style={d.card}>
          <Text style={d.section}>{label}</Text>
          <TextInput placeholderTextColor={palette.muted} keyboardAppearance={palette.dark ? 'dark' : 'light'} accessibilityLabel={label} placeholder={label} value={entry} onChangeText={value => { setEntry(value); setCode('') }}
            keyboardType={action === 'phone' ? 'phone-pad' : 'email-address'} style={d.input} autoCapitalize="none" editable={!busy} />
          <View style={styles.line}>
            <TextInput placeholderTextColor={palette.muted} keyboardAppearance={palette.dark ? 'dark' : 'light'} accessibilityLabel={t('新联系方式验证码')} value={code} onChangeText={value => setCode(value.replace(/\D/g, ''))}
              editable={!busy} autoComplete="one-time-code" keyboardType="number-pad" style={[d.input, styles.code]} maxLength={6} placeholder={t('6 位验证码')} />
            <Pressable accessibilityRole="button" disabled={busy || !entry.trim()} style={[styles.send, (busy || !entry.trim()) && styles.disabled]}
              accessibilityLabel={t('获取新联系方式验证码')}
              onPress={() => void run(() => action === 'phone' ? sendSmsCode(entry, 'bind') : sendEmailCode(entry, 'bind'), '验证码已发送。')}>
              <Text style={styles.link}>{t('获取验证码')}</Text>
            </Pressable>
          </View>
        </View>}
        {requiresOriginal && <View style={d.card}>
          <Text style={d.section}>{t('验证当前账号')}</Text>
          {(['phone', 'email'] as const).filter(item => user[item]).map(item =>
            <Pressable key={item} accessibilityRole="radio" accessibilityState={{ checked: channel === item }}
              disabled={busy} onPress={() => { setChannel(item); setOriginalCode('') }}
              style={[styles.channel, channel === item && styles.selected]}>
              <Text style={[styles.dot, channel === item && styles.link]}>{channel === item ? '●' : '○'}</Text>
              <Text style={[styles.code, { color: palette.text }]}>{item === 'phone' ? maskPhone(user.phone) : maskEmail(user.email)}</Text>
            </Pressable>)}
          <View style={styles.line}>
            <TextInput placeholderTextColor={palette.muted} keyboardAppearance={palette.dark ? 'dark' : 'light'} accessibilityLabel={t('当前账号验证码')} value={originalCode} onChangeText={value => setOriginalCode(value.replace(/\D/g, ''))}
              editable={!busy} autoComplete="one-time-code" keyboardType="number-pad" style={[d.input, styles.code]} maxLength={6} placeholder={t('6 位验证码')} />
            <Pressable accessibilityRole="button" disabled={busy || !(channel === 'phone' ? user.phone : user.email)}
              onPress={() => void run(() => sendSecurityCode(user.id, channel), '验证码已发送。')}
              style={styles.send} accessibilityLabel={t('发送当前账号验证码')}><Text style={styles.link}>{t('获取验证码')}</Text></Pressable>
          </View>
        </View>}
        <ServiceButton dark={palette.dark} label={t(action === 'unbind-email' ? '解绑邮箱' : '保存')}
          disabled={busy || (requiresOriginal && !/^\d{6}$/.test(originalCode)) || (action !== 'unbind-email' && !/^\d{6}$/.test(code))}
          onPress={save} />
      </>}
    {!!message && <Text accessibilityLiveRegion="polite" style={d.muted}>{t(message)}</Text>}
  </ServicePage>
}

const stylesFor = themedStyles(palette => StyleSheet.create({
  group: { borderRadius: 14, paddingHorizontal: 15, backgroundColor: palette.card },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  code: { flex: 1 },
  channel: { borderRadius: 10, backgroundColor: palette.subtle, flexDirection: 'row', gap: 8, alignItems: 'center', minHeight: 46, paddingHorizontal: 12 },
  dot: { fontSize: 15, color: palette.muted },
  selected: { backgroundColor: palette.selected },
  send: { minHeight: 45, justifyContent: 'center', maxWidth: '50%' },
  link: { color: palette.accent, fontWeight: '600', fontSize: 14 },
  disabled: { opacity: 0.4 },
}))
