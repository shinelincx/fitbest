import { useState } from 'react'
import { Image, Modal, Pressable, ScrollView, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import ArrowLeft from 'lucide-react-native/icons/arrow-left'
import Camera from 'lucide-react-native/icons/camera'
import Flashlight from 'lucide-react-native/icons/flashlight'
import Images from 'lucide-react-native/icons/images'
import UserRound from 'lucide-react-native/icons/user-round'
import { getSessionUser, isCloudAuthed } from '../src/utils/auth'
import { DetailHeader, detailStyles as ui } from './DetailUI'
import { ServiceRow, ServiceSheet } from './ServiceUI'
import ProfileAwards from './ProfileAwards'
import { SheetOption } from './RecordChart'
import ProfileFeedback from './ProfileFeedback'
import ProfileRanking from './ProfileRanking'
import ProfileReport from './ProfileReport'
import ProfileServices, { type ServiceName } from './ProfileServices'
import type { useSportOverview } from './useSportOverview'

const titles = {
  identity: '个人资料', scan: '扫码', awards: '勋章',
}
export type ProfilePage = keyof typeof titles | 'ranking' | 'report' | 'feedback' | ServiceName
type Overview = ReturnType<typeof useSportOverview>

export default function ProfilePreview({ page, overview, days, onClose }: {
  page: ProfilePage; overview: Overview; days: number; onClose: () => void
}) {
  const { t } = useTranslation()
  if (page === 'report') return <ProfileReport overview={overview} onClose={onClose}/>
  if (page === 'feedback') return <ProfileFeedback onClose={onClose}/>
  if (page === 'ranking') return <Modal animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
    <SafeAreaView style={ui.screen}><ProfileRanking onClose={onClose}/></SafeAreaView>
  </Modal>
  if (page !== 'identity' && page !== 'scan' && page !== 'awards') return <ProfileServices page={page} onClose={onClose}/>
  const title = t(titles[page])
  return <Modal visible animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
    <SafeAreaView style={[ui.screen, page === 'scan' && styles.dark]}>
      {page === 'scan' ? <ScanPreview onClose={onClose}/> : <>
        {page === 'awards' ? <View style={styles.bar}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('返回')} onPress={onClose} style={styles.back}>
            <ArrowLeft size={25} color="#111"/>
          </Pressable>
          <Text style={styles.heading} accessibilityRole="header">{title}</Text>
        </View> : <DetailHeader surface="page" title={title} onBack={onClose}/>}
        <ScrollView contentContainerStyle={ui.content} showsVerticalScrollIndicator={false}>
          {page === 'identity' && isCloudAuthed() && <IdentityPreview/>}
          {page === 'awards' && overview.failed &&
            <Text style={ui.muted}>{t('部分训练记录加载失败，已显示此设备可用的记录。')}</Text>}
          {page === 'awards' && <>
            {overview.loading ? <Text style={styles.caption}>{t('正在加载…')}</Text>
              : <ProfileAwards days={days} count={overview.counted.length} sessions={overview.counted}/>}
          </>}
        </ScrollView>
      </>}
    </SafeAreaView>
  </Modal>
}

function IdentityPreview() {
  const { t } = useTranslation()
  const user = getSessionUser()
  const [field, setField] = useState<string>()
  const [values, setValues] = useState<Record<string, string>>(() => ({
    昵称: user?.nickname ?? '', 性别: user?.gender ? { male: '男', female: '女', other: '其他' }[user.gender] : '',
    生日: user?.birthDate ?? '', 身高: String(user?.heightCm ?? ''), 体重: String(user?.weightKg ?? ''),
  }))
  const units: Record<string, string> = { 身高: ' cm', 体重: ' kg' }
  function change(name: string, text: string) {
    setValues(current => ({ ...current, [name]: text }))
  }
  return <>
    <Pressable accessibilityLabel={t('头像')} accessibilityRole="button" style={styles.photo} onPress={() => setField('头像')}>
      {user?.avatar ? <Image source={{uri: user.avatar}} style={styles.photo}/> : <UserRound color="#22b4b3" size={48}/>}
      <View style={styles.camera}><Camera size={15} color="#fff"/></View>
    </Pressable>
    <View style={styles.card}>
      {Object.entries(values).map(([label, value], i) => <ServiceRow key={label} border={i > 0} label={t(label)}
        value={!value ? '—' : label === '性别' ? t(value) : value + (units[label] ?? '')}
        onPress={() => setField(label)}/>)}
    </View>
    {field && <ServiceSheet title={t(field)} onClose={() => setField(undefined)}>
      <View style={styles.card}>
        {field === '头像' ? ['拍照', '相册'].map(key =>
          <SheetOption label={t(key)} key={key}/>)
          : field === '性别' ? ['男', '女', '其他'].map(key =>
            <SheetOption label={t(key)} key={key} checked={values[field] === key} onPress={() => change(field, key)}/>)
          : <TextInput style={styles.input} accessibilityLabel={t(field)} value={values[field]} maxLength={field === '昵称' ? 20 : 10}
            onChangeText={value => change(field, value)} placeholder={field === '生日' ? 'YYYY-MM-DD' : t(field)}
            keyboardType={units[field] ? 'decimal-pad' : 'default'} onSubmitEditing={() => setField(undefined)}/>}
      </View>
    </ServiceSheet>}
  </>
}

