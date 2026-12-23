import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import FileDown from 'lucide-react-native/icons/file-down'
import X from 'lucide-react-native/icons/x'
import { detailStyles as ui } from './DetailUI'
import type { readPlanBundle, Routine } from './planModel'

type Props = {
  bundle: ReturnType<typeof readPlanBundle>
  busy: boolean
  onApply: (schedule: boolean) => void
  onClose: () => void
}

export function PlanImportSheet({ bundle, busy, onApply, onClose }: Props) {
  const { t } = useTranslation()
  return <Modal transparent animationType="slide" visible onRequestClose={onClose} statusBarTranslucent>
    <View style={styles.shade}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('取消')} style={StyleSheet.absoluteFill} disabled={busy} onPress={onClose} />
      <View style={styles.sheet} accessibilityViewIsModal>
        <View style={styles.header}>
          <Text accessibilityRole="header" style={styles.title}>{t('导入计划')}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={t('关闭')} disabled={busy} onPress={onClose} style={styles.close}>
            <X size={18} color="#222" />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.body}>
          <View style={ui.card}>
            <View style={ui.row}>
              <View style={styles.file}><FileDown size={24} color="#00b6b2" /></View>
              <Text style={[ui.section, styles.summary]}>{t('{{count}} 个计划', { count: bundle.routineCount })} · {t('{{count}} 个动作', { count: bundle.exerciseCount })}</Text>
            </View>
            {bundle.routines.map((item: Routine) => <View key={item.id} style={styles.line}>
              <Text style={styles.name}>{item.name}</Text>
              <Text style={ui.muted}>{t('{{count}} 个动作', { count: item.ex.length })}</Text>
            </View>)}
          </View>
          {!!bundle.dropped && <Text style={ui.muted}>{t('已跳过 {{count}} 个未知动作。', { count: bundle.dropped })}</Text>}
        </ScrollView>
        <View style={styles.actions}>
          {!!bundle.scheduledDays && <Text style={ui.error}>{t('选择替换周排程会覆盖现有训练日。')}</Text>}
          <Pressable accessibilityRole="button" disabled={busy} onPress={() => onApply(false)} style={ui.primary}>
            <Text style={ui.primaryText}>{t('只添加计划')}</Text>
          </Pressable>
          {!!bundle.scheduledDays && <Pressable accessibilityRole="button" disabled={busy} onPress={() => onApply(true)} style={ui.secondary}>
            <Text style={ui.secondaryText}>{t('添加并替换周排程')}</Text>
          </Pressable>}
          <Pressable accessibilityRole="button" disabled={busy} onPress={onClose} style={styles.cancel}>
            <Text style={ui.muted}>{t('取消')}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  </Modal>
}

const styles = StyleSheet.create({
  shade: { flex: 1, backgroundColor: '#0007', justifyContent: 'flex-end' },
  sheet: { maxHeight: '90%', backgroundColor: '#f8f8f8', borderTopLeftRadius: 22, borderTopRightRadius: 22 },
  header: { minHeight: 62, justifyContent: 'center', paddingHorizontal: 54 },
  title: { color: '#121416', fontSize: 18, fontWeight: '700', textAlign: 'center' },
  close: { position: 'absolute', right: 12, width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  body: { paddingHorizontal: 16, paddingBottom: 14, gap: 10 },
  file: { width: 42, height: 42, backgroundColor: '#e6faf8', borderRadius: 11, justifyContent: 'center', alignItems: 'center' },
  summary: { flex: 1 },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#ededed', flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 12 },
  name: { flex: 1, fontSize: 15, color: '#1a1d20' },
  actions: { gap: 10, paddingHorizontal: 16, paddingBottom: 16 },
  cancel: { minHeight: 44, justifyContent: 'center', alignItems: 'center' },
})
