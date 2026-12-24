import { useEffect, useState } from 'react'
import DateTimePicker from '@react-native-community/datetimepicker'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import { launchImageLibraryAsync } from 'expo-image-picker'
import { BackHandler, Image, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { BottomSheet } from './BottomSheet'
import Svg, { Circle, G } from 'react-native-svg'
import Camera from 'lucide-react-native/icons/camera'
import ArrowLeft from 'lucide-react-native/icons/arrow-left'
import Check from 'lucide-react-native/icons/check'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import CircleMinus from 'lucide-react-native/icons/circle-minus'
import CirclePlus from 'lucide-react-native/icons/circle-plus'
import Clock from 'lucide-react-native/icons/clock'
import Flame from 'lucide-react-native/icons/flame'
import { DetailHeader, detailStyles as ui } from './DetailUI'
import UserRound from 'lucide-react-native/icons/user-round'
import { useTranslation } from 'react-i18next'
import { fetchAccountProfile, getSessionUser, isCloudAuthed, updateAccount, type Account, type ProfilePatch } from '../src/utils/auth'
import { numberDraft, profileNumbers } from '../src/utils/profileNumbers'
import { sportOptions } from '../src/utils/sportPreferences'
import { useCloudQuery } from './useCloudQuery'

type Edit = { name: string; label: string; numeric?: boolean; value: string }

type EditProfileProps = { goals: boolean; setup?: boolean; onClose: () => void }

export default function EditProfile(props: EditProfileProps) {
  const user = isCloudAuthed() ? getSessionUser() : null
  return user && <ProfileForm key={user.id} initialUser={user} {...props} />
}

function ProfileForm({ initialUser, goals, setup = false, onClose }: EditProfileProps & { initialUser: Account }) {
  const { t } = useTranslation()
  const [user, setUser] = useState(initialUser)
  const [values, setValues] = useState(() => form(user))
  const [editing, setEditing] = useState<Edit>()
  const [avatar, setAvatar] = useState(user.avatar ?? '')
  const [preferences, setPreferences] = useState(user.sportPreferences ?? [])
  const [busy, setBusy] = useState(isCloudAuthed)
  const [today] = useState(() => new Date())
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const body = useCloudQuery<{ fatPercentage: number | null; muscleKg: number | null }>(
    goals || setup ? undefined : '/me/body-summary', isCloudAuthed() ? user.id : null)

  useEffect(() => {
    if (!isCloudAuthed()) return
    const controller = new AbortController()
    void fetchAccountProfile(user.id, controller.signal).then(next => {
      if (controller.signal.aborted) return
      setUser(next)
      setValues(form(next))
      setAvatar(next.avatar ?? '')
      setPreferences(next.sportPreferences ?? [])
    }).catch(reason => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '资料加载失败')
    }).finally(() => { if (!controller.signal.aborted) setBusy(false) })
    return () => controller.abort()
  }, [user.id])

  async function save(skip = false) {
    if (busy) return
    setSaved(false)
    setError('')
    const patch: ProfilePatch = { clear: [] }
    if (setup) patch.fitnessSetup = skip ? 'skipped' : 'saved'
    const clear = patch.clear!
    if (goals) {
      if (!/^\d+$/.test(values.goalSessions) || !/^\d+$/.test(values.goalMinutes)
        || Number(values.goalSessions) > 100 || Number(values.goalMinutes) > 10080) {
        setError(t('请填写有效的目标次数和分钟数。'))
        return
      }
      patch.goalSessions = Number(values.goalSessions)
      patch.goalMinutes = Number(values.goalMinutes)
    } else if (!skip) {
      const nickname = values.nickname.trim()
      if (!setup && (!nickname || nickname.length > 20)) { setError(t('昵称长度为 1 至 20 位')); return }
      if (!setup && nickname !== user.nickname) patch.nickname = nickname
      if (avatar !== (user.avatar ?? '')) {
        if (avatar) patch.avatar = avatar
        else clear.push('avatar')
      }
      if (values.gender !== (user.gender ?? '')) {
        if (values.gender) patch.gender = values.gender as Account['gender']
        else clear.push('gender')
      }
      const birth = values.birthDate.trim()
      if (birth !== (user.birthDate ?? '')) {
        if (!birth) clear.push('birthDate')
        else {
          const timestamp = Date.parse(birth)
          if (!/^\d{4}-\d{2}-\d{2}$/.test(birth) || !Number.isFinite(timestamp)
            || new Date(timestamp).toISOString().slice(0, 10) !== birth || birth < '1900-01-01' || timestamp > Date.now()) {
            setError(t('请填写有效的出生日期'))
            return
          }
          patch.birthDate = birth
        }
      }
      for (const field of profileNumbers) {
        const raw = values[field.id]?.trim().normalize('NFKC').replace(',', '.') ?? ''
        if (raw === String(user[field.id] ?? '')) continue
        if (!raw) { clear.push(field.id); continue }
        const value = Number(raw)
        if (!/^\d+(?:\.\d)?$/.test(raw) || value < field.min || value > field.max || (field.step === 1 && !Number.isInteger(value))) {
          setError(`${t(field.label)} · ${field.min}–${field.max}`)
          return
        }
        patch[field.id] = value
      }
      if (JSON.stringify(preferences) !== JSON.stringify(user.sportPreferences ?? [])) patch.sportPreferences = preferences
    }

    setBusy(true)
    try {
      const next = await updateAccount(user.id, patch)
      setUser(next)
      setValues(form(next))
      setAvatar(next.avatar ?? '')
      setPreferences(next.sportPreferences ?? [])
      if (setup) onClose()
      else setSaved(true)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('保存失败，请重试'))
    } finally {
      setBusy(false)
    }
  }

  async function chooseAvatar() {
    if (busy) return
    setError('')
    setBusy(true)
    try {
      const result = await launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1] })
      if (result.canceled) return
      const image = result.assets[0]
      if ((image.fileSize ?? 0) > 5 * 1024 * 1024) throw new Error('图片不能超过 5MB')
      const context = ImageManipulator.manipulate(image.uri)
      const side = Math.min(image.width, image.height)
      context.crop({ originX: Math.floor((image.width - side) / 2), originY: Math.floor((image.height - side) / 2), width: side, height: side })
      context.resize({ width: 128, height: 128 })
      const rendered = await context.renderAsync()
      const file = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.82, base64: true })
      if (!file.base64) throw new Error('图片处理失败')
      setAvatar('data:image/jpeg;base64,' + file.base64)
      setSaved(false)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '图片处理失败')
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (!setup) return
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      void save(true)
      return true
    })
    return () => subscription.remove()
  })

  const genders = { male: '男', female: '女', other: '其他', '': '不填写' } as const
  const fields = [
    [...(setup ? [] : [{ id: 'nickname', label: '昵称' }, { id: 'gender', label: '性别' }]), { id: 'birthDate', label: '生日' }],
    profileNumbers.filter(field => field.id === 'heightCm' || field.id === 'weightKg'),
    profileNumbers.filter(field => field.id === 'habitSessions' || field.id === 'habitMinutes'),
  ]
  function change(key: string, value: string) {
    setValues(current => ({ ...current, [key]: value }))
    setSaved(false)
    setError('')
  }
  const back = setup ? () => void save(true) : onClose
  return <View style={ui.screen}>
    {goals ? <View style={styles.goalHeader}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('返回')} style={styles.back} disabled={busy} onPress={back}>
        <ArrowLeft color="#141719" size={25} strokeWidth={2.3}/>
      </Pressable>
    </View> : <DetailHeader title={t(setup ? '完善健身资料' : '编辑资料')} onBack={back} disabled={busy} />}
    <ScrollView contentContainerStyle={[ui.content, goals && styles.goalsPage]} keyboardShouldPersistTaps="handled">
      {goals ? <>
        <View style={styles.goalIntro}>
          <Svg width={120} height={120} viewBox="0 0 120 120" accessible={false}>
            {['#ff6e1a', '#ffcb26', '#439cfe'].map((color, index) => {
              const radius = 53 - index * 15
              const length = 2 * Math.PI * radius
              return <G key={color} fill="none" strokeWidth={13} stroke={color}>
                <Circle cx={60} cy={60} r={radius} strokeOpacity={0.1} />
                <Circle cx={60} cy={60} r={radius} strokeLinecap="round" transform="rotate(-90 60 60)"
                  strokeDasharray={[length * [0.64, 0.42, 0.25][index], length]} />
              </G>
            })}
          </Svg>
          <Text accessibilityRole="header" style={[styles.title, styles.goalTitle]}>{t('本周目标')}</Text>
          <Text style={styles.intro}>{t('根据当前运动量，设置本周的训练次数和总时长。')}</Text>
        </View>
        {([
          ['goalSessions', '每周目标次数', 100, Flame, '#ff6e1a'],
          ['goalMinutes', '每周目标分钟数', 10080, Clock, '#439cfe'],
        ] as const).map(([key, label, max, Icon, color]) => {
          const value = /^\d+$/.test(values[key]) ? Math.min(max, Number(values[key])) : 0
          return <View key={key} style={[ui.card, styles.goal]}>
            <Icon size={17} color={color} fill={color} stroke={key === 'goalMinutes' ? '#fff' : color} />
            <Text style={[styles.label, styles.goalName]}>{t(label)}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={'− ' + t(label)} disabled={busy || value <= 0}
              style={styles.step} onPress={() => change(key, String(value - 1))}>
              <CircleMinus size={25} strokeWidth={1.5} color={value <= 0 ? '#bbb' : '#181a1c'} />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={t(label) + ' ' + values[key]} disabled={busy}
              style={styles.goalInput} onPress={() => setEditing({ name: key, value: values[key], label, numeric: true })}>
              <Text adjustsFontSizeToFit numberOfLines={1} style={styles.goalValue}>{values[key]}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={'+ ' + t(label)} disabled={busy || value >= max}
              style={styles.step} onPress={() => change(key, String(value + 1))}>
              <CirclePlus size={25} strokeWidth={1.5} color={value >= max ? '#bbb' : '#181a1c'} />
            </Pressable>
          </View>
        })}
      </> : <>
        {setup ? <Text style={ui.muted}>{t('所有项目均可选填。')}</Text>
          : <Pressable accessibilityRole="button" accessibilityLabel={t('更换头像')} disabled={busy}
            style={styles.avatarButton} onPress={() => void chooseAvatar()}>
            {avatar ? <Image accessibilityLabel={t('头像')} source={{ uri: avatar }} style={styles.avatar} />
              : <View style={styles.avatar}><UserRound size={45} color="#23bebb" strokeWidth={1.6} /></View>}
            <View style={styles.camera}><Camera size={15} color="#fff" /></View>
          </Pressable>}
        {fields.map(group => <View key={group[0].id} style={styles.group}>
          {group.map((field, index) => <Pressable accessibilityRole="button" key={field.id} style={[styles.field, index > 0 && styles.rule]}
            disabled={busy} onPress={() => setEditing({ name: field.id, label: field.label,
              value: values[field.id] ?? '', numeric: 'step' in field })}>
            <Text style={styles.label}>{t(field.label)}</Text>
            <Text numberOfLines={1} style={styles.value}>
              {field.id === 'gender' ? t(genders[values.gender as keyof typeof genders]) : values[field.id] || '—'}
            </Text>
            <ChevronRight color="#aaa" size={18} />
          </Pressable>)}
        </View>)}
        {!setup && isCloudAuthed() && <View style={ui.card}>
          {body.error ? <Pressable accessibilityRole="button" style={styles.field} onPress={body.refresh}>
            <Text style={ui.muted}>{t('身体摘要读取失败')} {t('重试')}</Text>
          </Pressable> : <View style={ui.row}>
            {([['体脂率', body.data?.fatPercentage, '%'], ['肌肉量', body.data?.muscleKg, 'kg']] as const).map(([label, value, unit]) =>
              <View key={label} style={styles.measure}>
                <Text style={ui.muted}>{t(label)}</Text>
                <Text style={ui.section}>{body.loading ? t('读取中…') : value == null ? t('未测量') : `${value} ${unit}`}</Text>
              </View>)}
          </View>}
        </View>}
        {isCloudAuthed() && <View style={ui.card}>
          <Text style={ui.section}>{t('运动偏好（可多选）')}</Text>
          <View style={styles.preferenceOptions}>{sportOptions(preferences).map(item => {
            const selected = preferences.includes(item)
            return <Pressable key={item} accessibilityRole="checkbox" accessibilityState={{ checked: selected }} disabled={busy}
              style={[styles.preference, selected && styles.preferenceSelected]} onPress={() => {
                setPreferences(current => selected ? current.filter(sport => sport !== item) : [...current, item])
                setSaved(false)
              }}><Text style={selected ? styles.selectedText : styles.preferenceText}>{t(item)}</Text></Pressable>
          })}</View>
        </View>}
      </>}
    </ScrollView>
    <View style={styles.footer}>
      {!!error && <Text accessibilityLiveRegion="polite" style={ui.error}>{t(error)}</Text>}
      {saved && <Text accessibilityLiveRegion="polite" style={styles.saved}>{t('资料已保存')}</Text>}
      <Pressable accessibilityRole="button" style={[ui.primary, busy && styles.disabled]} disabled={busy}
        onPress={() => void save()}><Text style={ui.primaryText}>{t(busy ? '正在处理…' : goals ? '保存' : '保存资料')}</Text></Pressable>
      {setup && <Pressable accessibilityRole="button" style={ui.secondary} disabled={busy} onPress={() => void save(true)}>
        <Text style={ui.secondaryText}>{t('跳过，稍后填写')}</Text>
      </Pressable>}
    </View>
    {editing && (editing.name === 'birthDate' && Platform.OS === 'android'
      ? <DateTimePicker mode="date" value={birthdayValue(editing.value)} minimumDate={new Date(1900, 0, 1)}
        maximumDate={today} onValueChange={(_, date) => { change('birthDate', localBirthday(date)); setEditing(undefined) }}
        onDismiss={() => setEditing(undefined)} neutralButton={{ label: t('清空') }}
        onNeutralButtonPress={() => { change('birthDate', ''); setEditing(undefined) }}/>
      : <BottomSheet onClose={() => setEditing(undefined)} style={styles.dialog}>
        {close => <ScrollView contentContainerStyle={styles.dialogContent} keyboardShouldPersistTaps="handled">
            <View style={styles.handle}/>
            <Text accessibilityRole="header" style={styles.title}>{t(editing.label)}</Text>
            {editing.name === 'birthDate' ? <>
              <DateTimePicker mode="date" display="spinner" themeVariant="light" value={birthdayValue(editing.value)}
                minimumDate={new Date(1900, 0, 1)} maximumDate={today}
                onValueChange={(_, date) => setEditing({ ...editing, value: localBirthday(date) })} />
              <Pressable accessibilityRole="button" style={ui.secondary} onPress={() => close(() => change('birthDate', ''))}>
                <Text style={ui.secondaryText}>{t('清空')}</Text>
              </Pressable>
            </>
              : editing.name === 'gender' ? <View style={styles.group}>{(Object.keys(genders) as (keyof typeof genders)[]).map((value, i) =>
                <Pressable key={value} accessibilityRole="radio" accessibilityState={{ checked: value === editing.value }}
                  style={[styles.field, i > 0 && styles.rule]} onPress={() => setEditing({ ...editing, value })}>
                  <Text style={[styles.label, value === editing.value && styles.selectedText]}>{t(genders[value])}</Text>
                  {value === editing.value && <Check size={20} color="#fb2637" />}
                </Pressable>)}</View>
              : <TextInput style={[ui.input, styles.input]} autoFocus selectTextOnFocus accessibilityLabel={t(editing.label)}
                value={editing.value} selectionColor="#fb2637" keyboardType={goals ? 'number-pad' : editing.numeric ? 'decimal-pad' : 'default'}
                onChangeText={value => setEditing({ ...editing, value })} />}
            <View style={ui.row}>
              <Pressable accessibilityRole="button" style={[ui.secondary, styles.action]} onPress={() => close()}>
                <Text style={ui.secondaryText}>{t('取消')}</Text>
              </Pressable>
              <Pressable accessibilityRole="button" style={[ui.primary, styles.action]}
                onPress={() => close(() => change(editing.name, editing.value))}>
                <Text style={ui.primaryText}>{t('确定')}</Text>
              </Pressable>
            </View>
          </ScrollView>}
      </BottomSheet>)}
  </View>
}

