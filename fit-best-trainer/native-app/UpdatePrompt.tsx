import { themedStyles, usePalette } from './appTheme'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import ArrowUpFromLine from 'lucide-react-native/icons/arrow-up-from-line'
import { detailStylesFor } from './DetailUI'
import { ActivityIndicator, AppState, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { checkForAppUpdate, dismissAppUpdate, useAppUpdates, type AppUpdate } from '../src/platform/appUpdates'

export function AutomaticUpdate({ idle }: { idle: boolean }) {
  const update = useAppUpdates(state => state.automaticUpdate)
  const [active, setActive] = useState(AppState.currentState === 'active')
  useEffect(() => {
    const check = () => { void checkForAppUpdate().catch(() => undefined) }
    check()
    const subscription = AppState.addEventListener('change', state => {
      setActive(state === 'active')
      if (state === 'active') check()
    })
    return () => subscription.remove()
  }, [])
  return idle && active && update ? <UpdatePrompt key={update.buildNumber} update={update} /> : null
}

export function UpdatePrompt({ update, onClose }: { update: AppUpdate; onClose?: () => void }) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const ui = detailStylesFor(palette)
  const { t, i18n } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const notes = update.notes?.[i18n.language] || update.notes?.['zh-CN'] || update.notes?.zh
  function close(remember: boolean) {
    dismissAppUpdate(update, remember)
    onClose?.()
  }
  async function download() {
    setBusy(true)
    setFailed(false)
    try {
      await Linking.openURL(update.downloadUrl)
      close(false)
    } catch {
      setFailed(true)
      setBusy(false)
    }
  }
  return <Modal transparent visible animationType="fade" onRequestClose={() => { if (!busy) close(true) }}>
    <View style={styles.shade}>
      <View style={styles.card} accessibilityViewIsModal>
        <View style={styles.icon}><ArrowUpFromLine size={30} color="#fb2637" strokeWidth={2.3} /></View>
        <Text accessibilityRole="header" style={styles.title}>{t('发现新版本')} {update.versionName}</Text>
        {typeof notes === 'string' && !!notes && <ScrollView style={styles.noteBox} contentContainerStyle={styles.copy}>
          <Text style={styles.notes}>{notes}</Text>
        </ScrollView>}
        {failed && <Text accessibilityRole="alert" style={ui.error}>{t('更新链接无法打开，请稍后重试。')}</Text>}
        <View style={styles.actions}>
          <Pressable accessibilityRole="button" disabled={busy} style={[ui.primary, busy && styles.disabled]} onPress={download}>
            {busy ? <ActivityIndicator accessibilityLabel={t('加载中…')} color="#fff" /> : <Text style={ui.primaryText}>{t('立即更新')}</Text>}
          </Pressable>
          <Pressable accessibilityRole="button" disabled={busy} style={ui.secondary} onPress={() => close(true)}>
            <Text style={styles.later}>{t('稍后')}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  </Modal>
}

const stylesFor = themedStyles(palette => StyleSheet.create({
  shade: { flex: 1, backgroundColor: '#0008', alignItems: 'center', justifyContent: 'center', padding: 26 },
  card: { width: '100%', maxWidth: 405, maxHeight: '85%', gap: 17, borderRadius: 21, backgroundColor: palette.card,
    paddingHorizontal: 20, paddingTop: 26, paddingBottom: 10 },
  icon: { alignSelf: 'center', width: 68, height: 68, backgroundColor: palette.selected, borderRadius: 34, justifyContent: 'center', alignItems: 'center' },
  title: { fontWeight: '700', fontSize: 20, color: palette.text, textAlign: 'center' },
  noteBox: { backgroundColor: palette.page, borderRadius: 12 },
  copy: { padding: 14 },
  notes: { color: palette.muted, lineHeight: 23, fontSize: 14 },
  actions: { gap: 3 },
  disabled: { backgroundColor: palette.subtle },
  later: { color: palette.muted, textAlign: 'center', fontSize: 15 },
}))
