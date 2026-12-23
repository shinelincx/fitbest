import { useRef, useState } from 'react'
import { Modal, Pressable, ScrollView, Share, StyleSheet, Switch, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { File, Paths } from 'expo-file-system'
import * as Sharing from 'expo-sharing'
import { toByteArray } from 'base64-js'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { getHttpsApiOrigin } from '../src/api/client'
import { MACHINE_MAP, MODE_LABELS } from '../src/mock/data'
import { PIN_MACHINE_MAP } from '../src/mock/pinMachines'
import { EQUIPMENT_LABELS } from '../src/mock/strength'
import type { MachineSession, StrengthSession } from '../src/types'
import { currentUserId, getSessionUser } from '../src/utils/auth'
import {
  buildShareData, buildStrengthShareData, buildWeeklyData, decodeShare, shareFragment, type SharePayload,
} from '../src/utils/sharePayload'
import ImageIcon from 'lucide-react-native/icons/image'
import Link2 from 'lucide-react-native/icons/link-2'
import Link2Off from 'lucide-react-native/icons/link-2-off'
import Share2 from 'lucide-react-native/icons/share-2'
import WorkoutShareCard from './WorkoutShareCard'
import { DetailHeader, detailStyles as ui } from './DetailUI'

type Workout = MachineSession | StrengthSession

export default function SharedWorkout({ id, token, onClose }: { id: string; token?: string; onClose: () => void }) {
  const { t } = useTranslation()
  const data = decodeShare(token ?? null)
  const valid = data && data.id === id
  const title = valid ? t(data.v === 2 ? 'FITBEST 训练周报' : 'FITBEST 训练成绩卡') : t('分享内容已失效')
  return <View style={ui.screen}>
    <DetailHeader title={title} onBack={onClose} />
    <ScrollView contentContainerStyle={[ui.content, styles.page]}>
      {valid ? <>
        <WorkoutShareCard data={data} />
        <Text style={[ui.muted, styles.centered]}>{t('来自训练者分享')}</Text>
      </> : <View style={styles.empty}>
        <Link2Off size={52} color="#ccc" strokeWidth={1.5} />
        <Text style={ui.muted}>{t('链接不完整或数据已损坏')}</Text>
      </View>}
    </ScrollView>
  </View>
}

type Subject = { session: Workout } | { sessions: MachineSession[] }

function buildPreview(subject: Subject, t: TFunction, nickname: string | undefined, showHeartRate: boolean): SharePayload {
  if ('sessions' in subject) return buildWeeklyData(subject.sessions, { nickname })
  const session = subject.session
  if (session.kind === 'strength') {
    const machine = session.machineId && PIN_MACHINE_MAP[session.machineId]
    return buildStrengthShareData(session, {
      nickname,
      subtitle: machine ? t('{{name}} · 智能插销自动记录', { name: t(machine.name) }) : t(EQUIPMENT_LABELS[session.equipment]),
    })
  }
  const mode = t(MODE_LABELS[session.mode])
  return buildShareData(session, {
    nickname, showHeartRate,
    machineName: t(MACHINE_MAP[session.machine]?.name ?? session.machine),
    subtitle: session.completed ? mode : t('{{mode}} · 提前结束', { mode }),
  })
}

function SharePreview({ subject, onClose }: { subject: Subject; onClose: () => void }) {
  const { t } = useTranslation()
  const [owner] = useState(currentUserId)
  const user = getSessionUser()
  const name = user?.id === owner && owner !== 'guest' ? user.nickname : undefined
  const [showName, setShowName] = useState(false)
  const [showHr, setShowHr] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const renderPng = useRef<() => Promise<string>>(null)
  const s = 'session' in subject ? subject.session : undefined
  const data = buildPreview(subject, t, showName ? name : undefined, showHr)

  async function share(image: boolean) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (currentUserId() !== owner) throw new Error('Account changed')
      if (image) {
        if (!await Sharing.isAvailableAsync() || !renderPng.current) throw new Error('Image sharing unavailable')
        const encoded = await renderPng.current()
        if (currentUserId() !== owner) throw new Error('Account changed')
        const file = new File(Paths.cache, `fitbest-${Date.now()}.png`)
        file.write(toByteArray(encoded.replace(/\s/g, '')))
        try {
          await Sharing.shareAsync(file.uri, { mimeType: 'image/png', dialogTitle: t('我的 FITBEST 训练成绩') })
        } finally {
          if (file.exists) file.delete()
        }
      } else {
        const origin = getHttpsApiOrigin()
        if (!origin) throw new Error('Missing public web address')
        const title = data.v === 2 ? t('本周 {{count}} 次训练 · {{range}}', { count: data.count, range: data.range })
          : `${data.v === 3 ? data.exercise : data.machine} · ${data.metricValue} ${data.metricUnit}`
        await Share.share({ message: `${title}\n${origin}/fitbest/${shareFragment(data)}` })
      }
    } catch {
      setError(t(currentUserId() === owner ? '分享失败，请重试' : '登录账号已切换'))
    } finally {
      setBusy(false)
    }
  }

  const withHr = s && s.kind !== 'strength' && s.avgHr > 0
  const track = { true: '#00cdac', false: '#dedede' }

  return <Modal animationType="slide" onRequestClose={() => { if (!busy) onClose() }}>
    <SafeAreaView style={ui.screen}>
      <DetailHeader title={t(data.v === 2 ? '本周战报' : '分享成绩')} onBack={onClose} disabled={busy} />
      <ScrollView contentContainerStyle={[ui.content, styles.page]}>
        <WorkoutShareCard data={data} renderPng={renderPng} />
        {(name || withHr) && <View style={[ui.card, styles.preferences]}>
          {!!name && <View style={styles.row}>
            <Text style={styles.label}>{t('显示昵称')}</Text>
            <Switch disabled={busy} accessibilityLabel={t('显示昵称')} trackColor={track} thumbColor="#fff"
              value={showName} onValueChange={setShowName} />
          </View>}
          {withHr && <View style={[styles.row, !!name && styles.divider]}>
            <Text style={styles.label}>{t('显示平均心率')}</Text>
            <Switch disabled={busy} accessibilityLabel={t('显示平均心率')} trackColor={track} thumbColor="#fff"
              value={showHr} onValueChange={setShowHr} />
          </View>}
        </View>}
        <Text style={ui.muted}>{t(data.v === 3
          ? '持有链接的人都能查看成绩及完整的分组数据。' : '持有链接的人都能查看成绩。')}</Text>
      </ScrollView>
      <View style={styles.footer}>
        {!!error && <Text accessibilityLiveRegion="polite" style={ui.error}>{error}</Text>}
        <View style={ui.row}>
          <Pressable accessibilityRole="button" disabled={busy} style={[ui.secondary, styles.action]}
            onPress={() => void share(false)}>
            <Link2 size={20} color="#111" /><Text style={[ui.secondaryText, styles.actionLabel]}>{t('分享链接')}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={busy} style={[ui.primary, styles.action]}
            onPress={() => void share(true)}>
            <ImageIcon size={19} color="#fff" /><Text style={[ui.primaryText, styles.actionLabel]}>{t('分享图片')}</Text>
          </Pressable>
        </View>
      </View>
    </SafeAreaView>
  </Modal>
}

