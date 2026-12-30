import { themedStyles, usePalette } from './appTheme'
import { useEffect, useState } from 'react'
import { ActivityIndicator, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { nativeApplicationVersion } from 'expo-application'
import { useTranslation } from 'react-i18next'
import Svg, { Circle, Path, Rect } from 'react-native-svg'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import { aboutCompany, aboutLanguage, fetchAboutClause, type ClauseBlock, type ClauseTitle } from './aboutClauses'
import { checkForAppUpdate, type AppUpdate } from '../src/platform/appUpdates'
import { DetailHeader, detailStylesFor } from './DetailUI'
import { UpdatePrompt } from './UpdatePrompt'
import ProfileHelp from './ProfileHelp'

const titles = { sync: '数据同步', help: '使用帮助', about: '关于我们' }
export type ServiceName = keyof typeof titles
const guides = ['新手指南', '常见问题'] as const
const about = ['用户协议', '隐私政策', '联系我们'] as const
type Article = typeof guides[number] | ClauseTitle
const providers = ['Strava', 'Fitbit', 'Health Connect'] as const
const logo = require('./art/fitbest-about.png')

function ProviderIcon({ name }: { name: typeof providers[number] }) {
  return <Svg width={36} height={36} viewBox="0 0 36 36" accessible={false}>
    <Rect x={0.5} y={0.5} width={35} height={35} rx={8} fill={name === 'Strava' ? '#fc4c02' : '#fff'}
      stroke={name === 'Strava' ? '#fc4c02' : '#d4d4d4'}/>
    {name === 'Strava' ? <>
      <Path fill="#fff" d="M8 20 16 3l8 17h-5l-3-7-3.1 7z"/>
      <Path fill="#ffb497" d="M16 20h3l2.8 5.8 2.5-5.8h3.8l-6.3 12z"/>
    </> : name === 'Fitbit' ? [1, 3, 5, 7, 5, 3, 1].map((count, row) =>
      Array.from({ length: count }, (_, i) => <Circle key={row + '-' + i}
        cx={18 + (i - (count - 1) / 2) * 3.85} cy={6.6 + row * 3.8}
        r={1.3 + (i - (count - 1) / 2) * 0.19} fill="#00b5b8"/>)) :
      <>
        <Path d="M18 24.5 11.2 18a4.9 4.9 0 0 1 7-7l1.7 1.8" stroke="#092538" strokeWidth={3.2} fill="none"/>
        <Path d="m16.4 14.3 3.2-3.2a5.1 5.1 0 0 1 7.2 7.2l-6.3 6.3a4.8 4.8 0 0 1-6.8-6.8z"
          stroke="#4285ff" strokeWidth={3.4} fill="none"/>
        <Circle cx={22} cy={15.6} r={2} fill="#4285ff"/>
      </>}
  </Svg>
}

function SyncOptions() {
  const palette = usePalette()
  const styles = stylesFor(palette)
  return <View style={styles.card}>
    {providers.map((name, index) => <Pressable key={name} accessibilityRole="switch" accessibilityLabel={name}
      disabled accessibilityState={{ checked: false }} style={[styles.row, index > 0 && styles.divider]}>
      <ProviderIcon name={name}/>
      <Text style={styles.provider}>{name}</Text>
      <View style={styles.track}><View style={styles.knob}/></View>
    </Pressable>)}
  </View>
}

function ClauseDocument({ title, language }: { title: ClauseTitle; language: 0 | 1 }) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const ui = detailStylesFor(palette)
  const { t } = useTranslation()
  const [blocks, setBlocks] = useState<ClauseBlock[] | null>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    let active = true
    const timeout = setTimeout(() => controller.abort(), 12000)
    fetchAboutClause(title, language, controller.signal)
      .then(result => { if (active) setBlocks(result) })
      .catch(() => { if (active) setBlocks(null) })
      .finally(() => clearTimeout(timeout))
    return () => {
      active = false
      clearTimeout(timeout)
      controller.abort()
    }
  }, [title, language, attempt])
  if (!blocks) return <View style={styles.status}>
    {blocks === undefined ? <ActivityIndicator accessibilityLabel={t('加载中…')} color="#fa2637"/> : <>
      <Text accessibilityRole="alert" style={ui.muted}>{t('内容加载失败，请重试。')}</Text>
      <Pressable style={styles.ok} accessibilityRole="button" onPress={() => {
        setBlocks(undefined)
        setAttempt(value => value + 1)
      }}><Text style={ui.primaryText}>{t('重新加载')}</Text></Pressable>
    </>}
  </View>
  return <ScrollView contentContainerStyle={styles.article}>
    {blocks.map((block, i) => 'image' in block
      ? <Image key={i} source={{ uri: block.image }} resizeMode="contain" style={styles.illustration}/>
      : <Text key={i} selectable accessibilityRole={block.heading ? 'header' : undefined}
          style={[styles.copy, block.heading && styles.headline]}>{block.text}</Text>)}
  </ScrollView>
}

