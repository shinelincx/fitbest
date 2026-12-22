import type { ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

export default function StartTrainingCard({ guest, children }: { guest: boolean; children: ReactNode }) {
  const { t } = useTranslation()
  return <View style={styles.card}>
    <Text accessibilityRole="header" style={styles.title}>{t('开始训练')}</Text>
    {guest && <Text style={styles.description}>{t('游客也可以直接开练，记录保存在本机。')}</Text>}
    <View style={styles.actions}>{children}</View>
  </View>
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#e3e6ea', padding: 16, borderRadius: 12 },
  title: { color: '#0e0f11', fontSize: 20, lineHeight: 28, fontWeight: '700' },
  description: { color: '#6b7280', fontSize: 13, lineHeight: 19.5, marginTop: 4 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
})
