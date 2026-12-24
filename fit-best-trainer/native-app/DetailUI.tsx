import type { ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import ArrowLeft from 'lucide-react-native/icons/arrow-left'
import ChevronDown from 'lucide-react-native/icons/chevron-down'
import { useTranslation } from 'react-i18next'

interface HeaderProps {
  surface?: 'page'
  title: string
  onBack: () => void
  onTitle?: () => void
  disabled?: boolean
  right?: ReactNode
}

export function DetailHeader({ title, onBack, disabled, right, onTitle, surface }: HeaderProps) {
  const { t } = useTranslation()
  const heading = <Text accessibilityRole={onTitle ? undefined : 'header'} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.76}
    style={[bar.title, surface === 'page' && { fontWeight: '600' }]}>{title}</Text>
  return <View style={[bar.header, surface === 'page' && { backgroundColor: '#f8f8f8' }]}>
    <Pressable accessibilityRole="button" accessibilityLabel={t('返回')} disabled={disabled}
      onPress={onBack} style={({ pressed }) => [bar.back, (disabled || pressed) && bar.dim]}>
      <ArrowLeft size={25} color="#141719" strokeWidth={2.3} />
    </Pressable>
    <View style={[bar.center, !!right && bar.withActions]} pointerEvents="box-none">
      {onTitle ? <Pressable accessibilityRole="button" onPress={onTitle} style={bar.selector}>
        {heading}<ChevronDown size={15} color="#111" strokeWidth={2.2}/>
      </Pressable> : heading}
    </View>
    {right != null && <View style={bar.right}>{right}</View>}
  </View>
}

const bar = StyleSheet.create({
  header: { backgroundColor: '#fff', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    height: 56, paddingLeft: 5, paddingRight: 11 },
  back: { alignItems: 'center', justifyContent: 'center', width: 44, height: 48 },
  dim: { opacity: .38 },
  center: { position: 'absolute', left: 55, right: 55, alignItems: 'center' },
  selector: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4 },
  title: { flexShrink: 1, textAlign: 'center', fontSize: 18, fontWeight: '500', includeFontPadding: false, color: '#0a0c0e' },
  withActions: { left: '24%', right: '24%' },
  right: { maxWidth: '38%', flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 6 },
})

export const detailStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#f8f8f8' },
  content: { padding: 15, gap: 14, paddingBottom: 32 },
  card: { padding: 16, borderRadius: 14, backgroundColor: 'white', gap: 12 },
  primary: { minHeight: 52, paddingHorizontal: 15, paddingVertical: 11, borderRadius: 11, backgroundColor: '#fb2637',
    alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: 'white', fontSize: 16, fontWeight: '700', textAlign: 'center' },
  secondary: { minHeight: 48, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 11, backgroundColor: '#fff',
    alignItems: 'center', justifyContent: 'center' },
  secondaryText: { color: '#131518', fontSize: 15, fontWeight: '600', textAlign: 'center' },
  input: { backgroundColor: '#f3f4f5', minHeight: 48, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10, fontSize: 16, color: '#141719' },
  section: { fontSize: 16, fontWeight: '700', color: '#141719' },
  muted: { fontSize: 13, lineHeight: 20, color: '#737579' },
  error: { color: '#cf2135', fontSize: 14, lineHeight: 21 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
})
