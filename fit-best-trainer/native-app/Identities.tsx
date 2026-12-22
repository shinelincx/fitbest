import { useState } from 'react'
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { bindEmail, bindPhone, getSessionUser, isCloudAuthed, maskEmail, maskPhone,
  sendEmailCode, sendSecurityCode, sendSmsCode, unbindEmail, type Verification } from '../src/utils/auth'

type Action = 'phone' | 'email' | 'unbind-email'
export default function Identities({ onClose, onLogin }: { onClose: () => void; onLogin: () => void }) {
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
    if (action === 'unbind-email') Alert.alert('解除邮箱绑定？', undefined, [
      { text: '取消', style: 'cancel' }, { text: '确认解绑', style: 'destructive', onPress: perform },
    ])
    else perform()
  }

  return <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
    <Pressable accessibilityRole="button" style={styles.action} disabled={busy}
      onPress={action ? () => open(undefined) : onClose}><Text>‹ 返回</Text></Pressable>
    <Text accessibilityRole="header" style={styles.title}>登录方式</Text>
    {!!message && <Text accessibilityLiveRegion="polite">{message}</Text>}
    {!user ? <Pressable accessibilityRole="button" style={styles.action} onPress={onLogin}><Text>先登录 FitBest</Text></Pressable>
      : !action ? <View style={styles.card}>
        <Pressable accessibilityRole="button" style={styles.row} onPress={() => open('phone')}><Text>手机号</Text><Text>{maskPhone(user.phone) || '去绑定'}　›</Text></Pressable>
        <Pressable accessibilityRole="button" style={styles.row} onPress={() => open('email')}><Text>邮箱</Text><Text>{maskEmail(user.email) || '去绑定'}　›</Text></Pressable>
        {!!user.email && !!user.phone && <Pressable accessibilityRole="button" style={styles.action}
          onPress={() => open('unbind-email')}><Text>解绑邮箱</Text></Pressable>}
        <View style={styles.row}><Text>微信</Text><Text>{user.wechatOpenid ? '已绑定' : '暂未开放'}</Text></View>
      </View> : <View style={styles.card}>
        {action !== 'unbind-email' && <>
          <Text>新{action === 'phone' ? '手机号' : '邮箱'}</Text>
          <TextInput accessibilityLabel={action === 'phone' ? '新手机号' : '新邮箱'} value={entry} onChangeText={setEntry}
            keyboardType={action === 'phone' ? 'phone-pad' : 'email-address'} style={styles.input} autoCapitalize="none" />
          <TextInput accessibilityLabel="新联系方式验证码" value={code} onChangeText={setCode}
            keyboardType="number-pad" style={styles.input} maxLength={6} placeholder="6 位验证码" />
          <Pressable accessibilityRole="button" disabled={busy || !entry.trim()} style={styles.action}
            onPress={() => void run(() => action === 'phone' ? sendSmsCode(entry, 'bind') : sendEmailCode(entry, 'bind'), '验证码已发送。')}>
            <Text>获取新联系方式验证码</Text>
          </Pressable>
        </>}
        {requiresOriginal && <>
          <Text>验证当前账号</Text>
          <View style={styles.row}>
            {!!user.phone && <Pressable accessibilityRole="radio" accessibilityState={{ checked: channel === 'phone' }}
              onPress={() => { setChannel('phone'); setOriginalCode('') }} style={styles.action}><Text>手机</Text></Pressable>}
            {!!user.email && <Pressable accessibilityRole="radio" accessibilityState={{ checked: channel === 'email' }}
              onPress={() => { setChannel('email'); setOriginalCode('') }} style={styles.action}><Text>邮箱</Text></Pressable>}
          </View>
          <TextInput accessibilityLabel="当前账号验证码" value={originalCode} onChangeText={setOriginalCode}
            keyboardType="number-pad" style={styles.input} maxLength={6} placeholder="6 位验证码" />
          <Pressable accessibilityRole="button" disabled={busy || !(channel === 'phone' ? user.phone : user.email)}
            onPress={() => void run(() => sendSecurityCode(user.id, channel), '验证码已发送。')}
            style={styles.action}><Text>发送当前账号验证码</Text></Pressable>
        </>}
        <Pressable accessibilityRole="button" style={styles.action}
          disabled={busy || (requiresOriginal && !/^\d{6}$/.test(originalCode)) || (action !== 'unbind-email' && !/^\d{6}$/.test(code))}
          onPress={save}><Text>{action === 'unbind-email' ? '解绑邮箱' : '保存'}</Text></Pressable>
      </View>}
  </ScrollView>
}

const styles = StyleSheet.create({
  page: { padding: 20, paddingBottom: 32, gap: 12 },
  title: { fontSize: 24, fontWeight: '700', color: '#0e0f11' },
  action: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start', paddingHorizontal: 12, borderRadius: 8, backgroundColor: '#eef0f3' },
  row: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  card: { padding: 14, gap: 10, borderRadius: 12, backgroundColor: '#fff' },
  input: { minHeight: 44, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: '#e1e4e9' },
})
