import { useEffect, useRef, type ComponentRef } from 'react'
import { ActivityIndicator, Alert, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { verificationInput, verificationLength } from './loginFlow'

type Props = {
  phone: boolean
  target: string
  code: string
  seconds: number
  pending: boolean
  error?: string
  onChange: (code: string) => void
  onComplete: (code: string) => void
  onResend: () => void
}

export default function VerificationEntry({
  phone, target, code, seconds, pending, error, onChange, onComplete, onResend,
}: Props) {
  const { t } = useTranslation()
  const input = useRef<ComponentRef<typeof TextInput>>(null)
  const waiting = pending || seconds > 0
  useEffect(() => {
    if (!pending) input.current?.focus()
  }, [pending])

  return <View style={styles.page}>
    <Text style={styles.sent}>{t('验证码已发送至')}</Text>
    <Text style={styles.target}>{target}</Text>
    <View style={styles.field}>
      <TextInput ref={input} accessibilityLabel={t('验证码')} style={styles.input}
        keyboardType="number-pad" textContentType="oneTimeCode" autoCorrect={false}
        underlineColorAndroid="transparent" selectionColor="transparent"
        autoComplete={Platform.OS === 'android' && phone ? 'sms-otp' : 'one-time-code'}
        value={code} editable={!pending} caretHidden selection={{ start: code.length, end: code.length }}
        onChangeText={value => {
          if (pending) return
          const { digits, complete } = verificationInput(value)
          onChange(digits)
          if (complete) onComplete(digits)
        }}/>
      {/* Keep native input and autofill underneath. Only the cells paint visible digits. */}
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        style={styles.slots}>
        {Array.from({ length: verificationLength }, (_, i) =>
          <View key={i} style={[styles.slot, i === code.length && styles.current]}>
            <Text numberOfLines={1} adjustsFontSizeToFit style={styles.digit}>{code[i]}</Text>
          </View>)}
      </View>
    </View>
    <View style={styles.status}>
      {pending ? <ActivityIndicator accessibilityLabel={t('验证码')} color="#f62839"/> :
        !!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{t(error)}</Text>}
    </View>
    <View style={styles.actions}>
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: waiting }} disabled={waiting}
        style={styles.action} onPress={onResend}>
        <Text style={[styles.resend, !waiting && styles.available]}>
          {seconds > 0 ? t('重新获取({{seconds}})', { seconds }) : t('重新获取')}
        </Text>
      </Pressable>
      <Pressable accessibilityRole="button" disabled={pending} style={styles.action} onPress={() => {
        Alert.alert(t('未收到验证码'), t(phone
          ? '请确认手机号无误，检查短信拦截记录，或在倒计时结束后重新获取。'
          : '请确认邮箱地址无误，检查垃圾邮件，或在倒计时结束后重新获取。'),
        [{ text: t('知道了') }], { cancelable: true })
      }}>
        <Text style={styles.help}>{t('未收到验证码')}</Text>
      </Pressable>
    </View>
  </View>
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 15 },
  sent: { color: '#858589', fontSize: 15, lineHeight: 22, marginTop: 12 },
  target: { color: '#66666a', fontSize: 16, lineHeight: 24, marginTop: 9 },
  field: { marginTop: 55, marginHorizontal: 10, height: 56 },
  slots: { ...StyleSheet.absoluteFill, flexDirection: 'row', gap: 8, backgroundColor: '#fff' },
  slot: { flex: 1, minWidth: 0, justifyContent: 'center', overflow: 'hidden', borderBottomWidth: 1.2, borderColor: '#707074' },
  current: { borderColor: '#f62839', borderBottomWidth: 1.5 },
  digit: { color: '#161619', fontSize: 27, fontWeight: '500', fontVariant: ['tabular-nums'],
    textAlign: 'center', includeFontPadding: false, flexShrink: 1 },
  input: { ...StyleSheet.absoluteFill, color: 'transparent', fontSize: 24, padding: 0 },
  status: { minHeight: 54, paddingHorizontal: 10, justifyContent: 'center' },
  error: { color: '#d52331', fontSize: 14, lineHeight: 20 },
  actions: { flexDirection: 'row', justifyContent: 'space-between', marginHorizontal: 22, gap: 12 },
  action: { flexShrink: 1, minHeight: 48, justifyContent: 'center' },
  resend: { color: '#161619', fontSize: 16, lineHeight: 23, fontVariant: ['tabular-nums'] },
  available: { color: '#ed2335' },
  help: { color: '#87878a', fontSize: 16, textAlign: 'right', lineHeight: 23 },
})
