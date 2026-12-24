import type { ReactNode } from 'react'
import { Modal, StatusBar, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { DetailHeader, detailStyles as ui } from './DetailUI'

// Keep the parent mounted so closing a preview restores its scroll position and filters.
export function SportPreview({ title, onBack, children }: {
  title: string; onBack: () => void; children: ReactNode
}) {
  return <Modal visible animationType="slide" onRequestClose={onBack} statusBarTranslucent navigationBarTranslucent>
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="dark-content"/>
      <DetailHeader title={title} onBack={onBack}/>
      <View style={ui.screen}>{children}</View>
    </SafeAreaView>
  </Modal>
}

export function EmptySportList({ icon, label }: { icon: ReactNode; label: string }) {
  return <View style={styles.empty}>{icon}<Text style={ui.muted}>{label}</Text></View>
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#fff' },
  empty: { alignItems: 'center', justifyContent: 'center', gap: 18, padding: 24, minHeight: 250 },
})
