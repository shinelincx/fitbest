import { themedStyles, usePalette } from './appTheme'
import { useState } from 'react'
import {
  Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import Plus from 'lucide-react-native/icons/plus'
import { DetailHeader, detailStylesFor } from './DetailUI'

const topics = [
  { title: '设备连接问题', description: '蓝牙配对或连接问题', path: 'M4 7 18.5 16 11 21V3L18.5 8 4 17' },
  { title: '账户问题', description: '账号登录或个人资料问题',
    path: 'M16 6.5a4.5 4.5 0 1 1-9 0 4.5 4.5 0 1 1 9 0ZM3 21v-2a7.5 7.5 0 0 1 10.5-6.8M22 16a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0Zm-6 2.5L14 21' },
  { title: '设备日志捕获', description: '生成诊断报告', path: 'm7 7-5 5 5 4.5M17 7l5 5-5 4.5M13 5l-2 14' },
  { title: '其他', description: '其他',
    path: 'M4 4h7v7H4zM21 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0ZM4 14h7v7H4zM14 14h7v7h-7z' },
] as const

type Page = '我的反馈' | Exclude<typeof topics[number]['title'], '设备日志捕获'>

function Categories({ onBack, open }: { onBack: () => void; open: (page: Page) => void }) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  return <>
    <DetailHeader dark={palette.dark} surface="page" title="" onBack={onBack} right={
      <Pressable accessibilityRole="button" accessibilityLabel={t('我的反馈')} onPress={() => open('我的反馈')}
        hitSlop={6} style={styles.history}>
        <Svg width={23} height={23} viewBox="0 0 24 24" fill="none" stroke={palette.text} strokeWidth={1.7}>
          <Rect x={4} y={2.5} width={16} height={19} rx={1}/>
          <Path d="M8 10h8M8 14h8" strokeLinecap="round"/>
        </Svg>
      </Pressable>}/>
    <ScrollView contentContainerStyle={styles.categories} showsVerticalScrollIndicator={false}>
      <Text accessibilityRole="header" style={styles.heading}>{t('您的反馈类型')}</Text>
      <Text style={[styles.subtitle, styles.intro]}>{t('请选择您的反馈类型')}</Text>
      {topics.map(({ title, description, path }) => <Pressable key={title} accessibilityRole="button"
        disabled={title === '设备日志捕获'} onPress={title === '设备日志捕获' ? undefined : () => open(title)}
        style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
        <View style={styles.icon}>
          <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
            <Path d={path} stroke={palette.text} strokeWidth={title === '其他' ? 1.6 : 2.1} strokeLinejoin="round" strokeLinecap="round"/>
          </Svg>
        </View>
        <View style={styles.flex}>
          <Text style={styles.topic}>{t(title)}</Text>
          <Text style={styles.hint}>{t(description)}</Text>
        </View>
      </Pressable>)}
    </ScrollView>
  </>
}

function History() {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  return <View style={styles.empty}>
    <Svg accessible={false} width={80} height={76} viewBox="0 0 80 76">
      <Defs>
        <LinearGradient id="feedbackSheet" x1="0%" y1="0%" x2="0%" y2="100%">
          <Stop offset="0%" stopColor="#e5e5e5"/><Stop offset="100%" stopColor="#d3d3d3"/>
        </LinearGradient>
      </Defs>
      <Rect x={4} y={13} width={52} height={60} rx={4} fill="#efefef"/>
      <Rect x={11} y={3} width={54} height={62} rx={4} fill="url(#feedbackSheet)"/>
      <Path d="M23 19H55M23 30H55M23 41H39" stroke="#f8f8f8" strokeWidth={4}/>
      <Path d="M45 54Q46 48 49 45L73 23 79 30 56 51Q52 55 45 54Z" fill="#e5e5e5"/>
    </Svg>
    <Text style={styles.subtitle}>{t('暂无数据')}</Text>
  </View>
}

