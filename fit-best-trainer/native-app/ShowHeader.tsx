import { usePalette } from './appTheme'
import type { ReactNode } from 'react'
import { Image, Pressable, StyleSheet, Text, View } from 'react-native'
import Svg, { Circle, Path } from 'react-native-svg'
import { useTranslation } from 'react-i18next'
import { getSessionUser } from '../src/utils/auth'

interface Props {
  title: string
  onProfile: () => void
  onTitle?: () => void
  accessory?: ReactNode
  unread?: boolean
}

export function ShowHeader({ title, onProfile, onTitle, accessory, unread }: Props) {
  const { t } = useTranslation()
  const palette = usePalette()
  const user = getSessionUser()
  const heading = <Text numberOfLines={1} style={[styles.title, { color: palette.text }, !!onTitle && styles.deviceTitle]} accessibilityRole="header">{title}</Text>
  return <View style={styles.header}>
    {onTitle ? <Pressable accessibilityRole="button" accessibilityLabel={t('选择器械') + ' ' + title}
      onPress={onTitle} style={styles.picker} hitSlop={6}>
      <Svg width={20} height={20} viewBox="0 0 20 20">
        <Path d="M6 3.5h13M6 10h13M6 16.5h13M1.5 3.5h.1M1.5 10h.1M1.5 16.5h.1"
          stroke={palette.text} strokeWidth={2} strokeLinecap="round"/>
      </Svg>
      {heading}
    </Pressable> : <View style={styles.picker}>{heading}</View>}
    {accessory}
    <Pressable style={styles.profile} onPress={onProfile} hitSlop={4} accessibilityLabel={t('我的')} accessibilityRole="button">
      {user?.avatar ? <Image source={{ uri: user.avatar }} style={styles.avatar}/> :
        <Svg width={22} height={22} viewBox="0 0 22 22" stroke="#00bdbd" fill="none" strokeWidth={1.7}>
          <Circle cx={11} cy={7} r={4.6} />
          <Path d="M3 16.4C6.2 11 15.8 11 19 16.4Q20.6 19.4 17.5 19.4H4.5Q1.4 19.4 3 16.4Z" />
        </Svg>}
      {unread && <View style={styles.unread}/>}
    </Pressable>
  </View>
}

const styles = StyleSheet.create({
  header: { height: 56, paddingHorizontal: 15, flexDirection: 'row', alignItems: 'center', gap: 14 },
  picker: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 22 },
  title: { fontSize: 24, fontWeight: '900', color: '#121416', flexShrink: 1, includeFontPadding: false },
  deviceTitle: { fontWeight: '700' },
  profile: { width: 39, height: 39, borderRadius: 20, backgroundColor: '#cef6f6', alignItems: 'center', justifyContent: 'center' },
  avatar: { width: 39, height: 39, borderRadius: 20 },
  unread: { position: 'absolute', top: 1, right: 1, backgroundColor: '#fb4039', width: 10, height: 10, borderRadius: 5 },
})
