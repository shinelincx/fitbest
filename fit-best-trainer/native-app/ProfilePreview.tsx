import { themedStyles, usePalette } from './appTheme'
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import ArrowLeft from 'lucide-react-native/icons/arrow-left'
import { DetailHeader, detailStylesFor } from './DetailUI'
import ProfileIdentity from './ProfileIdentity'
import ProfileAwards from './ProfileAwards'
import ProfileFeedback from './ProfileFeedback'
import ProfileRanking from './ProfileRanking'
import ProfileReport from './ProfileReport'
import ProfileServices, { type ServiceName } from './ProfileServices'
import type { useSportOverview } from './useSportOverview'

const titles = {
  identity: '个人资料', awards: '勋章',
}
export type ProfilePage = keyof typeof titles | 'ranking' | 'report' | 'feedback' | ServiceName
type Overview = ReturnType<typeof useSportOverview>

export default function ProfilePreview({ page, overview, days, onClose }: {
  page: ProfilePage; overview: Overview; days: number; onClose: () => void
}) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const ui = detailStylesFor(palette)
  const { t } = useTranslation()
  if (page === 'report') return <ProfileReport overview={overview} onClose={onClose}/>
  if (page === 'feedback') return <ProfileFeedback onClose={onClose}/>
  if (page === 'ranking') return <Modal animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
    <SafeAreaView style={ui.screen}><ProfileRanking onClose={onClose}/></SafeAreaView>
  </Modal>
  if (page !== 'identity' && page !== 'awards') return <ProfileServices page={page} onClose={onClose}/>
  const title = t(titles[page])
  return <Modal visible animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
    <SafeAreaView style={[ui.screen, page === 'identity' && styles.identity]}>
      {page === 'awards' ? <View style={styles.bar}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('返回')} onPress={onClose} style={styles.back}>
          <ArrowLeft size={25} color={palette.text}/>
        </Pressable>
        <Text style={styles.heading} accessibilityRole="header">{title}</Text>
      </View> : <DetailHeader dark={palette.dark} title={title} onBack={onClose}/>}
      <ScrollView style={ui.screen} contentContainerStyle={page === 'identity' ? styles.identityContent : ui.content}
        showsVerticalScrollIndicator={false}>
        {page === 'identity' && <ProfileIdentity/>}
        {page === 'awards' && overview.failed &&
          <Text style={ui.muted}>{t('部分训练记录加载失败，已显示此设备可用的记录。')}</Text>}
        {page === 'awards' && <>
          {overview.loading ? <Text style={styles.caption}>{t('正在加载…')}</Text>
            : <ProfileAwards days={days} count={overview.counted.length} sessions={overview.counted}/>}
        </>}
      </ScrollView>
    </SafeAreaView>
  </Modal>
}

const stylesFor = themedStyles(palette => StyleSheet.create({
  identity: { backgroundColor: palette.card },
  identityContent: { paddingHorizontal: 15, paddingTop: 68, paddingBottom: 32 },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 5, paddingRight: 14, height: 56 },
  back: { width: 44, height: 48, alignItems: 'center', justifyContent: 'center' },
  heading: { color: palette.text, fontSize: 17, fontWeight: '600', flexShrink: 1 },
  caption: { ...detailStylesFor(palette).muted, textAlign: 'center', paddingHorizontal: 8 },
}))
