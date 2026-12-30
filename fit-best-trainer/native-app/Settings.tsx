import { useEffect, useState } from 'react'
import { ActivityIndicator, Alert, Animated, BackHandler, Pressable, ScrollView, TextInput, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import Check from 'lucide-react-native/icons/check'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import Music from 'lucide-react-native/icons/music'
import { clockLabel, changeDisplay, readDisplay, readHeartAlert, readRange, saveRange, validRange, type DisplayPrefs } from './displayPrefs'
import { paletteFor, themedStyles } from './appTheme'
import { readVideoCache, clearVideoCache } from './videoCache'
import { readImperial, saveImperial } from './workoutPreferences'
import { getSessionUser, logoutAccount } from '../src/utils/auth'
import HeartPulse from 'lucide-react-native/icons/heart-pulse'
import { DetailHeader } from './DetailUI'
import { ServiceRow, ServiceSheet } from './ServiceUI'
import { useDevices } from '../src/context/DeviceContext'
import { getLangSetting, LANGS, setLanguage, type LangSetting } from '../src/i18n'
import { trainingAwakeEnabled, setTrainingAwakeEnabled } from './useTrainingAwake'

const choices = {
  测量单位: ['公制', '英制'],
  时间格式: ['24 小时制', '12 小时制'],
  主题色: ['浅色', '深色'],
} as const
type SettingPanel = keyof typeof choices | '心率设置' | '背景音乐'

export default function Settings({ onClose, onLogout, onDelete, onHeart, onTheme, heartPickerOpen = false }: {
  heartPickerOpen?: boolean
  onClose: () => void; onLogout: () => void; onDelete: () => void; onHeart: () => void; onTheme: () => void
}) {
  const { t } = useTranslation()
  const [prefs, setPrefs] = useState(readDisplay)
  const [imperial, setImperial] = useState(readImperial)
  const [cache, setCache] = useState(readVideoCache)
  const [languages, setLanguages] = useState(false)
  const [selectedPanel, setPanel] = useState<SettingPanel>()
  const [keepAwake, setKeepAwake] = useState(trainingAwakeEnabled)
  const [lang, setLang] = useState(getLangSetting)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const language = LANGS.find(item => item.code === lang)?.label ?? t('跟随系统')
  const styles = settingsStyles(paletteFor(prefs.dark))
  const owner = getSessionUser()?.id ?? 'guest'
  const range = readRange(owner)
  const summary = range ? `${range.low}–${range.high} bpm${readHeartAlert(owner) ? '' : ' · ' + t('关')}` : undefined

  const cacheLabel = cache == null ? '—' : cache > 0 && cache < 1048576 * .01 ? '<0.01 MB' : (cache / 1048576).toFixed(2) + ' MB'
  function clearCache() {
    Alert.alert(t('清除缓存'), t('仅清除视频缓存，保留训练记录和登录状态。'), [
      { text: t('取消'), style: 'cancel' },
      { text: t('清除缓存'), onPress: async () => {
        setBusy(true)
        try {
          await clearVideoCache()
          const remaining = readVideoCache()
          setCache(remaining)
          Alert.alert(remaining === 0 ? t('视频缓存已清除') : t('清除失败，请稍后重试'))
        } catch { setCache(readVideoCache()); Alert.alert(t('清除失败，请稍后重试')) }
        finally { setBusy(false) }
      } },
    ])
  }
  function update(patch: Partial<DisplayPrefs>) {
    try {
      setPrefs(changeDisplay(patch))
      if (patch.dark !== undefined) onTheme()
      setStatus('')
      return true
    } catch { Alert.alert(t('保存失败，请重试。')); return false }
  }
  function select(option: number) {
    const value = option === 1
    if (selectedPanel === '测量单位') {
      if (!saveImperial(value)) return Alert.alert(t('保存失败，请重试。'))
      setImperial(value)
    } else if (selectedPanel === '主题色') {
      if (!update({ dark: value })) return
    } else if (selectedPanel === '时间格式') {
      if (!update({ hour12: value })) return
    }
    setPanel(undefined)
  }
  function showLanguages(value: boolean) {
    setStatus('')
    setLanguages(value)
  }

  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (busy) return true
      if (!languages) return false
      showLanguages(false)
      return true
    })
    return () => listener.remove()
  }, [languages, busy])

  async function selectLanguage(code: LangSetting) {
    if (busy) return
    setBusy(true)
    try {
      await setLanguage(code)
      setLang(code)
      showLanguages(false)
    } catch {
      setStatus('语言切换失败，请重试。')
    } finally {
      setBusy(false)
    }
  }

  async function signOut() {
    if (busy) return
    setBusy(true)
    try {
      if (getSessionUser()?.id !== owner) throw Error('session')
      await logoutAccount()
      if (getSessionUser()) throw Error('session')
      onLogout()
    } catch {
      setStatus('退出失败，请重试。')
    } finally {
      setBusy(false)
    }
  }

  const panel = styles.card
  return <View style={styles.container}>
    <DetailHeader dark={prefs.dark} title={t(languages ? '语言' : '设置')} disabled={busy} onBack={languages ? () => showLanguages(false) : onClose} />
    <ScrollView key={languages ? 'language' : 'main'} contentContainerStyle={styles.page}
      showsVerticalScrollIndicator={false} pointerEvents={busy ? 'none' : 'auto'}>
      {!languages ? <>
        <View style={panel}>
          <Menu dark={prefs.dark} label={t('测量单位')} value={t(imperial ? '英制' : '公制')} action={() => setPanel('测量单位')} />
          <Menu dark={prefs.dark} border label={t('语言')} value={language} action={() => showLanguages(true)} />
        </View>
        <View style={panel}>
          <Toggle dark={prefs.dark} label={t('语音播报')} checked={prefs.voice} onChange={voice => update({ voice })} />
          <Toggle dark={prefs.dark} border label={t('背景音乐')} onOpen={() => setPanel('背景音乐')} />
          <Toggle dark={prefs.dark} border label={t('屏幕常亮')} checked={keepAwake} onChange={next => {
            try {
              setTrainingAwakeEnabled(next)
              setKeepAwake(next)
              setStatus('')
            } catch { Alert.alert(t('保存失败，请重试。')) }
          }} />
        </View>
        <View style={panel}>
          <Menu dark={prefs.dark} label={t('心率设置')} value={summary} action={() => setPanel('心率设置')} />
          <Menu dark={prefs.dark} border label={t('时间格式')} value={t(choices.时间格式[Number(prefs.hour12)])} action={() => setPanel('时间格式')} />
          <Menu dark={prefs.dark} border label={t('主题色')} value={t(prefs.dark ? '深色' : '浅色')} action={() => setPanel('主题色')} />
          <Menu dark={prefs.dark} border label={t('清除缓存')} value={cacheLabel} action={clearCache} />
        </View>
        <Pressable accessibilityRole="button" style={styles.account} disabled={busy} onPress={() => {
          Alert.alert(t('退出登录？'), undefined, [
            { text: t('取消'), style: 'cancel' },
            { text: t('退出登录'), style: 'destructive', onPress: () => void signOut() },
          ])
        }}>
          <Text style={styles.accountLabel}>{t('退出登录')}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" style={styles.link} onPress={onDelete}>
          <Text style={[styles.linkLabel, prefs.dark && styles.light]}>{t('注销账号')}</Text>
        </Pressable>
      </> : <View style={panel} accessibilityRole="radiogroup">
        {[{ code: 'system', label: t('跟随系统') } as const, ...LANGS].map((item, index) =>
          <Pressable accessibilityRole="radio" accessibilityState={{ checked: lang === item.code }} key={item.code}
            disabled={busy} style={[styles.row, index > 0 && styles.border]} onPress={() => void selectLanguage(item.code)}>
            <Text style={[styles.label, styles.grow, prefs.dark && styles.light, lang === item.code && styles.current]}>{item.label}</Text>
            {lang === item.code && <Check size={21} color="#fb2637" />}
          </Pressable>)}
      </View>}
      {!!status && <Text style={styles.muted} accessibilityLiveRegion="polite">{t(status)}</Text>}
    </ScrollView>
    {busy && <View style={styles.loading} pointerEvents="auto"><ActivityIndicator color={paletteFor(prefs.dark).accent}/></View>}
    {selectedPanel === '心率设置' ? <HeartStatus key={owner} dark={prefs.dark} onHeart={onHeart}
      hidden={heartPickerOpen} onClose={() => setPanel(undefined)}/>
      : selectedPanel && <SettingsOptions dark={prefs.dark} setting={selectedPanel} onSelect={select}
      option={Number(selectedPanel === '测量单位' ? imperial : selectedPanel === '时间格式' ? prefs.hour12 : prefs.dark)} onClose={() => setPanel(undefined)} />}
  </View>
}

