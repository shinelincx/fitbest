import { paletteFor, themedStyles } from './appTheme'
import type { ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import ArrowLeft from 'lucide-react-native/icons/arrow-left'
import ChevronDown from 'lucide-react-native/icons/chevron-down'
import { useTranslation } from 'react-i18next'

interface HeaderProps {
  dark?: boolean
  surface?: 'page'
  title: string
  onBack: () => void
  onTitle?: () => void
  disabled?: boolean
  right?: ReactNode
}

export function DetailHeader({ dark = false, title, onBack, disabled, right, onTitle, surface }: HeaderProps) {
  const { t } = useTranslation()
  const palette = paletteFor(dark)
  const heading = <Text accessibilityRole={onTitle ? undefined : 'header'} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.76}
    style={[bar.title, { color: palette.text }, surface === 'page' && { fontWeight: '600' }]}>{title}</Text>
  return <View style={[bar.header, { backgroundColor: surface === 'page' ? palette.page : palette.card }]}>
    <Pressable accessibilityRole="button" accessibilityLabel={t('返回')} disabled={disabled}
      onPress={onBack} style={({ pressed }) => [bar.back, (disabled || pressed) && bar.dim]}>
      <ArrowLeft size={25} color={palette.text} strokeWidth={2.3} />
    </Pressable>
    <View style={[bar.center, !!right && bar.withActions]} pointerEvents="box-none">
      {onTitle ? <Pressable accessibilityRole="button" onPress={onTitle} style={bar.selector}>
        {heading}<ChevronDown size={15} color={palette.text} strokeWidth={2.2}/>
      </Pressable> : heading}
    </View>
    {right != null && <View style={bar.right}>{right}</View>}
  </View>
}

const bar = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    height: 56, paddingLeft: 5, paddingRight: 11 },
  back: { alignItems: 'center', justifyContent: 'center', width: 44, height: 48 },
  dim: { opacity: .38 },
  center: { position: 'absolute', left: 55, right: 55, alignItems: 'center' },
  selector: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4 },
  title: { flexShrink: 1, textAlign: 'center', fontSize: 18, fontWeight: '500', includeFontPadding: false },
  withActions: { left: '24%', right: '24%' },
  right: { maxWidth: '38%', flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 6 },
})

export const detailStylesFor = themedStyles(palette => StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.page },
  content: { padding: 15, gap: 14, paddingBottom: 32 },
  card: { padding: 16, borderRadius: 14, backgroundColor: palette.card, gap: 12 },
  primary: { minHeight: 52, paddingHorizontal: 15, paddingVertical: 11, borderRadius: 11, backgroundColor: '#fb2637',
    alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: 'white', fontSize: 16, fontWeight: '700', textAlign: 'center' },
  secondary: { minHeight: 48, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 11, backgroundColor: palette.card,
    alignItems: 'center', justifyContent: 'center' },
  secondaryText: { color: palette.text, fontSize: 15, fontWeight: '600', textAlign: 'center' },
  input: { backgroundColor: palette.subtle, minHeight: 48, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10, fontSize: 16, color: palette.text },
  section: { fontSize: 16, fontWeight: '700', color: palette.text },
  muted: { fontSize: 13, lineHeight: 20, color: palette.muted },
  error: { color: palette.accent, fontSize: 14, lineHeight: 21 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
}))

export const detailStyles = detailStylesFor(paletteFor(false))
