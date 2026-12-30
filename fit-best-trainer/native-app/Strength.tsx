import { localDateTime } from './localDateTime'
import { useEffect, useState } from 'react'
import { ActivityIndicator, Alert, BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import Bluetooth from 'lucide-react-native/icons/bluetooth'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import Link2 from 'lucide-react-native/icons/link-2'
import { DetailHeader, detailStyles as ui } from './DetailUI'
import { fetchPinBindings, fetchStrengthSessions, removePinBinding } from '../src/api'
import { PIN_MACHINE_MAP } from '../src/mock/pinMachines'
import type { PinBinding, StrengthSession } from '../src/types'
import { currentUserId } from '../src/utils/auth'
import { isThisWeek } from '../src/utils/stats'
import { formatVolume, weekVolume } from '../src/utils/strength'
import PinTraining, { MachineList } from './PinTraining'

interface Props {
  onClose: () => void
  onRecords: (id: string) => void
}

export default function Strength({ onClose, onRecords }: Props) {
  const { t } = useTranslation()
  const [owner] = useState(currentUserId)
  const [managing, setManaging] = useState(false)
  const [training, setTraining] = useState<string>()
  const [history, setHistory] = useState<StrengthSession[]>([])
  const [bindings, setBindings] = useState<PinBinding[]>([])
  const [message, setMessage] = useState('')
  const [reload, setReload] = useState(0)
  const [pending, setPending] = useState(true)

  useEffect(() => {
    if (training) return
    let active = true
    Promise.all([fetchStrengthSessions(owner), fetchPinBindings(owner)]).then(([sessions, pins]) => {
      if (!active) return
      setMessage('')
      setHistory(sessions)
      setBindings(pins)
    }).catch(() => {
      if (active) setMessage(t('读取本机记录失败，请重试'))
    }).finally(() => { if (active) setPending(false) })
    return () => { active = false }
  }, [training, owner, t, reload])

  function back() {
    if (managing) setManaging(false)
    else onClose()
  }

  useEffect(() => {
    if (training) return
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      back()
      return true
    })
    return () => subscription.remove()
  })

  function unbind(binding: PinBinding) {
    Alert.alert(t('解除插销绑定？'), binding.pinName, [
      { text: t('取消'), style: 'cancel' },
      { text: t('解除绑定'), style: 'destructive', onPress: async () => {
        setPending(true)
        setMessage('')
        try {
          await removePinBinding(binding.pinId, owner)
          setBindings(items => items.filter(item => item.pinId !== binding.pinId))
        } catch {
          setMessage(t('解绑失败，请重试'))
        } finally {
          setPending(false)
        }
      } },
    ])
  }

  if (training) return <PinTraining initialMachine={PIN_MACHINE_MAP[training]} owner={owner} history={history}
    onClose={() => { setPending(true); setTraining(undefined) }} onRecords={onRecords} />

  return <View style={ui.screen}>
    <DetailHeader title={t(managing ? '插销绑定管理' : '力量训练')} onBack={back} />
    <ScrollView key={String(managing)} contentContainerStyle={ui.content}>
      {!!message && <View style={styles.alert}>
        <Text accessibilityLiveRegion="polite" style={[ui.error, styles.grow]}>{message}</Text>
        <Pressable accessibilityRole="button" disabled={pending} style={styles.link} onPress={() => {
          setPending(true)
          setReload(count => count + 1)
        }}><Text style={ui.error}>{t('重试')}</Text></Pressable>
      </View>}
      {pending && <ActivityIndicator accessibilityLabel={t('加载中…')} color="#fb2637" />}
      {managing ? <>
        {!!bindings.length && <Text style={ui.muted}>{t('已绑定 {{count}} 个智能插销', { count: bindings.length })}</Text>}
        {bindings.map(binding => {
          const machine = PIN_MACHINE_MAP[binding.machineId]
          return <View key={binding.pinId} style={ui.card}>
            <View style={ui.row}>
              <View style={styles.device}><Bluetooth size={21} color="#00b9b0" /></View>
              <View style={styles.grow}>
                <Text style={ui.section}>{binding.pinName}</Text>
                <Text style={ui.muted}>{binding.pinId}</Text>
              </View>
              <Pressable accessibilityRole="button" style={styles.link} disabled={pending} onPress={() => unbind(binding)}>
                <Text style={styles.red}>{t('解绑')}</Text>
              </Pressable>
            </View>
            {machine ? <Pressable accessibilityRole="button" style={styles.machine} disabled={pending} onPress={() => setTraining(machine.id)}>
              <View style={styles.grow}>
                <Text style={styles.label}>{t(machine.name)}</Text>
                <Text style={ui.muted}>{machine.plateKg} kg × {machine.plates} {t('片')}</Text>
              </View>
              <ChevronRight size={18} color="#999" />
            </Pressable> : <Text style={ui.muted}>{t('器械已下架')}</Text>}
            <Text style={ui.muted}>{t('绑定时间')} · {localDateTime(new Date(binding.boundAt))}</Text>
          </View>
        })}
        {!pending && !message && !bindings.length && <View style={styles.empty}>
          <Link2 size={34} color="#bdc1c4" />
          <Text style={ui.muted}>{t('还没有绑定任何插销')}</Text>
        </View>}
        <Text style={styles.hint}>{t('一个插销同一时间绑定一台器械')} · {t('更换器械时，连接后可重新绑定')}</Text>
      </> : <>
        <View style={ui.row}>
          {[[t('本周训练'), history.filter(s => isThisWeek(s.date)).length + ' ' + t('次')],
            [t('本周容量'), formatVolume(weekVolume(history, isThisWeek))]].map(([label, value]) =>
            <View key={label} style={styles.stat}>
              <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit>{pending ? '—' : value}</Text>
              <Text style={ui.muted}>{label}</Text>
            </View>)}
        </View>
        <View style={styles.section}>
          <Text style={[ui.section, styles.grow]}>{t('智能插销器械')}</Text>
          <Pressable accessibilityRole="button" style={styles.manage} onPress={() => setManaging(true)}>
            <Text style={ui.muted}>{t('管理绑定')}</Text>
            <ChevronRight size={16} color="#999" />
          </Pressable>
        </View>
        <MachineList onSelect={m => setTraining(m.id)} disabled={pending} />
      </>}
    </ScrollView>
    <View style={styles.footer}>
      {!managing && <Text style={styles.hint}>{t('插片式器械，连接智能插销自动记录')}</Text>}
      <Pressable accessibilityRole="button" style={[ui.primary, styles.search, pending && styles.disabled]} disabled={pending} onPress={() => setTraining('scan')}>
        <Bluetooth size={20} color="#fff" />
        <Text style={ui.primaryText}>{t(managing ? '连接并绑定插销' : '搜索智能插销')}</Text>
      </Pressable>
    </View>
  </View>
}