function birthdayValue(value: string) {
  return value ? new Date(value + 'T12:00:00') : new Date(2000, 0, 1)
}

function localBirthday(date: Date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(part => String(part).padStart(2, '0')).join('-')
}

function form(user: Account): Record<string, string> {
  return { ...numberDraft(user), nickname: user.nickname, gender: user.gender ?? '', birthDate: user.birthDate ?? '',
    goalSessions: String(user.goalSessions ?? 0), goalMinutes: String(user.goalMinutes ?? 0) }
}

const styles = StyleSheet.create({
  title: { color: '#0e0f11', fontSize: 21, fontWeight: '700', textAlign: 'center' },
  avatarButton: { alignSelf: 'center', marginVertical: 20 },
  avatar: { width: 88, height: 88, borderRadius: 44, backgroundColor: '#cef6f6', alignItems: 'center', justifyContent: 'center' },
  camera: { position: 'absolute', right: 0, bottom: 0, backgroundColor: '#fb2637', width: 28, height: 28, borderRadius: 14,
    alignItems: 'center', justifyContent: 'center', borderColor: '#fff', borderWidth: 2 },
  goalHeader: { height: 56, paddingLeft: 5, justifyContent: 'center' },
  back: { width: 44, height: 48, justifyContent: 'center', alignItems: 'center' },
  goalsPage: { gap: 12, paddingTop: 8 },
  goalIntro: { alignItems: 'center', paddingTop: 16, paddingBottom: 20 },
  goalTitle: { marginTop: 30 },
  intro: { marginTop: 8, color: '#151719', fontSize: 14, lineHeight: 21, textAlign: 'center', maxWidth: '72%' },
  goal: { flexDirection: 'row', minHeight: 72, alignItems: 'center', gap: 3, paddingVertical: 10 },
  goalName: { fontWeight: '700', marginLeft: 9 },
  goalValue: { color: '#111', fontWeight: '800', textAlign: 'center', fontSize: 22 },
  step: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  goalInput: { width: 76, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  group: { backgroundColor: '#fff', paddingHorizontal: 16, borderRadius: 14 },
  field: { minHeight: 60, alignItems: 'center', flexDirection: 'row', gap: 8 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#eaeaea' },
  label: { flex: 1, fontSize: 15, color: '#151719' },
  value: { maxWidth: '50%', fontSize: 14, color: '#939393' },
  measure: { flex: 1, gap: 5, alignItems: 'center' },
  action: { flex: 1 },
  dialog: { backgroundColor: '#f8f8f8', maxHeight: '90%' },
  handle: { width: 50, height: 5, alignSelf: 'center', borderRadius: 3, backgroundColor: '#ddd' },
  dialogContent: { padding: 16, paddingTop: 10, paddingBottom: 28, gap: 20 },
  input: { backgroundColor: '#fff', minHeight: 62, fontSize: 21, textAlign: 'center' },
  footer: { paddingHorizontal: 15, paddingBottom: 16, paddingTop: 10, gap: 10 },
  saved: { textAlign: 'center', color: '#079678' },
  disabled: { opacity: 0.5 },
  preferenceOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  preference: { minHeight: 44, paddingHorizontal: 13, justifyContent: 'center', borderRadius: 12, backgroundColor: '#f7f7f7' },
  preferenceSelected: { backgroundColor: '#ffeef0' },
  preferenceText: { fontSize: 15, color: '#151719' },
  selectedText: { color: '#fb2637', fontSize: 15, fontWeight: '600' },
})
