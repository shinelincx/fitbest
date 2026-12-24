import { useEffect, useState } from 'react'
import { Alert, Animated, BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import Check from 'lucide-react-native/icons/check'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import Music from 'lucide-react-native/icons/music'
import Volume2 from 'lucide-react-native/icons/volume-2'
import HeartPulse from 'lucide-react-native/icons/heart-pulse'
import { DetailHeader } from './DetailUI'
import { ServiceRow, ServiceSheet } from './ServiceUI'
import { useDevices } from '../src/context/DeviceContext'
import { getLangSetting, LANGS, setLanguage, type LangSetting } from '../src/i18n'
import { trainingAwakeEnabled, setTrainingAwakeEnabled } from './useTrainingAwake'
import { logoutAccount } from '../src/utils/auth'

const choices = {
  测量单位: ['公制', '英制'],
  时间格式: ['24 小时制', '12 小时制'],
  主题色: ['浅色', '深色'],
} as const
type PreviewSetting = keyof typeof choices | '心率设置' | '语音播报' | '背景音乐'

export default function Settings({ onClose, onLogout }: {
  onClose: () => void; onLogout: () => void
}) {
  const { t, i18n } = useTranslation()
  const [languages, setLanguages] = useState(false)
  const [preview, setPreview] = useState<PreviewSetting>()
  const [keepAwake, setKeepAwake] = useState(trainingAwakeEnabled)
  const [lang, setLang] = useState(getLangSetting)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const language = LANGS.find(item => item.code === (lang === 'system' ? i18n.language : lang))?.label ?? t('跟随系统')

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
      // setLanguage writes the preference before loading the translation bundle.
      await setLanguage(lang).catch(() => undefined)
      setStatus('语言切换失败，请重试。')
    } finally {
      setBusy(false)
    }
  }

  async function signOut() {
    if (busy) return
    setBusy(true)
    try {
      await logoutAccount()
      onLogout()
    } catch {
      setStatus('退出失败，请重试。')
    } finally {
      setBusy(false)
    }
  }

  return <View style={styles.container}>
    <DetailHeader title={t(languages ? '语言' : '设置')} disabled={busy} onBack={languages ? () => showLanguages(false) : onClose} />
    <ScrollView key={languages ? 'language' : 'main'} contentContainerStyle={styles.page}
      showsVerticalScrollIndicator={false} pointerEvents={busy ? 'none' : 'auto'}>
      {!languages ? <>
        <View style={styles.card}>
          <Menu label={t('测量单位')} value={t('公制')} action={() => setPreview('测量单位')} />
          <Menu border label={t('语言')} value={language} action={() => showLanguages(true)} />
        </View>
        <View style={styles.card}>
          <Toggle label={t('语音播报')} onPreview={() => setPreview('语音播报')} />
          <Toggle border label={t('背景音乐')} onPreview={() => setPreview('背景音乐')} />
          <Toggle border label={t('屏幕常亮')} checked={keepAwake} onChange={next => {
            try {
              setTrainingAwakeEnabled(next)
              setKeepAwake(next)
              setStatus('')
            } catch { setStatus('保存失败，请重试。') }
          }} />
        </View>
        <View style={styles.card}>
          <Menu label={t('心率设置')} action={() => setPreview('心率设置')} />
          <Menu border label={t('时间格式')} action={() => setPreview('时间格式')} />
          <Menu border label={t('主题色')} value={t('浅色')} action={() => setPreview('主题色')} />
          <Menu border label={t('清除缓存')} value="—" />
        </View>
        <Pressable accessibilityRole="button" style={styles.account} disabled={busy} onPress={() => {
          Alert.alert(t('退出登录？'), undefined, [
            { text: t('取消'), style: 'cancel' },
            { text: t('退出登录'), style: 'destructive', onPress: () => void signOut() },
          ])
        }}>
          <Text style={styles.accountLabel}>{t('退出登录')}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" style={styles.link} disabled>
          <Text style={styles.linkLabel}>{t('注销账号')}</Text>
        </Pressable>
      </> : <View style={styles.card} accessibilityRole="radiogroup">
        {[{ code: 'system', label: t('跟随系统') } as const, ...LANGS].map((item, index) =>
          <Pressable accessibilityRole="radio" accessibilityState={{ checked: lang === item.code }} key={item.code}
            disabled={busy} style={[styles.row, index > 0 && styles.border]} onPress={() => void selectLanguage(item.code)}>
            <Text style={[styles.label, styles.grow, lang === item.code && styles.current]}>{item.label}</Text>
            {lang === item.code && <Check size={21} color="#fb2637" />}
          </Pressable>)}
      </View>}
      {!!status && <Text style={styles.muted} accessibilityLiveRegion="polite">{t(status)}</Text>}
    </ScrollView>
    {preview && <SettingsPreview setting={preview} onClose={() => setPreview(undefined)} />}
  </View>
}

function Menu({ label, value, action, border }: {
  label: string; value?: string; action?: () => void; border?: boolean
}) {
  return <Pressable accessibilityRole="button" style={[styles.row, border && styles.border]} disabled={!action} onPress={action}>
    <Text style={[styles.label, styles.grow]}>{label}</Text>
    {!!value && <Text style={styles.value}>{value}</Text>}
    <ChevronRight size={18} color="#999" />
  </Pressable>
}