function ArticleBody({ article }: { article: Article }) {
  const { i18n } = useTranslation()
  if (article === '新手指南' || article === '常见问题') return <ProfileHelp topic={article}/>
  const language = aboutLanguage(i18n.language)
  return <ClauseDocument key={article + language} title={article} language={language}/>
}

export default function ProfileServices({ page, onClose }: { page: ServiceName; onClose: () => void }) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const ui = detailStylesFor(palette)
  const { t, i18n } = useTranslation()
  const [article, setArticle] = useState<Article>()
  const [contact, setContact] = useState(false)
  const [checking, setChecking] = useState(false)
  const [year] = useState(() => new Date().getFullYear())
  const [message, setMessage] = useState<string>()
  const [update, setUpdate] = useState<AppUpdate>()
  const back = () => article ? setArticle(undefined) : onClose()

  async function check() {
    setChecking(true)
    setMessage(undefined)
    try {
      const latest = await checkForAppUpdate()
      if (latest) setUpdate(latest)
      else setMessage('当前已是最新版本。')
    } catch {
      setMessage('暂时无法检查更新，请稍后重试。')
    } finally {
      setChecking(false)
    }
  }

  function open(item: typeof about[number] | typeof guides[number]) {
    if (item === '联系我们') setContact(true)
    else setArticle(item)
  }

  const title = t(titles[page])
  return <Modal animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={back}>
    <SafeAreaView style={styles.safe}>
      <DetailHeader dark={palette.dark} title={article ? '' : title} onBack={back}/>
      {article ? <ArticleBody article={article}/> :
        <ScrollView style={ui.screen} contentContainerStyle={[styles.content, page === 'help' && styles.help]}>
          {page === 'about' && <>
            <View style={styles.brand}>
              <Image style={styles.logo} source={logo} accessible={false} fadeDuration={0}/>
              <Text style={styles.name} accessibilityRole="header">FitBest</Text>
            </View>
            <View style={[styles.card, styles.companyCard]}>
              <View style={styles.row}>
                <Text style={styles.field}>{t('公司')}</Text>
                <Text selectable style={styles.company}>{aboutCompany(i18n.language)}</Text>
              </View>
              <Pressable accessibilityRole="button" disabled={checking} onPress={check}
                style={({ pressed }) => [styles.row, styles.divider, pressed && styles.pressed]}>
                <Text style={styles.field}>{t('版本号')}</Text>
                <Text style={styles.version}>{nativeApplicationVersion ? 'V' + nativeApplicationVersion : '—'}</Text>
                <Text style={styles.updateLabel}>{t(checking ? '正在检查更新…' : '检查更新')}</Text>
                <ChevronRight size={18} color={palette.muted}/>
              </Pressable>
              {message && <Text accessibilityRole="alert" style={styles.message}>{t(message)}</Text>}
            </View>
          </>}
          {page === 'sync' ? <SyncOptions/> : <View style={styles.card}>
            {(page === 'help' ? guides : about).map((item, index) => <Pressable key={item}
              accessibilityRole="button" onPress={() => open(item)}
              style={({ pressed }) => [styles.row, index > 0 && styles.divider, pressed && styles.pressed]}>
              <Text style={styles.label}>{t(item)}</Text>
              <ChevronRight size={18} color={palette.muted}/>
            </Pressable>)}
          </View>}
          {page === 'about' && <Text style={styles.copyright}>{t('版权所有 {{year}} FitBest', { year })}</Text>}
        </ScrollView>}
      {contact && <Notice title={t('联系我们')} message={t('可通过 FitBest 官网联系支持。')} onClose={() => setContact(false)}/>}
      {update && <UpdatePrompt update={update} onClose={() => setUpdate(undefined)}/>}
    </SafeAreaView>
  </Modal>
}