function ScanPreview({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const [light, setLight] = useState(false)
  return <>
    <StatusBar barStyle="light-content"/>
    <View style={styles.bar}>
      <Pressable onPress={onClose} style={styles.back} accessibilityRole="button" accessibilityLabel={t('返回')}>
        <ArrowLeft size={26} color="white"/>
      </Pressable>
      <Text style={styles.white} accessibilityRole="header">{t('扫码')}</Text>
      <Pressable disabled style={styles.back} accessibilityRole="button" accessibilityLabel={t('相册')}>
        <Images size={23} color="white"/>
      </Pressable>
    </View>
    <ScrollView contentContainerStyle={styles.scan}>
      <View style={[styles.frame, light && styles.lit]}>
        {[0, 1, 2, 3].map(i => <View key={i} style={[styles.corner, {
          top: i >= 2 ? undefined : -2, bottom: i >= 2 ? -2 : undefined,
          left: i === 0 || i === 3 ? -2 : undefined, right: i === 1 || i === 2 ? -2 : undefined,
          transform: [{ rotate: (['0deg', '90deg', '180deg', '270deg'] as const)[i] }],
        }]}/>)}
        <View style={styles.beam}/>
      </View>
      <Pressable accessibilityRole="switch" accessibilityState={{ checked: light }}
        accessibilityLabel={t('手电筒')} style={styles.light} onPress={() => setLight(!light)}>
        <Flashlight size={23} color={light ? '#ffca42' : 'white'}/>
        <Text style={styles.hint}>{t('手电筒')}</Text>
      </Pressable>
    </ScrollView>
  </>
}

const styles = StyleSheet.create({
  dark: { backgroundColor: '#15161a' },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 5, paddingRight: 14, height: 56 },
  back: { width: 44, height: 48, alignItems: 'center', justifyContent: 'center' },
  heading: { color: '#101113', fontSize: 17, fontWeight: '600', flexShrink: 1 },
  caption: { ...ui.muted, textAlign: 'center', paddingHorizontal: 8 },
  card: { backgroundColor: '#fff', borderRadius: 12, paddingHorizontal: 15 },
  photo: { alignSelf: 'center', width: 88, height: 88, borderRadius: 44, backgroundColor: '#cef6f7', justifyContent: 'center', alignItems: 'center', marginVertical: 14 },
  camera: { position: 'absolute', right: -1, bottom: 0, width: 28, height: 28, borderRadius: 14, borderWidth: 2,
    borderColor: 'white', alignItems: 'center', justifyContent: 'center', backgroundColor: '#fb2637' },
  input: { height: 58, color: '#151619', fontSize: 17, paddingHorizontal: 5 },
  white: { color: '#fff', fontWeight: '600', fontSize: 18 },
  hint: { color: '#eee', fontSize: 14, textAlign: 'center', lineHeight: 22 },
  scan: { flexGrow: 1, justifyContent: 'center', padding: 20, alignItems: 'center', gap: 28 },
  frame: { width: '76%', maxWidth: 330, aspectRatio: 1, justifyContent: 'center', backgroundColor: '#202127', borderWidth: 1, borderColor: '#494950' },
  corner: { width: 23, height: 23, borderLeftWidth: 4, borderTopWidth: 4, borderColor: '#fff', position: 'absolute' },
  beam: { height: 1.5, backgroundColor: '#fb2637', marginHorizontal: 6 },
  lit: { backgroundColor: '#383938' },
  light: { alignItems: 'center', justifyContent: 'center', gap: 8, padding: 12 },
})