type ToggleProps = { label: string; border?: boolean } & (
  | { checked: boolean; onChange: (value: boolean) => void; onPreview?: never }
  | { checked?: never; onChange?: never; onPreview: () => void }
)

function Toggle({ label, checked, onChange, onPreview, border }: ToggleProps) {
  const [position] = useState(() => new Animated.Value(checked ? 20 : 0))
  useEffect(() => {
    const animation = Animated.timing(position, { toValue: checked ? 20 : 0, duration: 150, useNativeDriver: true })
    animation.start()
    return () => animation.stop()
  }, [position, checked])
  return <Pressable accessibilityRole={onPreview ? 'button' : 'switch'} accessibilityState={{ checked }}
    style={[styles.row, border && styles.border]} onPress={onPreview ?? (() => onChange?.(!checked))}>
    <Text style={[styles.label, styles.grow]}>{label}</Text>
    <View style={[styles.track, checked && styles.active]}>
      <Animated.View style={[styles.thumb, { transform: [{ translateX: position }] }]} />
    </View>
  </Pressable>
}

// These values only live while the sheet is open. The app preferences stay unchanged.
function SettingsPreview({ setting, onClose }: { setting: PreviewSetting; onClose: () => void }) {
  const { t } = useTranslation()
  const [option, setOption] = useState(0)
  const [enabled, setEnabled] = useState(false)
  const [now] = useState(() => new Date())
  const AudioIcon = setting === '语音播报' ? Volume2 : Music
  return <ServiceSheet title={t(setting)} onClose={onClose}>
    {setting === '心率设置' ? <HeartStatus /> : setting === '语音播报' || setting === '背景音乐' ? <>
      <View style={[styles.card, styles.notice]}>
        <AudioIcon color={enabled ? '#fb2637' : '#999'} size={36}/>
      </View>
      <View style={styles.card}>
        <Toggle label={t(setting)} checked={enabled} onChange={setEnabled} />
      </View>
    </> : <>
      <View style={[styles.card, styles.notice, setting === '主题色' && option === 1 && styles.dark]}>
        <Text accessibilityLiveRegion="polite" style={[styles.status, setting === '主题色' && option === 1 && styles.light]}>
          {setting === '测量单位' ? option === 0 ? 'km · km/h · kg' : 'mi · mph · lb'
            : setting === '时间格式' ? now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: option === 1 })
            : t(choices.主题色[option])}
        </Text>
      </View>
      <View style={styles.card} accessibilityRole="radiogroup">
        {choices[setting].map((label, index) => <Pressable key={label} accessibilityRole="radio"
          accessibilityState={{ checked: index === option }} style={[styles.row, index > 0 && styles.border]}
          onPress={() => setOption(index)}>
          <Text style={[styles.label, styles.grow, index === option && styles.current]}>{t(label)}</Text>
          {index === option && <Check size={21} color="#fb2637" />}
        </Pressable>)}
      </View>
    </>}
  </ServiceSheet>
}

function HeartStatus() {
  const { t } = useTranslation()
  const { devices: { heartRate } } = useDevices()
  return <>
    <View style={styles.card}>
      <ServiceRow label={t('心率设备')} icon={<HeartPulse color="#fb2637" size={24}/>}
        value={heartRate.connected ? heartRate.name || t('已连接') : t('未连接')}/>
      <ServiceRow border label={t('实时心率 bpm')}
        value={heartRate.connected && heartRate.metrics.heartRate ? String(heartRate.metrics.heartRate) : '—'}/>
      <ServiceRow border label={t('心率区间')} value="—"/>
    </View>
    <Text style={styles.muted}>{t('设备需支持标准蓝牙心率服务（HRS）。')}</Text>
  </>
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8f8f8' },
  page: { padding: 15, paddingBottom: 32, gap: 15 },
  muted: { color: '#707174', lineHeight: 21 },
  card: { backgroundColor: '#fff', paddingHorizontal: 14, borderRadius: 13 },
  notice: { alignItems: 'center', paddingVertical: 24, gap: 12 },
  status: { fontSize: 20, fontWeight: '600', color: '#121416', textAlign: 'center' },
  dark: { backgroundColor: '#1b1b1f' },
  light: { color: '#fff' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 60 },
  label: { fontSize: 14, fontWeight: '500', color: '#08090a' },
  grow: { flex: 1, marginRight: 10 },
  value: { fontSize: 13, color: '#999', maxWidth: '48%' },
  border: { borderTopWidth: 1, borderColor: '#e8eaed' },
  track: { minWidth: 51, minHeight: 31, borderRadius: 16, backgroundColor: '#dbdce1', padding: 1.5, marginRight: 4 },
  active: { backgroundColor: '#f52939' },
  thumb: { width: 28, height: 28, backgroundColor: '#fff', borderRadius: 14, elevation: 1 },
  account: { minHeight: 60, justifyContent: 'center', alignItems: 'center', backgroundColor: '#fff', borderRadius: 13 },
  accountLabel: { color: '#f52939', fontSize: 20 },
  link: { minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  linkLabel: { color: '#999', textDecorationLine: 'underline', fontSize: 14 },
  current: { color: '#fb2637' },
})