function Menu({ dark, label, value, action, border }: {
  dark: boolean; label: string; value?: string; action?: () => void; border?: boolean
}) {
  const styles = settingsStyles(paletteFor(dark))
  return <Pressable accessibilityRole="button" style={[styles.row, border && styles.border]} disabled={!action} onPress={action}>
    <Text style={[styles.label, styles.grow, dark && styles.light]}>{label}</Text>
    {!!value && <Text style={styles.value}>{value}</Text>}
    <ChevronRight size={18} color="#999" />
  </Pressable>
}

type ToggleProps = { dark: boolean; label: string; border?: boolean; disabled?: boolean } & (
  | { checked: boolean; onChange: (value: boolean) => void; onOpen?: never }
  | { checked?: never; onChange?: never; onOpen: () => void }
)

function Toggle({ dark, label, checked, onChange, onOpen, border, disabled }: ToggleProps) {
  const styles = settingsStyles(paletteFor(dark))
  const [position] = useState(() => new Animated.Value(checked ? 20 : 0))
  useEffect(() => {
    const animation = Animated.timing(position, { toValue: checked ? 20 : 0, duration: 150, useNativeDriver: true })
    animation.start()
    return () => animation.stop()
  }, [position, checked])
  return <Pressable disabled={disabled} accessibilityRole={onOpen ? 'button' : 'switch'} accessibilityState={{ checked, disabled }}
    style={[styles.row, border && styles.border]} onPress={onOpen ?? (() => onChange?.(!checked))}>
    <Text style={[styles.label, styles.grow, dark && styles.light]}>{label}</Text>
    <View style={[styles.track, checked && styles.active]}>
      <Animated.View style={[styles.thumb, { transform: [{ translateX: position }] }]} />
    </View>
  </Pressable>
}

