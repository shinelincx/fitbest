import { Image, Pressable, StatusBar, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import { useTranslation } from 'react-i18next'
import LoginMotion from './LoginMotion'

export type AccountEntry = 'register' | 'login'

export default function LoginWelcome({ onSelect }: {
  onSelect: (entry: AccountEntry) => void
}) {
  const { t } = useTranslation()
  const { width, height } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const compact = height - insets.top - insets.bottom < 500
  const landscape = width > height
  const bottom = compact ? insets.bottom + 10 : Math.max(Math.min(62, height * .27 - 158), insets.bottom + 18)
  const mark = compact ? 48 : Math.min(86, height * .104)
  return <View style={styles.page}>
    <StatusBar barStyle="light-content"/>
    <LoginMotion width={width} height={height}/>
    <Svg width="100%" height="100%" style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <LinearGradient id="shade" x1="0%" y1="0%" x2="0%" y2="100%">
          <Stop offset="70%" stopColor="#08080d" stopOpacity={0}/>
          <Stop offset="100%" stopColor="#08080d" stopOpacity={.45}/>
        </LinearGradient>
      </Defs>
      <Rect width="100%" height="100%" fill="url(#shade)"/>
    </Svg>
    <View style={[styles.brand, { top: Math.max(insets.top, height * (landscape ? .31 : .23) - (mark + (compact ? 27 : 38)) / 2) },
      landscape && styles.landscape]} accessible accessibilityLabel="FitBest">
      <View style={[styles.mark, { width: mark, height: mark }]}>
        <Image source={require('../native-assets/icon-foreground.png')} style={styles.logo} fadeDuration={0}/>
      </View>
      <Text style={[styles.name, compact && styles.small]} allowFontScaling={false}>FITBEST</Text>
    </View>
    <View style={[styles.actions, { bottom, paddingHorizontal: Math.max(36, insets.left, insets.right) },
      landscape && styles.landscapeActions]}>
      {(['register', 'login'] as const).map(entry =>
        <Pressable key={entry} accessibilityRole="button" onPress={() => onSelect(entry)}
          style={({ pressed }) => [styles.action, entry === 'register' ? styles.filled : styles.outline,
            compact && styles.short, pressed && styles.pressed]}>
          <Text style={styles.label}>{t(entry === 'register' ? '账号注册' : '登录')}</Text>
        </Pressable>)}
    </View>
  </View>
}

export function WechatMark() {
  const color = '#12ae51'
  return <Svg width={27} height={27} viewBox="0 0 30 30" accessible={false}>
    <Path fillRule="evenodd" fill={color} d="M12 3C5.9 3 1 7 1 12c0 2.9 1.6 5.4 4 7l-1 3.5 4.1-2.1c.7.2 1.5.4 2.3.4-.3-.7-.4-1.5-.4-2.3 0-5.3 4.8-9.3 10.6-9.3l1.8.1C21 5.6 16.9 3 12 3ZM7 10a1.5 1.5 0 1 1 3 0 1.5 1.5 0 1 1-3 0Zm7.4 0a1.5 1.5 0 1 1 3 0 1.5 1.5 0 1 1-3 0Z"/>
    <Path fillRule="evenodd" fill={color} d="M20.3 10.5c-5.1 0-9.1 3.4-9.1 7.6s4 7.6 9.1 7.6c1.1 0 2.2-.1 3.1-.5l3.5 1.8-.9-3a7.1 7.1 0 0 0 3.4-5.9c0-4.2-4-7.6-9.1-7.6Zm-4.4 5.6a1.3 1.3 0 1 1 2.6 0 1.3 1.3 0 1 1-2.6 0Zm6.3 0a1.3 1.3 0 1 1 2.6 0 1.3 1.3 0 1 1-2.6 0Z"/>
  </Svg>
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#0b0b14', overflow: 'hidden' },
  brand: { position: 'absolute', left: 0, right: 0, alignItems: 'center', gap: 10 },
  landscape: { right: '48%' },
  landscapeActions: { alignSelf: 'flex-start', width: '52%' },
  mark: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  // Same transparent padding and scale as the native launch mark.
  logo: { width: '280%', height: '280%', flexShrink: 0 },
  name: { color: '#fff', fontSize: 23, fontWeight: '900', fontStyle: 'italic', letterSpacing: 1.3, includeFontPadding: false },
  small: { fontSize: 17 },
  actions: { position: 'absolute', width: '100%', alignSelf: 'center', maxWidth: 540, gap: 15 },
  action: { minHeight: 60, borderRadius: 11, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12 },
  short: { minHeight: 46 },
  filled: { backgroundColor: '#f62839' },
  outline: { borderColor: '#fff', borderWidth: 1, backgroundColor: '#09080c29' },
  pressed: { opacity: .8 },
  label: { color: '#fff', fontSize: 18, fontWeight: '700', textAlign: 'center' },
})
