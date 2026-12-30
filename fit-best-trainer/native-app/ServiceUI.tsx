import { paletteFor } from './appTheme'
import { useEffect, type ReactNode } from 'react'
import { BackHandler, Image, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { BottomSheet } from './BottomSheet'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import X from 'lucide-react-native/icons/x'
import { useTranslation } from 'react-i18next'
import { DetailHeader, detailStylesFor } from './DetailUI'

type PageProps = {
  dark?: boolean
  title: string
  children: ReactNode
  onBack: () => void
  nested?: boolean
  disabled?: boolean
  right?: ReactNode
  refreshing?: boolean
  onRefresh?: () => void
}

export function ServicePage({ dark = false, title, children, onBack, nested, disabled, right, refreshing, onRefresh }: PageProps) {
  const palette = paletteFor(dark)
  const d = detailStylesFor(palette)
  useEffect(() => {
    if (!nested && !disabled) return
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!disabled) onBack()
      return true
    })
    return () => handler.remove()
  }, [nested, disabled, onBack])
  return <View style={d.screen}>
    <DetailHeader dark={dark} title={title} onBack={onBack} right={right} disabled={disabled} />
    <ScrollView contentContainerStyle={d.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
      refreshControl={onRefresh ? <RefreshControl tintColor={palette.muted} refreshing={!!refreshing} onRefresh={onRefresh} /> : undefined}>
      {children}
    </ScrollView>
  </View>
}

type ActionProps = {
  dark?: boolean
  label: string
  disabled?: boolean
  onPress: () => void
  kind?: 'primary' | 'secondary' | 'destructive' | 'link'
}

export function ServiceButton({ dark = false, label, onPress, disabled, kind = 'primary' }: ActionProps) {
  const palette = paletteFor(dark)
  const d = detailStylesFor(palette)
  const link = kind === 'link'
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={({ pressed }) => [link ? s.link : kind === 'primary' ? d.primary : d.secondary,
      disabled && s.disabled, pressed && s.pressed]}>
    <Text style={link ? [s.linkText, { color: palette.text }] : kind === 'primary' ? d.primaryText : kind === 'destructive' ? [s.danger, { color: palette.accent }] : d.secondaryText}>
      {label}
    </Text>
  </Pressable>
}

export function ServiceRow({ label, value, icon, onPress, disabled, border, dark = false }: {
  label: string; value?: string; icon?: ReactNode; onPress?: () => void; disabled?: boolean; border?: boolean; dark?: boolean
}) {
  const palette = paletteFor(dark)
  const divider = border && [s.border, { borderTopColor: palette.line }]
  const content = <>
    {icon && <View style={s.badge}>{icon}</View>}
    <Text style={[s.label, { color: palette.text }]}>{label}</Text>
    {!!value && <Text style={[s.value, { color: palette.muted }]}>{value}</Text>}
    {onPress && <ChevronRight color={palette.muted} size={18} strokeWidth={2} />}
  </>
  if (!onPress) return <View style={[s.row, divider]}>{content}</View>
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={({ pressed }) => [s.row, divider, disabled && s.disabled, pressed && s.pressed]}>
    {content}
  </Pressable>
}

export function ServiceState({ dark = false, icon, title, onLogin, description }: {
  dark?: boolean
  icon: ReactNode; title: string; onLogin?: () => void; description?: string
}) {
  const { t } = useTranslation()
  const palette = paletteFor(dark)
  const d = detailStylesFor(palette)
  return <View style={s.empty}>
    <View style={[s.ring, { backgroundColor: palette.selected }]}><View style={[s.symbol, { backgroundColor: palette.card }]}>{icon}</View></View>
    <Text style={[d.section, s.center]}>{title}</Text>
    {!!description && <Text style={[d.muted, s.center]}>{description}</Text>}
    {onLogin && <View style={s.login}><ServiceButton dark={dark} label={t('去登录')} onPress={onLogin} /></View>}
  </View>
}

export function ServiceBrand() {
  return <View style={s.brand}>
    <Image source={require('../native-assets/icon-foreground.png')} style={s.logo} fadeDuration={0} />
    <Text style={s.wordmark}>FITBEST</Text>
  </View>
}

export function ServiceSheet({ title, children, footer, onClose, disabled, refreshing, onRefresh, dark = false, avoidKeyboard }: {
  title: string; children: ReactNode; footer?: ReactNode; onClose: () => void; disabled?: boolean
  refreshing?: boolean; onRefresh?: () => void; dark?: boolean; avoidKeyboard?: boolean
}) {
  const { t } = useTranslation()
  const palette = paletteFor(dark)
  const d = detailStylesFor(palette)
  return <BottomSheet onClose={onClose} disabled={disabled} avoidKeyboard={avoidKeyboard}
    style={[s.sheet, { backgroundColor: palette.page }]}>{close => <>
        <View style={[s.handle, { backgroundColor: palette.line }]} />
        <View style={s.heading}>
          <Text numberOfLines={2} accessibilityRole="header" style={[d.section, s.center]}>{title}</Text>
          <Pressable disabled={disabled} onPress={() => close()} style={s.close} accessibilityLabel={t('关闭')} accessibilityRole="button">
            <X size={21} color={palette.muted} />
          </Pressable>
        </View>
        <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={s.sheetContent}
          refreshControl={onRefresh ? <RefreshControl tintColor={palette.muted} refreshing={!!refreshing} onRefresh={onRefresh} /> : undefined}>
          {children}
        </ScrollView>
        {footer}
  </>}</BottomSheet>
}

const s = StyleSheet.create({
  link: { minHeight: 44, paddingHorizontal: 6, justifyContent: 'center', alignItems: 'center' },
  linkText: { fontWeight: '500', fontSize: 14, textAlign: 'center' },
  danger: { fontSize: 16, fontWeight: '500' },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.62 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 60, paddingVertical: 8, gap: 6 },
  label: { flex: 1, fontSize: 15, fontWeight: '500' },
  value: { maxWidth: '58%', fontSize: 14, textAlign: 'right' },
  border: { borderTopWidth: 1 },
  badge: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center', marginRight: 4 },
  empty: { alignItems: 'center', paddingVertical: 55, paddingHorizontal: 16, gap: 13 },
  ring: { padding: 10, borderRadius: 56, marginBottom: 6 },
  symbol: { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center' },
  center: { textAlign: 'center' },
  login: { alignSelf: 'stretch', paddingHorizontal: 26, marginTop: 12 },
  brand: { alignItems: 'center', paddingBottom: 14 },
  logo: { width: 135, height: 135, marginVertical: -8 },
  wordmark: { fontSize: 21, fontWeight: '900', color: '#121214', letterSpacing: 1.3, fontStyle: 'italic' },
  sheet: { maxHeight: '88%', backgroundColor: '#f8f8f8', paddingHorizontal: 15, paddingBottom: 16 },
  sheetContent: { gap: 12, paddingVertical: 12 },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: '#d9d9dc', alignSelf: 'center', marginTop: 9 },
  heading: { justifyContent: 'center', minHeight: 54, alignItems: 'center', paddingHorizontal: 44 },
  close: { position: 'absolute', right: -6, alignItems: 'center', justifyContent: 'center', width: 44, height: 44 },
})
