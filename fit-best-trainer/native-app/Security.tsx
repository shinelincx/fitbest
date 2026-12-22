import { useState } from 'react'
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { changePassword, deleteAccount, getSessionUser, isCloudAuthed, logoutAccount, sendSecurityCode, setPassword, type Verification } from '../src/utils/auth'

export default function Security({ onClose, onLogin, onLogout }: { onClose: () => void; onLogin: () => void; onLogout: () => void }) {
  const user = isCloudAuthed() ? getSessionUser() : null
  const [view, setView] = useState<'menu' | 'password' | 'delete'>('menu')
  const [old, setOld] = useState('')
  const [next, setNext] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [channel, setChannel] = useState<Verification['channel']>(user?.phone ? 'phone' : 'email')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  async function perform(task: () => Promise<unknown>) {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try { await task() }
    catch (reason) { setError(reason instanceof Error ? reason.message : '操作失败，请重试。') }
    finally { setBusy(false) }
  }

  function confirmDelete() {
    if (!user) return
    Alert.alert('确认注销账号？', '账号将停用并撤销登录凭证。确认后请重新登录其他账号。', [
      { text: '取消', style: 'cancel' },
      { text: '确认注销', style: 'destructive', onPress: () => void perform(async () => {
        await deleteAccount(user.id, user.passwordHash ? old : undefined, user.passwordHash ? undefined : { channel, code })
        onLogout()
      }) },
    ])
  }

  return <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
    <Pressable accessibilityRole="button" style={styles.action} disabled={busy} onPress={view === 'menu' ? onClose : () => setView('menu')}>
      <Text>‹ 返回</Text>
    </Pressable>
    <Text accessibilityRole="header" style={styles.title}>{view === 'password' ? '修改密码' : view === 'delete' ? '注销账号' : '账号与安全'}</Text>
    {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
    {!!notice && <Text accessibilityLiveRegion="polite" style={styles.muted}>{notice}</Text>}
    {!user ? <Pressable accessibilityRole="button" style={styles.action} onPress={onLogin}><Text>先登录 FitBest</Text></Pressable>
      : view === 'menu' ? <View style={styles.card}>
        <Pressable accessibilityRole="button" style={styles.action} onPress={() => { setOld(''); setNext(''); setConfirmation(''); setView('password') }}>
          <Text>{user.passwordHash ? '修改密码' : '设置密码'}　›</Text>
        </Pressable>
        <Pressable accessibilityRole="button" style={styles.action} onPress={() => { setOld(''); setCode(''); setView('delete') }}><Text>注销账号　›</Text></Pressable>
        <Pressable accessibilityRole="button" style={styles.action} disabled={busy} onPress={() => Alert.alert('退出登录？', undefined, [
          { text: '取消', style: 'cancel' },
          { text: '退出登录', onPress: () => void perform(async () => { await logoutAccount(); onLogout() }) },
        ])}><Text style={styles.error}>退出登录</Text></Pressable>
      </View> : view === 'password' ? <View style={styles.card}>
        {!!user.passwordHash && <Field label="当前密码" value={old} change={setOld} />}
        <Field label="新密码" value={next} change={setNext} />
        <Field label="确认新密码" value={confirmation} change={setConfirmation} />
        <Pressable accessibilityRole="button" style={styles.primary} disabled={busy || !next || next !== confirmation || Boolean(user.passwordHash && !old)}
          onPress={() => void perform(async () => {
            if (user.passwordHash) await changePassword(user.id, old, next)
            else await setPassword(user.id, next)
            setNotice('密码已保存')
            setView('menu')
          })}><Text style={styles.white}>保存密码</Text></Pressable>
      </View> : <View style={styles.card}>
        <Text style={styles.muted}>注销会停用账号。本机已保存数据和外部备份可能继续保留。</Text>
        {user.passwordHash ? <Field label="当前密码" value={old} change={setOld} /> : <>
          <View style={styles.row}>
            {!!user.phone && <Pressable accessibilityRole="radio" accessibilityState={{ checked: channel === 'phone' }}
              style={styles.action} onPress={() => { setChannel('phone'); setCode('') }}><Text>手机号</Text></Pressable>}
            {!!user.email && <Pressable accessibilityRole="radio" accessibilityState={{ checked: channel === 'email' }}
              style={styles.action} onPress={() => { setChannel('email'); setCode('') }}><Text>邮箱</Text></Pressable>}
          </View>
          <Pressable accessibilityRole="button" disabled={busy || !(channel === 'phone' ? user.phone : user.email)}
            onPress={() => void perform(async () => { await sendSecurityCode(user.id, channel); setNotice('验证码已发送') })}
            style={styles.action}><Text>发送验证验证码</Text></Pressable>
          <TextInput accessibilityLabel="验证码" keyboardType="number-pad" value={code} onChangeText={setCode}
            maxLength={6} style={styles.input} placeholder="6 位验证码" />
        </>}
        <Pressable accessibilityRole="button" style={styles.action} disabled={busy || (user.passwordHash ? !old : !/^\d{6}$/.test(code))}
          onPress={confirmDelete}><Text style={styles.error}>注销账号</Text></Pressable>
      </View>}
  </ScrollView>
}

function Field({ label, value, change }: { label: string; value: string; change: (value: string) => void }) {
  return <View style={styles.field}><Text>{label}</Text>
    <TextInput accessibilityLabel={label} value={value} onChangeText={change} secureTextEntry style={styles.input} />
  </View>
}

const styles = StyleSheet.create({
  page: { padding: 20, paddingBottom: 32, gap: 12 },
  title: { color: '#0e0f11', fontSize: 24, fontWeight: '700' },
  card: { backgroundColor: '#fff', padding: 14, borderRadius: 12, gap: 10 },
  field: { gap: 5 },
  input: { minHeight: 44, padding: 10, borderWidth: 1, borderColor: '#e1e4e9', borderRadius: 8 },
  action: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start', paddingHorizontal: 10 },
  primary: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: '#0e0f11' },
  white: { color: '#fff', fontWeight: '700' },
  muted: { color: '#6b7280' },
  error: { color: '#b42318' },
  row: { flexDirection: 'row', gap: 8 },
})