function SettingsOptions({ dark, setting, onClose, option, onSelect }: {
  dark: boolean
  setting: Exclude<SettingPanel, '心率设置'>; onClose: () => void; option: number; onSelect: (index: number) => void
}) {
  const { t } = useTranslation()
  const [enabled, setEnabled] = useState(false)
  const [now] = useState(() => new Date())
  const styles = settingsStyles(paletteFor(dark))
  return <ServiceSheet dark={dark} title={t(setting)} onClose={onClose}>
    {setting === '背景音乐' ? <>
      <View style={[styles.card, styles.notice]}>
        <Music color={enabled ? '#fb2637' : '#999'} size={36}/>
      </View>
      <View style={styles.card}>
        <Toggle dark={dark} label={t(setting)} checked={enabled} onChange={setEnabled} />
      </View>
    </> : <>
      <View style={[styles.card, styles.notice]}>
        <Text accessibilityLiveRegion="polite" style={styles.status}>
          {setting === '测量单位' ? option === 0 ? 'km · km/h' : 'mi · mph'
            : setting === '时间格式' ? clockLabel(now, option === 1)
            : t(choices.主题色[option])}
        </Text>
      </View>
      <View style={[styles.card, styles.options]} accessibilityRole="radiogroup">
        {choices[setting].map((label, index) => <Pressable key={label} accessibilityRole="radio"
          accessibilityState={{ checked: index === option }} style={[styles.row, index > 0 && styles.border]}
          onPress={() => onSelect(index)}>
          <Text style={[styles.label, styles.grow, index === option && styles.current]}>{t(label)}</Text>
          {index === option && <Check size={21} color="#fb2637" />}
        </Pressable>)}
      </View>
    </>}
  </ServiceSheet>
}

