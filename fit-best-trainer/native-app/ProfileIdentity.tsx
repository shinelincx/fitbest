import { readImperial } from './workoutPreferences'
import { themedStyles, usePalette } from './appTheme'
import { useEffect, useState } from 'react'
import { Image, Pressable, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import Camera from 'lucide-react-native/icons/camera'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import UserRound from 'lucide-react-native/icons/user-round'
import { fetchAccountProfile, getSessionUser, isCloudAuthed, type Account } from '../src/utils/auth'
import { detailStylesFor } from './DetailUI'
import { ServiceButton } from './ServiceUI'
import ProfileFieldEditor from './ProfileFieldEditor'
import { genderLabels, identityFields, profileUnitValue, profileAge, profileToday, type IdentityField } from './profileFields'

const rows = ['nickname', 'age', 'gender', 'heightCm', 'weightKg'] as const

export default function ProfileIdentity() {
  const palette = usePalette()
  const ui = detailStylesFor(palette)
  const { t } = useTranslation()
  const owner = isCloudAuthed() ? getSessionUser()?.id : undefined
  return owner ? <IdentityForm key={owner} owner={owner}/> : <Text style={ui.error}>{t('资料加载失败')}</Text>
}

function IdentityForm({ owner }: { owner: string }) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const ui = detailStylesFor(palette)
  const { t } = useTranslation()
  const [account, setAccount] = useState<Account>()
  const [retry, setRetry] = useState(0)
  const [failed, setFailed] = useState(false)
  const [field, setField] = useState<IdentityField>()
  const [today] = useState(profileToday)

  useEffect(() => {
    const controller = new AbortController()
    void fetchAccountProfile(owner, controller.signal).then(next => {
      if (!controller.signal.aborted) setAccount(next)
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true)
    })
    return () => controller.abort()
  }, [owner, retry])

  if (failed) return <>
    <Text style={ui.error}>{t('资料加载失败')}</Text>
    <ServiceButton dark={palette.dark} label={t('重试')} kind="secondary" onPress={() => { setFailed(false); setRetry(n => n + 1) }}/>
  </>
  if (!account) return <Text style={styles.notice}>{t('正在加载…')}</Text>
  const imperial = readImperial()
  const text = {
    nickname: account.nickname,
    age: String(profileAge(account, today) ?? '—'),
    gender: t(genderLabels[account.gender ?? 'other']),
    heightCm: account.heightCm == null ? '—' : profileUnitValue('heightCm', account.heightCm, imperial) + ' ' + t(imperial ? '英尺' : '厘米'),
    weightKg: account.weightKg == null ? '—' : profileUnitValue('weightKg', account.weightKg, imperial) + ' ' + (imperial ? 'lb' : t('千克')),
  }

  return <>
    <Pressable accessibilityLabel={t('更换头像')} accessibilityRole="button" style={styles.photo} onPress={() => setField('avatar')}>
      {account.avatar ? <Image source={{ uri: account.avatar }} style={styles.picture} accessibilityLabel={t('头像')}/>
        : <UserRound color="#22b4b3" size={65}/>}
      <View style={styles.camera}><Camera size={23} color="#fff" strokeWidth={1.8}/></View>
    </Pressable>
    <View style={styles.card}>
      {rows.map((key, index) => <Pressable key={key} accessibilityRole="button" accessibilityLabel={t(identityFields[key])}
        accessibilityValue={{ text: text[key] }} onPress={() => setField(key)}
        style={({ pressed }) => [styles.row, index > 0 && styles.border, pressed && styles.pressed]}>
        <Text style={styles.label}>{t(identityFields[key])}</Text>
        <Text style={styles.value} numberOfLines={1}>{text[key]}</Text>
        <ChevronRight color={palette.muted} size={15} strokeWidth={2.3}/>
      </Pressable>)}
    </View>
    {field && <ProfileFieldEditor account={account} field={field} today={today} onClose={() => setField(undefined)}
      onSaved={next => { setAccount(next); setField(undefined) }}/>}
  </>
}

const stylesFor = themedStyles(palette => StyleSheet.create({
  notice: { ...detailStylesFor(palette).muted, textAlign: 'center' },
  photo: { alignSelf: 'center', width: 125, height: 125, borderRadius: 63, backgroundColor: '#cef6f7',
    justifyContent: 'center', alignItems: 'center', marginBottom: 50 },
  picture: { width: 125, height: 125, borderRadius: 63 },
  camera: { position: 'absolute', right: 0, bottom: 0, width: 35, height: 35, borderRadius: 18,
    borderWidth: 1, borderColor: palette.line, alignItems: 'center', justifyContent: 'center', backgroundColor: '#606774' },
  card: { backgroundColor: palette.card, borderRadius: 13, paddingHorizontal: 14 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 60, paddingVertical: 10 },
  border: { borderTopWidth: 1, borderColor: palette.line },
  pressed: { opacity: 0.55 },
  label: { flex: 1, fontWeight: '500', color: palette.text, fontSize: 14 },
  value: { maxWidth: '62%', color: palette.muted, fontSize: 14, textAlign: 'right' },
}))
