import { useEffect, type ReactNode } from 'react'
import { BackHandler, Image, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import X from 'lucide-react-native/icons/x'
import { useTranslation } from 'react-i18next'
import { DetailHeader, detailStyles as d } from './DetailUI'

type PageProps = {
  title: string
  children: ReactNode
  onBack: () => void
  nested?: boolean
  disabled?: boolean
  right?: ReactNode
  refreshing?: boolean
  onRefresh?: () => void
}

export function ServicePage({ title, children, onBack, nested, disabled, right, refreshing, onRefresh }: PageProps) {
  useEffect(() => {
    if (!nested && !disabled) return
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!disabled) onBack()
      return true
    })
    return () => handler.remove()
  }, [nested, disabled, onBack])
  return <View style={d.screen}>
    <DetailHeader title={title} onBack={onBack} right={right} disabled={disabled} />
    <ScrollView contentContainerStyle={d.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
      refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} /> : undefined}>
      {children}
    </ScrollView>
  </View>
}

type ActionProps = {
  label: string
  disabled?: boolean
  onPress: () => void
  kind?: 'primary' | 'secondary' | 'destructive' | 'link'
}

export function ServiceButton({ label, onPress, disabled, kind = 'primary' }: ActionProps) {
  const link = kind === 'link'
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={({ pressed }) => [link ? s.link : kind === 'primary' ? d.primary : d.secondary,
      disabled && s.disabled, pressed && s.pressed]}>
    <Text style={link ? s.linkText : kind === 'primary' ? d.primaryText : kind === 'destructive' ? s.danger : d.secondaryText}>
      {label}
    </Text>
  </Pressable>
}

export function ServiceRow({ label, value, icon, onPress, disabled, border }: {
  label: string; value?: string; icon?: ReactNode; onPress?: () => void; disabled?: boolean; border?: boolean
}) {
  const content = <>
    {icon && <View style={s.badge}>{icon}</View>}
    <Text style={s.label}>{label}</Text>
    {!!value && <Text style={s.value}>{value}</Text>}
    {onPress && <ChevronRight color="#999" size={18} strokeWidth={2} />}
  </>
  if (!onPress) return <View style={[s.row, border && s.border]}>{content}</View>
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={({ pressed }) => [s.row, border && s.border, disabled && s.disabled, pressed && s.pressed]}>
    {content}
  </Pressable>
}

export function ServiceState({ icon, title, onLogin, description }: {
  icon: ReactNode; title: string; onLogin?: () => void; description?: string
}) {
  const { t } = useTranslation()
  return <View style={s.empty}>
    <View style={s.ring}><View style={s.symbol}>{icon}</View></View>
    <Text style={[d.section, s.center]}>{title}</Text>
    {!!description && <Text style={[d.muted, s.center]}>{description}</Text>}
    {onLogin && <View style={s.login}><ServiceButton label={t('去登录')} onPress={onLogin} /></View>}
  </View>
}

export function ServiceBrand() {
  return <View style={s.brand}>
    <Image source={require('../native-assets/icon-foreground.png')} style={s.logo} fadeDuration={0} />
    <Text style={s.wordmark}>FITBEST</Text>
  </View>
}

export function ServiceSheet({ title, children, footer, onClose, disabled, refreshing, onRefresh }: {
  title: string; children: ReactNode; footer?: ReactNode; onClose: () => void; disabled?: boolean
  refreshing?: boolean; onRefresh?: () => void
}) {
  const { t } = useTranslation()
  const insets = useSafeAreaInsets()
  return <Modal transparent visible animationType="slide" onRequestClose={() => { if (!disabled) onClose() }}>
    <View style={s.overlay}>
      <View style={[s.sheet, { paddingBottom: Math.max(16, insets.bottom) }]} accessibilityViewIsModal>
        <View style={s.handle} />
        <View style={s.heading}>
          <Text numberOfLines={2} accessibilityRole="header" style={[d.section, s.center]}>{title}</Text>
          <Pressable disabled={disabled} onPress={onClose} style={s.close} accessibilityLabel={t('关闭')} accessibilityRole="button">
            <X size={21} color="#555" />
          </Pressable>
        </View>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={s.sheetContent}
          refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} /> : undefined}>
          {children}
        </ScrollView>
        {footer}
      </View>
    </View>
  </Modal>
}

const s = StyleSheet.create({
  link: { minHeight: 44, paddingHorizontal: 6, justifyContent: 'center', alignItems: 'center' },
  linkText: { color: '#171719', fontWeight: '500', fontSize: 14, textAlign: 'center' },
  danger: { fontSize: 16, color: '#fb2637', fontWeight: '500' },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.62 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 60, paddingVertical: 8, gap: 6 },
  label: { flex: 1, color: '#0c0c0e', fontSize: 15, fontWeight: '500' },
  value: { maxWidth: '58%', color: '#85868a', fontSize: 14, textAlign: 'right' },
  border: { borderTopWidth: 1, borderTopColor: '#ededef' },
  badge: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center', marginRight: 4 },
  empty: { alignItems: 'center', paddingVertical: 55, paddingHorizontal: 16, gap: 13 },
  ring: { padding: 10, borderRadius: 56, backgroundColor: '#fff0f1', marginBottom: 6 },
  symbol: { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  center: { textAlign: 'center' },
  login: { alignSelf: 'stretch', paddingHorizontal: 26, marginTop: 12 },
  brand: { alignItems: 'center', paddingBottom: 14 },
  logo: { width: 135, height: 135, marginVertical: -8 },
  wordmark: { fontSize: 21, fontWeight: '900', color: '#121214', letterSpacing: 1.3, fontStyle: 'italic' },
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#0006' },
  sheet: { maxHeight: '88%', backgroundColor: '#f8f8f8', borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 15 },
  sheetContent: { gap: 12, paddingVertical: 12 },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: '#d9d9dc', alignSelf: 'center', marginTop: 9 },
  heading: { justifyContent: 'center', minHeight: 54, alignItems: 'center', paddingHorizontal: 44 },
  close: { position: 'absolute', right: -6, alignItems: 'center', justifyContent: 'center', width: 44, height: 44 },
})