function FeedbackForm() {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  return <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      showsVerticalScrollIndicator={false} contentContainerStyle={styles.form}>
      <TextInput keyboardAppearance={palette.dark ? 'dark' : 'light'} multiline textAlignVertical="top" style={styles.description}
        accessibilityLabel={t('描述一下你遇到的问题')} placeholder={t('描述一下你遇到的问题')} placeholderTextColor={palette.muted}/>
      <Text style={styles.label}>{t('上传截图')}</Text>
      <Text style={styles.hint}>{t('上传截图有助于我们定位问题')}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={t('上传截图')} disabled style={styles.upload}>
        <Plus size={40} color={palette.muted} strokeWidth={2.1}/>
      </Pressable>
      <Text style={styles.label}>{t('联系方式')}</Text>
      <Text style={styles.hint}>{t('输入邮箱地址以便我们能够与您联系')}</Text>
      <TextInput keyboardAppearance={palette.dark ? 'dark' : 'light'} style={styles.email} placeholder={t('邮箱账号')} placeholderTextColor={palette.muted}
        accessibilityLabel={t('邮箱账号')} keyboardType="email-address" returnKeyType="done"
        autoCapitalize="none" autoCorrect={false}/>
    </ScrollView>
    <View style={styles.footer}>
      <Pressable accessibilityRole="button" disabled style={styles.submit}>
        <Text style={styles.submitText}>{t('提交')}</Text>
      </Pressable>
    </View>
  </KeyboardAvoidingView>
}

export default function ProfileFeedback({ onClose }: { onClose: () => void }) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const ui = detailStylesFor(palette)
  const { t } = useTranslation()
  const [page, setPage] = useState<Page>()
  function back() {
    Keyboard.dismiss()
    if (page) setPage(undefined)
    else onClose()
  }
  return <Modal statusBarTranslucent navigationBarTranslucent animationType="slide" onRequestClose={back}>
    <SafeAreaView style={[ui.screen, !!page && styles.white]}>
      {page ? <>
        <DetailHeader dark={palette.dark} title={t(page)} onBack={back}/>
        {page === '我的反馈' ? <History/> : <FeedbackForm/>}
      </> : <Categories open={setPage} onBack={back}/>}
    </SafeAreaView>
  </Modal>
}

const stylesFor = themedStyles(palette => StyleSheet.create({
  flex: { flex: 1 },
  white: { backgroundColor: palette.card },
  history: { width: 32, height: 44, alignItems: 'center', justifyContent: 'center' },
  categories: { paddingTop: 20, paddingHorizontal: 23, paddingBottom: 24 },
  heading: { fontSize: 22, lineHeight: 31, fontWeight: '900', textAlign: 'center', color: palette.text },
  subtitle: { fontSize: 14, lineHeight: 21, color: palette.muted, textAlign: 'center', marginTop: 14 },
  intro: { marginBottom: 15 },
  card: { marginTop: 15, paddingHorizontal: 15, paddingVertical: 14, minHeight: 86, gap: 10,
    flexDirection: 'row', alignItems: 'center', borderRadius: 10, backgroundColor: palette.card },
  icon: { width: 38, height: 38, backgroundColor: palette.page, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  topic: { fontWeight: '800', fontSize: 16, lineHeight: 22, color: palette.text },
  hint: { fontSize: 12, lineHeight: 17, color: palette.muted },
  pressed: { opacity: 0.65 },
  empty: { flex: 1, backgroundColor: palette.page, alignItems: 'center', justifyContent: 'center', gap: 7 },
  form: { paddingTop: 13, paddingHorizontal: 15, paddingBottom: 25 },
  description: { backgroundColor: palette.subtle, paddingHorizontal: 15, paddingTop: 22, paddingBottom: 14, height: 236,
    fontSize: 14, lineHeight: 22, color: palette.text, borderRadius: 10 },
  label: { fontSize: 16, lineHeight: 23, fontWeight: '500', color: palette.text, marginTop: 26, marginBottom: 13 },
  upload: { width: 84, height: 70, borderRadius: 10, borderColor: palette.line, borderWidth: 1, alignItems: 'center',
    justifyContent: 'center', marginLeft: 5, marginTop: 25 },
  email: { marginTop: 15, backgroundColor: palette.subtle, borderRadius: 10, minHeight: 56, paddingHorizontal: 18,
    fontSize: 16, color: palette.text },
  footer: { backgroundColor: palette.card, paddingHorizontal: 21, paddingTop: 20, paddingBottom: 16,
    boxShadow: '0px -5px 16px rgba(0,0,0,0.05)' },
  submit: { minHeight: 77, backgroundColor: '#f62839', borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  submitText: { color: '#fff', fontSize: 16, fontWeight: '500' },
}))
