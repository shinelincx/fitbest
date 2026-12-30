import { themedStyles, usePalette } from './appTheme'
import { useRef, useState } from 'react'
import { Image, Keyboard, Linking, Platform, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import DateTimePicker from '@react-native-community/datetimepicker'
import { useTranslation } from 'react-i18next'
import X from 'lucide-react-native/icons/x'
import Mars from 'lucide-react-native/icons/mars'
import Venus from 'lucide-react-native/icons/venus'
import Circle from 'lucide-react-native/icons/circle'
import { updateAccount, type Account } from '../src/utils/auth'
import { BottomSheet } from './BottomSheet'
import { CameraPermissionError, pickProfileAvatar } from './profileAvatar'
import { AgeWheel, BodyRuler } from './ProfilePickers'
import { birthdayValue, genderLabels, identityChange, localBirthday, profileAge, type IdentityField } from './profileFields'

type Props = {
  account: Account; field: IdentityField; today: Date; onClose: () => void; onSaved: (next: Account) => void
}
const titles = { nickname: '您的昵称？', age: '您的年龄？', birthDate: '修改生日',
  gender: '您的性别？', heightCm: '您的身高？', weightKg: '您的体重？' } as const
const genders = [['male', Mars], ['female', Venus], ['other', Circle]] as const
const accent = '#f72638'

function initialDraft(account: Account, field: IdentityField, today: Date) {
  if (field === 'age') return String(profileAge(account, today) ?? 30)
  if (field === 'weightKg') return String(account.weightKg ?? 60)
  if (field === 'heightCm') return String(account.heightCm ?? 170)
  return String(account[field] ?? '')
}

export default function ProfileFieldEditor({ account, field, today, onClose, onSaved }: Props) {
  const palette = usePalette()
  const s = stylesFor(palette)
  const { t } = useTranslation()
  const { height } = useWindowDimensions()
  const { bottom } = useSafeAreaInsets()
  const [draft, setDraft] = useState(() => initialDraft(account, field, today))
  const [error, setError] = useState('')
  const [permissionDenied, setPermissionDenied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [showDate, setShowDate] = useState(false)
  const [dateOpen, setDateOpen] = useState(false)
  const [date, setDate] = useState(account.birthDate ?? '')
  const inFlight = useRef(false)
  const nickname = field === 'nickname'
  const editing = showDate ? 'birthDate' : field
  const change = identityChange(account, editing, showDate ? date : draft, today)

  function update(value: string) {
    setDraft(value)
    setError('')
    setPermissionDenied(false)
  }

  async function submit(value?: string, source?: 'camera' | 'library') {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError('')
    setPermissionDenied(false)
    let picking = !!source
    try {
      if (source) {
        const photo = await pickProfileAvatar(source)
        if (!photo) { onClose(); return }
        picking = false
        value = photo
        setDraft(photo)
      }
      const result = value === undefined ? change : identityChange(account, editing, value, today)
      if (result.error) { setError(t(result.error)); return }
      if (!result.patch) { onClose(); return }
      const next = await updateAccount(account.id, result.patch)
      Keyboard.dismiss()
      onSaved(next)
    } catch (reason) {
      const denied = reason instanceof CameraPermissionError
      setPermissionDenied(denied)
      setError(t(denied ? '请允许使用相机' : picking ? '图片处理失败'
        : field === 'avatar' ? '头像保存失败，请重试' : '保存失败，请重试'))
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  if (editing === 'avatar') return <BottomSheet disabled={busy} onClose={onClose}
    style={[s.actions, { paddingBottom: Math.max(12, 37 - bottom) }]}>{close => <>
    {(!!error || busy) && <View style={s.alert}>
      {draft !== account.avatar && !!draft && <Image style={s.preview} source={{ uri: draft }}/>}
      <Text accessibilityLiveRegion="polite" style={s.message}>{error || t('正在处理…')}</Text>
      {permissionDenied && <Pressable accessibilityRole="button" accessibilityLabel={t('前往系统设置')}
        onPress={() => void Linking.openSettings().catch(() => setError(t('打开失败，请重试')))}>
        <Text style={s.link}>{t('前往系统设置')}</Text>
      </Pressable>}
      {!!error && !!draft && draft !== account.avatar && <Pressable accessibilityRole="button"
        accessibilityLabel={t('重试')} onPress={() => void submit()}><Text style={s.link}>{t('重试')}</Text></Pressable>}
    </View>}
    <View style={s.actionGroup}>
      {([['camera', '拍照'], ['library', '从相册选取']] as const).map(([source, label]) =>
        <Pressable key={source} accessibilityLabel={t(label)} accessibilityRole="button" disabled={busy}
          onPress={() => void submit(undefined, source)} style={({ pressed }) => [s.option,
            source === 'library' && s.optionBorder, pressed && s.pressed]}>
          <Text style={s.optionText}>{t(label)}</Text>
        </Pressable>)}
    </View>
    <Pressable accessibilityRole="button" accessibilityLabel={t('取消')} disabled={busy}
      onPress={() => close()} style={[s.actionGroup, s.option]}><Text style={s.optionText}>{t('取消')}</Text></Pressable>
  </>}</BottomSheet>

  const validation = change.error ? t(change.error) + (change.range ?? '') : ''
  const title = t(titles[editing])
  const description = nickname ? '让我们相互了解一下' : editing === 'age' && account.birthDate
    ? '调整年龄将更新出生年份，月日保持不变' : '这些信息将用于完善你的个人健身资料'
  const fieldHeight = Math.min(765, Math.round(height * 0.785))
  return <BottomSheet disabled={busy} avoidKeyboard={nickname} onClose={onClose}
    style={[s.sheet, { height: nickname ? 415 : fieldHeight, paddingTop: nickname ? 54 : 48, backgroundColor: nickname ? palette.page : palette.card,
      paddingBottom: Math.max(14, 40 - bottom) }]}>{close => <>
    <Pressable accessibilityRole="button" accessibilityLabel={t('关闭')} disabled={busy} hitSlop={10}
      onPress={() => { Keyboard.dismiss(); close() }} style={s.close}><X size={14} color={palette.text}/></Pressable>
    <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit style={s.title}>{title}</Text>
    <Text style={s.description} numberOfLines={2} adjustsFontSizeToFit>{t(description)}</Text>
    <View style={[s.body, editing === 'gender' && s.genderBody]} pointerEvents={busy ? 'none' : 'auto'}>
      {editing === 'nickname' ? <View style={s.inputRow}>
        <TextInput keyboardAppearance={palette.dark ? 'dark' : 'light'} autoFocus accessibilityLabel={t('昵称')} style={s.input} selectionColor={accent}
          value={draft} onChangeText={update} maxLength={20} returnKeyType="done" editable={!busy}
          onSubmitEditing={() => void submit()}/>
        {!!draft && <Pressable accessibilityRole="button" accessibilityLabel={t('清空')} hitSlop={10}
          style={s.clear} onPress={() => update('')}><X color={palette.card} size={16}/></Pressable>}
      </View> : editing === 'gender' ? genders.map(([key, Icon]) => {
        const selected = (account.gender ?? 'other') === key
        const label = t(genderLabels[key])
        return <Pressable key={key} accessibilityRole="radio" accessibilityState={{ checked: selected }}
          accessibilityLabel={label} disabled={busy} onPress={() => void submit(key === 'other' ? '' : key)}
          style={[s.gender, selected && s.selected]}>
          <View style={[s.symbol, selected && s.symbolSelected]}>
            <Icon size={23} color={selected ? accent : palette.muted}/>
          </View>
          <Text style={[s.genderText, selected && s.white]}>{label}</Text>
        </Pressable>
      }) : editing === 'age' ? <>
        <AgeWheel value={Number(draft)} onChange={n => update(String(n))}/>
        <Pressable accessibilityRole="button" accessibilityLabel={t('修改生日')} style={s.dateLink}
          onPress={() => { setShowDate(true); setDateOpen(true); setError('') }}>
          <Text style={s.dateLabel}>{t('修改生日')}</Text>
        </Pressable>
      </> : editing === 'birthDate' ? <>
        {Platform.OS === 'android' && <Pressable accessibilityRole="button" accessibilityLabel={t('选择日期')}
          style={s.dateButton} onPress={() => setDateOpen(true)}><Text style={s.dateText}>{date || t('选择日期')}</Text></Pressable>}
        {(dateOpen || Platform.OS === 'ios') && <DateTimePicker themeVariant={palette.dark ? 'dark' : 'light'} mode="date" value={birthdayValue(date)}
          minimumDate={new Date(1900, 0, 1)} maximumDate={today} display={Platform.OS === 'ios' ? 'spinner' : 'default'}
          onValueChange={(_, day) => { setDateOpen(false); setDate(localBirthday(day)); setError('') }}
          onDismiss={() => setDateOpen(false)}/>}
        {!!date && <Pressable accessibilityRole="button" accessibilityLabel={t('清空')} style={s.dateLink}
          onPress={() => setDate('')}><Text style={s.dateLabel}>{t('清空')}</Text></Pressable>}
      </> : <BodyRuler field={editing} value={Number(draft)} onChange={n => update(String(n))}/>}
    </View>
    {!!(error || validation) && <Text accessibilityLiveRegion="polite" style={s.error}>{error || validation}</Text>}
    {editing !== 'gender' && <Pressable accessibilityRole="button" accessibilityLabel={t('确定')}
      disabled={busy || !!validation} onPress={() => void submit()}
      style={({ pressed }) => [s.confirm, (busy || !!validation || pressed) && s.pressed]}>
      <Text style={s.confirmText}>{t(busy ? '保存中…' : '确定')}</Text>
    </Pressable>}
  </>}</BottomSheet>
}

const stylesFor = themedStyles(palette => StyleSheet.create({
  actions: { backgroundColor: 'transparent', paddingHorizontal: 23, gap: 7 },
  actionGroup: { borderRadius: 13, overflow: 'hidden', backgroundColor: palette.subtle },
  option: { minHeight: 55, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 8 },
  optionBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: palette.line },
  optionText: { color: palette.dark ? '#86bdff' : '#005fce', fontSize: 20, textAlign: 'center' },
  alert: { backgroundColor: palette.card, borderRadius: 13, padding: 12, gap: 8, alignItems: 'center' },
  preview: { width: 72, height: 72, borderRadius: 36 },
  message: { color: palette.text, fontSize: 15, textAlign: 'center' },
  link: { padding: 8, color: palette.dark ? '#86bdff' : '#005fce', fontSize: 16 },
  sheet: { backgroundColor: palette.card, paddingHorizontal: 15, borderTopLeftRadius: 12, borderTopRightRadius: 12 },
  close: { position: 'absolute', top: 18, right: 20, width: 30, height: 30, borderRadius: 15,
    backgroundColor: palette.subtle, alignItems: 'center', justifyContent: 'center', zIndex: 2 },
  title: { textAlign: 'center', fontWeight: '900', color: palette.text, fontSize: 22, lineHeight: 33, marginHorizontal: 20 },
  description: { color: palette.muted, fontSize: 14, lineHeight: 20, textAlign: 'center', marginHorizontal: 16, marginTop: 13 },
  body: { flex: 1, justifyContent: 'center' },
  inputRow: { backgroundColor: palette.subtle, borderRadius: 6, minHeight: 60, marginTop: 14, justifyContent: 'center' },
  input: { height: 60, fontSize: 22, color: palette.text, fontWeight: '500', paddingHorizontal: 43, textAlign: 'center' },
  clear: { position: 'absolute', right: 12, width: 24, height: 24, borderRadius: 12, alignItems: 'center',
    justifyContent: 'center', backgroundColor: palette.muted },
  genderBody: { gap: 15, paddingBottom: 36, paddingTop: 15 },
  gender: { flexShrink: 1, height: 115, flexDirection: 'row', alignItems: 'center', gap: 17,
    paddingHorizontal: 15, borderWidth: 1, borderColor: palette.line, borderRadius: 8 },
  selected: { backgroundColor: accent, borderColor: accent },
  symbol: { width: 42, height: 42, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.subtle },
  symbolSelected: { backgroundColor: '#fff' },
  genderText: { fontSize: 16, fontWeight: '800', color: palette.text, flexShrink: 1 },
  white: { color: 'white' },
  dateLink: { minHeight: 42, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', paddingHorizontal: 15 },
  dateLabel: { color: palette.muted, fontSize: 14 },
  dateButton: { alignSelf: 'center', padding: 18 },
  dateText: { fontSize: 25, fontWeight: '700', color: palette.text },
  error: { color: palette.accent, fontSize: 14, textAlign: 'center', marginVertical: 6 },
  confirm: { backgroundColor: accent, borderRadius: 10, height: 60, justifyContent: 'center', alignItems: 'center' },
  confirmText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  pressed: { opacity: 0.57 },
}))
