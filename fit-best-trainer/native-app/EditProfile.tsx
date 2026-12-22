import { useEffect, useState } from 'react'
import DateTimePicker from '@react-native-community/datetimepicker'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import { launchImageLibraryAsync } from 'expo-image-picker'
import { BackHandler, Image, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import UserRound from 'lucide-react-native/icons/user-round'
import { useTranslation } from 'react-i18next'
import { fetchAccountProfile, getLocalGuestAccount, getSessionUser, isCloudAuthed, updateAccount, type Account, type ProfilePatch } from '../src/utils/auth'
import { numberDraft, profileNumbers } from '../src/utils/profileNumbers'
import { sportOptions } from '../src/utils/sportPreferences'
import { useCloudQuery } from './useCloudQuery'

type Edit = { name: string; label: string; numeric?: boolean; value: string }

export default function EditProfile({ goals, setup = false, onClose }: { goals: boolean; setup?: boolean; onClose: () => void }) {
  const { t } = useTranslation()
  const [user, setUser] = useState(() => getSessionUser() ?? getLocalGuestAccount())
  const [values, setValues] = useState(() => form(user))
  const [editing, setEditing] = useState<Edit>()
  const [avatar, setAvatar] = useState(user.avatar ?? '')
  const [preferences, setPreferences] = useState(user.sportPreferences ?? [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const body = useCloudQuery<{ fatPercentage: number | null; muscleKg: number | null }>(
    goals || setup ? undefined : '/me/body-summary', isCloudAuthed() ? user.id : null)

  useEffect(() => {
    if (!isCloudAuthed()) return
    const controller = new AbortController()
    setBusy(true)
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

  const fields = goals ? [{ id: 'goalSessions', label: '每周目标次数', numeric: true }, { id: 'goalMinutes', label: '每周目标分钟数', numeric: true }]
    : [...(setup ? [] : [{ id: 'nickname', label: '昵称' }, { id: 'gender', label: '性别' }]), { id: 'birthDate', label: '生日' },
      ...profileNumbers.map(field => ({ id: field.id, label: field.label, numeric: true }))]
  const genders = { male: '男', female: '女', other: '其他', '': '不填写' } as const

  return <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
    <Pressable accessibilityRole="button" onPress={setup ? () => void save(true) : onClose} style={styles.action} disabled={busy}><Text>‹ {t('返回')}</Text></Pressable>
    <Text accessibilityRole="header" style={styles.title}>{t(goals ? '本周目标' : setup ? '完善健身资料' : '编辑资料')}</Text>
    {setup && <Text style={styles.muted}>{t('所有项目均可选填。')}</Text>}
    {!goals && !setup && <Pressable accessibilityRole="button" accessibilityLabel={t('更换头像')} disabled={busy} onPress={() => void chooseAvatar()}>
      {avatar ? <Image accessibilityLabel={t('头像')} source={{ uri: avatar }} style={styles.avatar} />
        : <View style={[styles.avatar, styles.center]}><UserRound size={36} color="#fff" /></View>}
    </Pressable>}
    <View style={styles.card}>{fields.map(field => <Pressable accessibilityRole="button" key={field.id} style={styles.field}
      disabled={busy} onPress={() => setEditing({ name: field.id, label: field.label,
        value: values[field.id] ?? '', numeric: 'numeric' in field && field.numeric })}>
      <Text>{t(field.label)}</Text>
      <Text style={styles.muted}>{(field.id === 'gender' ? genders[values.gender as keyof typeof genders] : values[field.id]) || '—'}　›</Text>
    </Pressable>)}</View>
    {!goals && !setup && isCloudAuthed() && <View style={styles.card}>
      {body.error ? <Pressable accessibilityRole="button" style={styles.action} onPress={body.refresh}>
        <Text style={styles.muted}>{t('身体摘要读取失败')} {t('重试')}</Text>
      </Pressable> : ([
        ['体脂率', body.data?.fatPercentage, '%'], ['肌肉量', body.data?.muscleKg, 'kg'],
      ] as const).map(([label, value, unit]) => <View key={label} style={styles.field}>
        <Text>{t(label)}</Text>
        <Text style={styles.muted}>{body.loading ? t('读取中…') : value == null ? t('未测量') : `${value} ${unit}`}</Text>
      </View>)}
    </View>}
    {!goals && isCloudAuthed() && <View style={styles.preferences}>
      <Text>{t('运动偏好（可多选）')}</Text>
      <View style={styles.preferenceOptions}>{sportOptions(preferences).map(item => {
        const selected = preferences.includes(item)
        return <Pressable key={item} accessibilityRole="checkbox" accessibilityState={{ checked: selected }} disabled={busy}
          style={[styles.preference, selected && styles.preferenceSelected]} onPress={() => {
            setPreferences(current => selected ? current.filter(sport => sport !== item) : [...current, item])
            setSaved(false)
          }}><Text style={selected ? styles.white : undefined}>{t(item)}</Text></Pressable>
      })}</View>
    </View>}
    {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
    {saved && <Text accessibilityLiveRegion="polite" style={styles.muted}>{t('资料已保存')}</Text>}
    <Pressable accessibilityRole="button" style={styles.primary} disabled={busy}
      onPress={() => void save()}><Text style={styles.white}>{t(busy ? '正在处理…' : '保存资料')}</Text></Pressable>
    {setup && <Pressable accessibilityRole="button" style={styles.action} disabled={busy} onPress={() => void save(true)}>
      <Text>{t('跳过，稍后填写')}</Text>
    </Pressable>}
    {editing && <Modal transparent visible onRequestClose={() => setEditing(undefined)}>
      <View style={styles.overlay}><View style={styles.dialog}>
        <Text accessibilityRole="header" style={styles.title}>{t(editing.label)}</Text>
        {editing.name === 'birthDate' ? <DateTimePicker mode="date" display={Platform.OS === 'ios' ? 'spinner' : 'default'}
          value={editing.value ? new Date(editing.value + 'T12:00:00') : new Date(2000, 0, 1)}
          minimumDate={new Date(1900, 0, 1)} maximumDate={new Date()} onChange={(event, date) => {
            if (event.type === 'dismissed') { setEditing(undefined); return }
            if (date) {
              const value = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(part => String(part).padStart(2, '0')).join('-')
              if (Platform.OS === 'android') { setValues(current => ({ ...current, birthDate: value })); setEditing(undefined); setSaved(false) }
              else setEditing({ ...editing, value })
            }
          }} />
          : editing.name === 'gender' ? (Object.keys(genders) as (keyof typeof genders)[]).map(value =>
          <Pressable key={value} accessibilityRole="radio" accessibilityState={{ checked: value === editing.value }} style={styles.action}
            onPress={() => setEditing({ ...editing, value })}><Text>{t(genders[value])}</Text></Pressable>)
          : <TextInput style={styles.input} autoFocus accessibilityLabel={t(editing.label)} value={editing.value}
            placeholder={editing.name === 'birthDate' ? 'YYYY-MM-DD' : undefined}
            keyboardType={editing.numeric ? 'decimal-pad' : 'default'} onChangeText={value => setEditing({ ...editing, value })} />}
        <View style={styles.field}>
          <Pressable accessibilityRole="button" style={styles.action} onPress={() => setEditing(undefined)}><Text>{t('取消')}</Text></Pressable>
          <Pressable accessibilityRole="button" style={styles.action} onPress={() => {
            setValues(current => ({ ...current, [editing.name]: editing.value }))
            setSaved(false)
            setEditing(undefined)
          }}><Text>{t('确定')}</Text></Pressable>
        </View>
      </View></View>
    </Modal>}
  </ScrollView>
}

function form(user: Account): Record<string, string> {
  return { ...numberDraft(user), nickname: user.nickname, gender: user.gender ?? '', birthDate: user.birthDate ?? '',
    goalSessions: String(user.goalSessions ?? 0), goalMinutes: String(user.goalMinutes ?? 0) }
}

const styles = StyleSheet.create({
  page: { padding: 20, paddingBottom: 32, gap: 14 },
  title: { color: '#0e0f11', fontSize: 24, fontWeight: '700' },
  avatar: { width: 84, height: 84, borderRadius: 42, alignSelf: 'center', backgroundColor: '#0e0f11' },
  center: { justifyContent: 'center', alignItems: 'center' },
  card: { backgroundColor: '#fff', paddingHorizontal: 12, borderRadius: 12 },
  field: { minHeight: 48, alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  action: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start', paddingHorizontal: 12 },
  muted: { color: '#6b7280' },
  primary: { minHeight: 48, justifyContent: 'center', alignItems: 'center', backgroundColor: '#0e0f11', borderRadius: 12 },
  white: { color: '#fff', fontWeight: '700' },
  error: { color: '#b42318' },
  overlay: { flex: 1, alignItems: 'stretch', justifyContent: 'center', padding: 20, backgroundColor: '#0008' },
  dialog: { padding: 16, borderRadius: 16, backgroundColor: '#fff', gap: 12 },
  input: { borderWidth: 1, borderColor: '#d9dce1', borderRadius: 8, padding: 10, minHeight: 44 },
  preferences: { backgroundColor: '#fff', borderRadius: 12, padding: 12, gap: 8 },
  preferenceOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  preference: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', borderRadius: 8, borderWidth: 1, borderColor: '#e3e6ea' },
  preferenceSelected: { backgroundColor: '#0e0f11' },
})
