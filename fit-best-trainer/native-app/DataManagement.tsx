import * as DocumentPicker from 'expo-document-picker'
import { File, Paths } from 'expo-file-system'
import * as Sharing from 'expo-sharing'
import { useState } from 'react'
import { Alert, Pressable, ScrollView, StyleSheet, Text } from 'react-native'
import { clearSessions, clearStrengthSessions, fetchSessions, getMachineSessionOwner, importSessions,
  importStrengthSessions, parseSessionBackup, readAllStrengthSessions } from '../src/api'
import { maskEmail, maskPhone, getSessionUser, updateAccount } from '../src/utils/auth'
import { parseStrengthBackup } from '../src/utils/parseStrengthBackup'

export default function DataManagement({ onClose }: { onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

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

  async function restore() {
    const owner = getMachineSessionOwner()
    const chosen = await DocumentPicker.getDocumentAsync({ type: ['application/json','text/plain'], copyToCacheDirectory: true })
    if (chosen.canceled) return
    const file = new File(chosen.assets[0].uri)
    if ((chosen.assets[0].size ?? file.size) > 20 * 1024 * 1024) throw new Error('备份文件过大。')
    const data = JSON.parse(await file.text())
    const raw = Array.isArray(data) ? data : data?.sessions
    if (!Array.isArray(raw)) throw new Error('文件格式不正确，缺少 sessions 数据')
    const sessions = parseSessionBackup(raw)
    const strength = !Array.isArray(data) ? parseStrengthBackup(data.strengthSessions) : undefined
    if (getMachineSessionOwner().userId !== owner.userId) throw new Error('登录账号已切换')
    const count = importSessions(sessions, owner)
    if (strength) importStrengthSessions(strength, owner)
    const user = getSessionUser()
    const profile = !Array.isArray(data) && data?.profile
    if (profile && user && user.id === owner.userId) {
      try {
        await updateAccount(user.id, {
          nickname: typeof profile.nickname === 'string' ? profile.nickname : undefined,
          gender: ['male', 'female', 'other'].includes(profile.gender) ? profile.gender : undefined,
          birthYear: typeof profile.birthYear === 'number' ? profile.birthYear : undefined,
          heightCm: typeof profile.heightCm === 'number' ? profile.heightCm : undefined,
          weightKg: typeof profile.weightKg === 'number' ? profile.weightKg : undefined,
          goalSessions: typeof profile.goalSessions === 'number' ? profile.goalSessions : undefined,
          goalMinutes: typeof profile.goalMinutes === 'number' ? profile.goalMinutes : undefined,
        })
      } catch {
        setError('训练记录已导入，个人资料恢复失败')
      }
    }
    setNotice(owner.cloud ? '器械记录已加入同步队列，力量记录已保存在本机' : `已导入 ${count} 条器械训练记录`)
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

  return <ScrollView contentContainerStyle={styles.page}>
    <Pressable accessibilityRole="button" style={styles.button} disabled={busy} onPress={onClose}><Text>‹ 返回</Text></Pressable>
    <Text accessibilityRole="header" style={styles.title}>数据管理</Text>
    <Pressable accessibilityRole="button" style={styles.button} disabled={busy} onPress={() => void perform(shareBackup)}><Text>导出备份</Text></Pressable>
    <Pressable accessibilityRole="button" style={styles.button} disabled={busy} onPress={() => void perform(restore)}><Text>导入备份</Text></Pressable>
    <Pressable accessibilityRole="button" style={styles.button} disabled={busy} onPress={confirmClear}><Text style={styles.error}>清空训练记录</Text></Pressable>
    {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
    {!!notice && <Text accessibilityLiveRegion="polite">{notice}</Text>}
  </ScrollView>
}

const styles = StyleSheet.create({
  page: { padding: 20, paddingBottom: 32, gap: 12 },
  title: { fontSize: 24, fontWeight: '700', color: '#0e0f11' },
  button: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 8, backgroundColor: '#fff' },
  error: { color: '#b42318' },
})
