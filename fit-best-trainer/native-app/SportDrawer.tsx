import { themedStyles, usePalette } from './appTheme'
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import Check from 'lucide-react-native/icons/check'
import type { MachineInfo, MachineType } from '../src/types'
import { MachineIcon } from './SportIcons'

export function SportDrawer({ catalog, selected, choose, onClose }: {
  catalog: MachineInfo[]; selected?: MachineType; choose: (machine: MachineType) => void; onClose: () => void
}) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  const inset = useSafeAreaInsets()
  return <Modal transparent visible animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
    <View style={styles.dim}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('关闭')} style={StyleSheet.absoluteFill} onPress={onClose}/>
      <View style={styles.drawer}>
        <ScrollView contentContainerStyle={{ paddingTop: inset.top + 31.5, paddingBottom: 26 + inset.bottom, paddingHorizontal: 20, gap: 10 }}>
          <Text accessibilityRole="header" style={styles.heading}>{t('设备类型')}</Text>
          {!catalog.length && <Text style={styles.empty}>{t('暂无可用器械')}</Text>}
          {catalog.map(({ type, name }) => {
            const active = type === selected
            return <Pressable key={type} onPress={() => choose(type)} accessibilityRole="radio"
              accessibilityState={{ checked: active }} style={styles.tile}>
              <View style={styles.machine}>
                <MachineIcon machine={type} color={active ? palette.accent : palette.muted}/>
              </View>
              <Text style={styles.name} numberOfLines={2}>{t(name)}</Text>
              <View style={[styles.check, active && styles.accent]}>{active && <Check size={14} strokeWidth={3} color="#fff"/>}</View>
            </Pressable>
          })}
        </ScrollView>
      </View>
    </View>
  </Modal>
}

const stylesFor = themedStyles(palette => StyleSheet.create({
  dim: { flex: 1, backgroundColor: '#0008' },
  drawer: { width: '75%', maxWidth: 460, flex: 1, backgroundColor: palette.page },
  heading: { fontSize: 22, color: palette.text, fontWeight: '800', marginLeft: 4, marginBottom: 13 },
  empty: { fontSize: 15, color: palette.muted, paddingVertical: 24, textAlign: 'center' },
  tile: { backgroundColor: palette.card, borderRadius: 5, paddingHorizontal: 15, minHeight: 65, alignItems: 'center', flexDirection: 'row', gap: 8 },
  name: { flex: 1, fontSize: 15, fontWeight: '800', color: palette.text },
  machine: { backgroundColor: palette.subtle, width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  check: { width: 20, height: 20, borderRadius: 10, backgroundColor: palette.subtle, alignItems: 'center', justifyContent: 'center' },
  accent: { backgroundColor: '#ff2436' },
}))
