import { themedStyles, usePalette } from './appTheme'
import Upload from 'lucide-react-native/icons/upload'
import Download from 'lucide-react-native/icons/download'
import { useTranslation } from 'react-i18next'
import { detailStylesFor } from './DetailUI'
import { ServicePage, ServiceButton, ServiceRow } from './ServiceUI'
import * as DocumentPicker from 'expo-document-picker'
import { File, Paths } from 'expo-file-system'
import * as Sharing from 'expo-sharing'
import { useEffect, useState } from 'react'
import { Alert, BackHandler, StyleSheet, Switch, Text, View } from 'react-native'
import { clearSessions, clearStrengthSessions, fetchSessions, getMachineSessionOwner, importSessions,
  importStrengthSessions, parseSessionBackup, readAllStrengthSessions } from '../src/api'
import { maskEmail, maskPhone, getSessionUser, isCloudAuthed, updateAccount } from '../src/utils/auth'
import { parseBackup } from './backup'

type ImportPreview = ReturnType<typeof parseBackup> & { owner: ReturnType<typeof getMachineSessionOwner> }

export default function DataManagement({ onClose }: { onClose: () => void }) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const d = detailStylesFor(palette)
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [preview, setPreview] = useState<ImportPreview>()
  const [restoreProfile, setRestoreProfile] = useState(false)
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (busy) return true
      if (!preview) return false
      setPreview(undefined)
      return true
    })
    return () => listener.remove()
  }, [busy, preview])

  async function perform(task: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await task()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '操作未完成，请重试。')
    } finally {
      setBusy(false)
    }
  }

  async function shareBackup() {
    if (!(await Sharing.isAvailableAsync())) throw new Error('此设备暂不支持文件分享。')
    const owner = getMachineSessionOwner()
    const sessions = parseSessionBackup(await fetchSessions({ requireCloud: true }))
    if (getMachineSessionOwner().userId !== owner.userId) throw new Error('登录账号已切换')
    const user = getSessionUser()
    const payload = {
      app: 'fit-best', version: 2, exportedAt: new Date().toISOString(), sessions,
      cloudOwner: owner.cloud ? owner.userId : undefined,
      strengthSessions: readAllStrengthSessions(),
      profile: user && {
        nickname: user.nickname, phone: maskPhone(user.phone), email: maskEmail(user.email),
        gender: user.gender, birthYear: user.birthYear, heightCm: user.heightCm, weightKg: user.weightKg,
        goalSessions: user.goalSessions, goalMinutes: user.goalMinutes,
      },
    }
    const file = new File(Paths.cache, `fitbest-backup-${new Date().toISOString().slice(0, 10)}.json`)
    file.write(JSON.stringify(payload, null, 2))
    await Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: '导出 FitBest 备份' })
  }

  async function chooseBackup() {
    const owner = getMachineSessionOwner()
    if (owner.cloud && !isCloudAuthed()) throw new Error('请先重新登录再导入备份。')
    const chosen = await DocumentPicker.getDocumentAsync({ type: ['application/json','text/plain'], copyToCacheDirectory: true })
    if (chosen.canceled) return
    const file = new File(chosen.assets[0].uri)
    if ((chosen.assets[0].size ?? file.size) > 20 * 1024 * 1024) throw new Error('备份文件过大。')
    const backup = parseBackup(await file.text(), owner.cloud ? owner.userId ?? undefined : undefined)
    if (getMachineSessionOwner().userId !== owner.userId) throw new Error('登录账号已切换')
    setRestoreProfile(false)
    setPreview({ ...backup, owner })
  }

  async function restore() {
    if (!preview) return
    const { owner, sessions, strength, profile } = preview
    const current = getMachineSessionOwner()
    if (current.userId !== owner.userId || current.cloud !== owner.cloud || (owner.cloud && !isCloudAuthed())) {
      setPreview(undefined)
      throw new Error('登录状态已改变，请重新选择备份。')
    }
    const count = importSessions(sessions, owner, 'merge')
    const before = readAllStrengthSessions().length
    if (strength?.length) importStrengthSessions(strength, owner)
    const added = readAllStrengthSessions().length - before
    setPreview(undefined)
    const user = getSessionUser()
    if (restoreProfile && profile && user && user.id === owner.userId) {
      try {
        await updateAccount(user.id, profile)
      } catch {
        setError('训练记录已导入，个人资料恢复失败')
      }
    }
    setNotice((owner.cloud ? `${count} 条器械记录已加入同步队列` : `本机新增 ${count} 条器械记录`) + `，新增 ${added} 条本机力量记录。`)
  }

  function confirmClear() {
    const owner = getMachineSessionOwner()
    Alert.alert('清空训练记录？', '这会影响累计训练数据和个人最好成绩。', [
      { text: '取消', style: 'cancel' },
      { text: '确认清空', style: 'destructive', onPress: () => void perform(async () => {
        if (getMachineSessionOwner().userId !== owner.userId) throw new Error('登录账号已切换')
        await clearSessions(owner)
        clearStrengthSessions(owner.userId)
        setNotice('训练记录已清空。')
      }) },
    ])
  }

  return <ServicePage dark={palette.dark} title={t(preview ? '确认导入' : '数据管理')} disabled={busy} onBack={preview ? () => setPreview(undefined) : onClose}>
    {preview ? <>
      <View style={styles.group}>
        <Text style={[d.section, styles.heading]}>{preview.owner.cloud
          ? t('云端账号「{{name}}」', { name: getSessionUser()?.nickname }) : t('本机游客')}</Text>
        <ServiceRow dark={palette.dark} border label={t('器械记录')} value={t('{{count}} 条', { count: preview.sessions.length })} />
        <ServiceRow dark={palette.dark} border label={t('力量记录')} value={t('{{count}} 条', { count: preview.strength?.length ?? 0 })} />
      </View>
      {preview.profile && <View style={styles.restore}>
        <Text style={styles.label}>{t('同时恢复备份中的个人资料与目标')}</Text>
        <Switch trackColor={{ true: '#fb2637' }} thumbColor="#fff" accessibilityLabel={t('恢复个人资料与目标')}
          value={restoreProfile} onValueChange={setRestoreProfile} disabled={busy} />
      </View>}
      <Text style={d.muted}>{t(preview.owner.cloud ? '器械记录会同步到当前账号。请确认备份属于你本人。' : '合并到本机，保留已有记录。')}{t('力量记录仅保存在本机。')}</Text>
      <ServiceButton dark={palette.dark} label={t(busy ? '正在导入…' : '确认导入')} disabled={busy} onPress={() => void perform(restore)} />
      <ServiceButton dark={palette.dark} label={t('取消')} kind="secondary" disabled={busy} onPress={() => setPreview(undefined)} />
    </> : <>
      <View style={styles.group}>
        <ServiceRow dark={palette.dark} label={t('导出备份')} icon={<Upload size={21} color="#16beac" />} disabled={busy} onPress={() => void perform(shareBackup)} />
        <ServiceRow dark={palette.dark} border label={t('导入旧版或本机备份')} icon={<Download size={21} color="#529aff" />}
          disabled={busy} onPress={() => void perform(chooseBackup)} />
      </View>
      <Text style={styles.tip}>{t('从旧版迁移时，请先在旧版「数据管理」导出备份并保存文件，再在这里选择 JSON 文件。云端用户请先登录原账号。备份不包含密码和登录凭证。')}</Text>
      <ServiceButton dark={palette.dark} label={t('清空训练记录')} kind="destructive" disabled={busy} onPress={confirmClear} />
    </>}
    {!!error && <Text accessibilityLiveRegion="polite" style={d.error}>{t(error)}</Text>}
    {!!notice && <Text accessibilityLiveRegion="polite" style={d.muted}>{t(notice)}</Text>}
  </ServicePage>
}

const stylesFor = themedStyles(palette => StyleSheet.create({
  group: { borderRadius: 14, paddingHorizontal: 15, backgroundColor: palette.card },
  heading: { paddingVertical: 20 },
  tip: { color: palette.muted, fontSize: 13, lineHeight: 21, paddingHorizontal: 4, marginBottom: 10 },
  restore: { flexDirection: 'row', alignItems: 'center', padding: 15, borderRadius: 14, backgroundColor: palette.card, gap: 12 },
  label: { fontSize: 14, flex: 1, color: palette.text },
}))
