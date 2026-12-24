import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import Music from 'lucide-react-native/icons/music'
import Play from 'lucide-react-native/icons/play'
import Settings from 'lucide-react-native/icons/settings'
import SkipBack from 'lucide-react-native/icons/skip-back'
import SkipForward from 'lucide-react-native/icons/skip-forward'
import X from 'lucide-react-native/icons/x'
import { BottomSheet } from './BottomSheet'
import { SportPreview } from './SportPreview'

type Props = { visible: boolean; onClose: () => void }

function Cover({ small = false }: { small?: boolean }) {
  return <View style={[styles.cover, small && styles.smallCover]}>
    <View style={styles.disc}>
      <View style={styles.label}><Music color="#ddd" size={small ? 16 : 22}/></View>
    </View>
  </View>
}

// The reference library has no FitBest counterpart. Keep this sheet presentation-only.
export default function WorkoutMusic({ visible, onClose }: Props) {
  const { t } = useTranslation()
  const [picking, setPicking] = useState(false)
  if (!visible) return null
  return <BottomSheet style={styles.sheet} onClose={onClose}>
    {close => <ScrollView bounces={false} showsVerticalScrollIndicator={false}>
      <View style={styles.player}>
        <View style={styles.handle}/>
        <View style={styles.row}>
          <Cover small/>
          <View style={styles.info}>
            <Text style={styles.title}>{t('音乐')}</Text>
            <Text style={styles.sub}>—</Text>
          </View>
          <Pressable onPress={() => setPicking(true)} accessibilityRole="button" accessibilityLabel={t('设置')} style={styles.icon}>
            <Settings color="#ededee" size={22}/>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={t('关闭')} style={styles.icon} onPress={() => close()}>
            <X color="#ededee" size={24}/>
          </Pressable>
        </View>
        <View style={styles.seek}><View style={styles.rail}><View style={styles.thumb}/></View></View>
        <View style={styles.row}>
          <Text style={styles.time}>00:00</Text>
          <Text style={styles.time}>00:00</Text>
        </View>
        <View style={styles.controls}>
          <Pressable disabled accessibilityRole="button" accessibilityLabel={t('上一首')} style={styles.skip}>
            <SkipBack size={23} fill="white" color="white"/>
          </Pressable>
          <Pressable onPress={() => setPicking(true)} accessibilityRole="button" accessibilityLabel={t('播放')} style={styles.play}>
            <Play style={{ marginLeft: 3 }} size={28} color="#18181a" fill="#18181a"/>
          </Pressable>
          <Pressable disabled accessibilityRole="button" accessibilityLabel={t('下一首')} style={styles.skip}>
            <SkipForward size={23} fill="white" color="white"/>
          </Pressable>
        </View>
      </View>
      <Pressable accessibilityRole="button" onPress={() => setPicking(true)} style={styles.lower}>
        <View style={styles.row}>
          <Text style={styles.title}>{t('播放列表')}</Text>
          <Text style={styles.sub}>{t('选择音乐')}</Text>
        </View>
        <View style={styles.cards} accessible={false}>
          <Cover/><Cover/><Cover/>
        </View>
      </Pressable>
      {picking && <SportPreview title={t('选择音乐')} onBack={() => setPicking(false)}>
        <ScrollView contentContainerStyle={styles.lower}>
          <Pressable accessibilityRole="button" style={styles.local} disabled>
            <Music color="#fb2637" size={23}/>
            <Text style={styles.localLabel}>{t('本地音乐')}</Text>
          </Pressable>
        </ScrollView>
      </SportPreview>}
    </ScrollView>}
  </BottomSheet>
}

const styles = StyleSheet.create({
  sheet: { height: '70%', backgroundColor: '#222225', borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  player: { paddingHorizontal: 20, backgroundColor: '#141416', paddingBottom: 26 },
  handle: { width: 34, height: 4, backgroundColor: '#515155', borderRadius: 2, alignSelf: 'center', marginTop: 10, marginBottom: 21 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  icon: { width: 39, height: 44, alignItems: 'center', justifyContent: 'center' },
  info: { flex: 1, marginLeft: 14, marginRight: 6 },
  title: { fontSize: 18, fontWeight: '700', color: 'white', flexShrink: 1 },
  sub: { marginTop: 6, fontSize: 13, color: '#a8a8ae' },
  smallCover: { width: 74, height: 74 },
  cover: { width: 102, height: 102, backgroundColor: '#38383e', borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  disc: { width: '79%', height: '79%', borderRadius: 48, borderWidth: 3, borderColor: '#ffffff1c', backgroundColor: '#15151bd9', alignItems: 'center', justifyContent: 'center' },
  label: { width: '61%', height: '61%', borderRadius: 32, backgroundColor: '#ffffff23', alignItems: 'center', justifyContent: 'center' },
  seek: { height: 35, justifyContent: 'center', marginTop: 18 },
  rail: { justifyContent: 'center', height: 3, borderRadius: 2, backgroundColor: '#49494d' },
  thumb: { position: 'absolute', left: 0, width: 10, height: 10, borderRadius: 5, backgroundColor: 'white' },
  time: { fontVariant: ['tabular-nums'], color: '#b9b9bf', fontSize: 12 },
  controls: { opacity: 0.6, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 37, marginTop: 10 },
  skip: { alignItems: 'center', justifyContent: 'center', width: 44, height: 44, borderRadius: 22, backgroundColor: '#26262a' },
  play: { alignItems: 'center', justifyContent: 'center', width: 62, height: 62, borderRadius: 31, backgroundColor: 'white' },
  lower: { padding: 20 },
  local: { flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 12, padding: 20, backgroundColor: '#fff' },
  localLabel: { color: '#151719', fontSize: 16, fontWeight: '500' },
  cards: { flexDirection: 'row', overflow: 'hidden', gap: 14, marginTop: 20 },
})
