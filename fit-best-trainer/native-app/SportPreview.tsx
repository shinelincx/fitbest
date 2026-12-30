import { themedStyles, usePalette } from './appTheme'
import type { ReactNode } from 'react'
import { Modal, StatusBar, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { DetailHeader, detailStylesFor } from './DetailUI'

// Keep the parent mounted so closing a preview restores its scroll position and filters.
export function SportPreview({ title, onBack, children }: {
  title: string; onBack: () => void; children: ReactNode
}) {
  const palette = usePalette()
  const ui = detailStylesFor(palette)
  const styles = stylesFor(palette)
  return <Modal visible animationType="slide" onRequestClose={onBack} statusBarTranslucent navigationBarTranslucent>
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle={palette.dark ? 'light-content' : 'dark-content'}/>
      <DetailHeader dark={palette.dark} title={title} onBack={onBack}/>
      <View style={ui.screen}>{children}</View>
    </SafeAreaView>
  </Modal>
}

export function EmptySportList({ icon, label }: { icon: ReactNode; label: string }) {
  const palette = usePalette()
  const ui = detailStylesFor(palette)
  const styles = stylesFor(palette)
  return <View style={styles.empty}>{icon}<Text style={ui.muted}>{label}</Text></View>
}

const stylesFor = themedStyles(palette => StyleSheet.create({
  safe: { flex: 1, backgroundColor: palette.card },
  empty: { alignItems: 'center', justifyContent: 'center', gap: 18, padding: 24, minHeight: 250 },
}))