function ShareButton({ subject }: { subject: Subject }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  return <>
    <Pressable accessibilityRole="button" style={[ui.primary, styles.share]} onPress={() => setOpen(true)}>
      <Share2 size={18} color="white" />
      <Text style={ui.primaryText}>{t('sessions' in subject ? '分享周报' : '分享成绩')}</Text>
    </Pressable>
    {open && <SharePreview subject={subject} onClose={() => setOpen(false)} />}
  </>
}

export function WorkoutShareButton({ session }: { session: Workout }) {
  if (session.kind !== 'strength' && session.a1Acceptance) return null
  return <ShareButton subject={{ session }} />
}

export function WeeklyShareButton({ sessions }: { sessions: MachineSession[] }) {
  return <ShareButton subject={{ sessions: sessions.filter(item => !item.a1Acceptance) }} />
}

const styles = StyleSheet.create({
  page: { width: '100%', maxWidth: 490, alignSelf: 'center' },
  centered: { textAlign: 'center' },
  empty: { alignItems: 'center', paddingTop: 136, gap: 25 },
  preferences: { gap: 0, paddingVertical: 0 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 60, gap: 12 },
  label: { color: '#151719', fontSize: 15, flex: 1 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#e7e7e7' },
  footer: { paddingHorizontal: 15, paddingBottom: 16, paddingTop: 10, gap: 10 },
  action: { flex: 1, flexDirection: 'row', gap: 8 },
  actionLabel: { flexShrink: 1, textAlign: 'center' },
  share: { flexDirection: 'row', gap: 8 },
})