const styles = StyleSheet.create({
  grow: { flex: 1, gap: 4 },
  alert: { ...ui.row, backgroundColor: '#fff0f1', borderRadius: 12, paddingHorizontal: 15 },
  link: { minHeight: 44, paddingHorizontal: 6, justifyContent: 'center' },
  label: { fontSize: 15, color: '#181a1b', fontWeight: '600' },
  red: { color: '#fb2637', fontSize: 14, fontWeight: '500' },
  stat: { ...ui.card, flex: 1, alignItems: 'center', gap: 6, paddingVertical: 20 },
  value: { fontSize: 26, fontWeight: '800', color: '#111314', fontVariant: ['tabular-nums'] },
  section: { ...ui.row, marginBottom: -9 },
  manage: { ...ui.row, gap: 2, minHeight: 44 },
  machine: { ...ui.row, borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#eee', paddingTop: 13 },
  device: { height: 44, width: 44, borderRadius: 22, backgroundColor: '#dff9f7', alignItems: 'center', justifyContent: 'center' },
  empty: { alignItems: 'center', minHeight: 300, gap: 16, justifyContent: 'flex-end', paddingBottom: 14 },
  hint: { ...ui.muted, textAlign: 'center' },
  footer: { paddingHorizontal: 15, paddingTop: 12, paddingBottom: 18, gap: 10, backgroundColor: '#fff' },
  search: { flexDirection: 'row', gap: 6 },
  disabled: { backgroundColor: '#d8dce1' },
})