function HeartStatus({ dark, hidden, onHeart, onClose }: { dark: boolean; hidden: boolean; onHeart: () => void; onClose: () => void }) {
  const owner = getSessionUser()?.id ?? 'guest'
  const [range] = useState(() => readRange(owner))
  const [low, setLow] = useState(String(range?.low ?? ''))
  const [high, setHigh] = useState(String(range?.high ?? ''))
  const [enabled, setEnabled] = useState(() => !range || readHeartAlert(owner))
  const { t } = useTranslation()
  const { devices: { heartRate } } = useDevices()
  const styles = settingsStyles(paletteFor(dark))
  const next = low || high ? { low: Number(low), high: Number(high) } : null
  const valid = /^\d{1,3}$/.test(low) && /^\d{1,3}$/.test(high) && validRange(next)
  function save() {
    if (next && !valid) return Alert.alert(t('请输入有效的心率区间，下限需小于上限。'))
    try {
      if ((getSessionUser()?.id ?? 'guest') !== owner) throw Error('session')
      saveRange(owner, next, enabled)
      onClose()
    } catch { Alert.alert(t('保存失败，请重试。')) }
  }
  // Dismiss the native modal while the device picker is on top, keeping unsaved inputs mounted.
  if (hidden) return null
  return <ServiceSheet dark={dark} avoidKeyboard title={t('心率设置')} onClose={onClose}>
    <View style={styles.card}>
      <ServiceRow dark={dark} onPress={onHeart} label={t('心率设备')} icon={<HeartPulse color="#fb2637" size={24}/>}
        value={heartRate.connected ? heartRate.name || t('已连接') : t('未连接')}/>
      <ServiceRow dark={dark} border label={t('实时心率 bpm')}
        value={heartRate.connected && heartRate.metrics.heartRate ? String(heartRate.metrics.heartRate) : '—'}/>
    </View>
    <View style={styles.card}>
      {([{ label: '下限', value: low, set: setLow }, { label: '上限', value: high, set: setHigh }]).map(({ label, value, set }, index) =>
        <View key={label} style={[styles.row, index > 0 && styles.border]}>
          <Text style={[styles.label, styles.grow]}>{t(label)}</Text>
          <TextInput style={styles.input} accessibilityLabel={t(label)} keyboardType="number-pad" maxLength={3} value={value} onChangeText={set}/>
          <Text style={styles.muted}> bpm</Text>
        </View>)}
      <Toggle dark={dark} border label={t('心率区间提醒')} disabled={!valid} checked={valid && enabled} onChange={setEnabled}/>
      <View style={[styles.row, styles.border]}>
        <Pressable accessibilityRole="button" style={styles.action} onPress={() => { setLow(''); setHigh(''); setEnabled(true) }}>
          <Text style={styles.muted}>{t('清空')}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" style={styles.action} onPress={save}><Text style={styles.current}>{t('保存')}</Text></Pressable>
      </View>
    </View>
    <Text style={styles.muted}>{t('设备需支持标准蓝牙心率服务（HRS）。')}</Text>
  </ServiceSheet>
}

const settingsStyles = themedStyles(p => StyleSheet.create({
  loading: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0002' },
  action: { minHeight: 46, minWidth: 48, justifyContent: 'center', alignItems: 'center' },
  input: { color: p.text, backgroundColor: p.subtle, borderRadius: 8, textAlign: 'center', width: 68, height: 44, padding: 0 },
  container: { flex: 1, backgroundColor: p.page },
  page: { padding: 15, paddingBottom: 32, gap: 15 },
  muted: { color: p.muted, lineHeight: 21 },
  card: { backgroundColor: p.card, paddingHorizontal: 14, borderRadius: 13 },
  options: { marginBottom: 32 },
  notice: { alignItems: 'center', paddingVertical: 24, gap: 12 },
  status: { fontSize: 20, fontWeight: '600', color: p.text, textAlign: 'center' },
  light: { color: '#fff' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 60 },
  label: { fontSize: 14, fontWeight: '500', color: p.text },
  grow: { flex: 1, marginRight: 10 },
  value: { fontSize: 13, color: p.muted, maxWidth: '48%' },
  border: { borderTopWidth: 1, borderColor: p.line },
  track: { minWidth: 51, minHeight: 31, borderRadius: 16, backgroundColor: '#dbdce1', padding: 1.5, marginRight: 4 },
  active: { backgroundColor: '#f52939' },
  thumb: { width: 28, height: 28, backgroundColor: '#fff', borderRadius: 14, elevation: 1 },
  account: { minHeight: 60, justifyContent: 'center', alignItems: 'center', backgroundColor: p.card, borderRadius: 13 },
  accountLabel: { color: p.accent, fontSize: 20 },
  link: { minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  linkLabel: { color: p.muted, textDecorationLine: 'underline', fontSize: 14 },
  current: { color: p.accent },
}))