function Notice({ title, message, onClose }: { title: string; message: string; onClose: () => void }) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const ui = detailStylesFor(palette)
  const { t } = useTranslation()
  return <Modal transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
    <View style={styles.shade}>
      <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel={t('关闭')} onPress={onClose}/>
      <View style={styles.dialog}>
        <Text accessibilityRole="header" style={ui.section}>{title}</Text>
        <Text style={styles.dialogBody}>{message}</Text>
        <Pressable style={styles.ok} accessibilityRole="button" onPress={onClose}><Text style={ui.primaryText}>{t('知道了')}</Text></Pressable>
      </View>
    </View>
  </Modal>
}

const stylesFor = themedStyles(palette => StyleSheet.create({
  safe: { flex: 1, backgroundColor: palette.card },
  content: { flexGrow: 1, padding: 15 },
  help: { paddingTop: 20 },
  card: { backgroundColor: palette.card, paddingHorizontal: 14, borderRadius: 13 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 60, paddingVertical: 10 },
  pressed: { opacity: 0.55 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: palette.line },
  label: { flex: 1, color: palette.text, fontSize: 14, fontWeight: '500' },
  provider: { flex: 1, fontSize: 15, color: palette.text, fontWeight: '500' },
  track: { backgroundColor: palette.subtle, width: 51, height: 31, borderRadius: 16, padding: 2, marginRight: 4 },
  knob: { width: 27, height: 27, borderRadius: 14, backgroundColor: '#fff', elevation: 2, boxShadow: '0 1px 4px #0002' },
  brand: { alignItems: 'center', marginVertical: 48, gap: 15 },
  logo: { width: 76, height: 76 },
  name: { fontSize: 21, fontWeight: '700', color: palette.text },
  companyCard: { marginBottom: 14 },
  field: { color: palette.text, fontSize: 14, fontWeight: '500', maxWidth: '38%' },
  company: { flex: 1, textAlign: 'right', lineHeight: 21, color: palette.muted, fontSize: 14 },
  version: { fontSize: 14, color: palette.muted },
  updateLabel: { flex: 1, color: palette.muted, textAlign: 'right', fontSize: 14 },
  status: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 },
  article: { paddingHorizontal: 20, paddingTop: 14, paddingBottom: 44, gap: 12 },
  headline: { fontSize: 19, fontWeight: '700', color: palette.text, marginTop: 6 },
  copy: { fontSize: 16, color: palette.text, lineHeight: 26 },
  illustration: { width: '100%', maxWidth: 432, alignSelf: 'center', aspectRatio: 432 / 220 },
  message: { ...detailStylesFor(palette).muted, textAlign: 'right', paddingBottom: 12 },
  copyright: { marginTop: 'auto', paddingTop: 42, marginBottom: 62, textAlign: 'center', fontSize: 12, color: palette.text },
  shade: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0005', padding: 34 },
  dialog: { width: '100%', maxWidth: 350, paddingHorizontal: 20, paddingVertical: 22, borderRadius: 12, gap: 18, backgroundColor: palette.card, alignItems: 'center' },
  dialogBody: { fontSize: 16, color: palette.text, lineHeight: 24, textAlign: 'center' },
  ok: { backgroundColor: '#f82739', minWidth: 135, minHeight: 46, paddingHorizontal: 20, borderRadius: 25, justifyContent: 'center' },
}))
