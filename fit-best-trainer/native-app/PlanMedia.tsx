import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import Still from 'lucide-react-native/icons/image'
import Play from 'lucide-react-native/icons/play'
import { AppState, Image, Pressable, StyleSheet, Text, View } from 'react-native'
import { VideoView, useVideoPlayer } from 'expo-video'
import { getHttpsApiOrigin } from '../src/api/client'
import { exerciseMedia, type Schedule } from './planModel'

function Clip({ uri }: { uri: string }) {
  const { t } = useTranslation()
  const player = useVideoPlayer({ uri, useCaching: true }, video => {
    video.keepScreenOnWhilePlaying = false
    video.muted = true
    video.loop = true
    video.play()
  })
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const status = player.addListener('statusChange', event => setFailed(event.status === 'error'))
    const app = AppState.addEventListener('change', current => { if (current !== 'active') player.pause() })
    return () => { status.remove(); app.remove() }
  }, [player])
  if (failed || player.status === 'error') return <Text style={styles.muted}>{t('动作演示加载失败，可返回静态图后重试。')}</Text>
  return <VideoView player={player} nativeControls contentFit="contain" style={styles.media} />
}

export default function PlanMedia({ id, name, state }: { id: string; name: string; state: Schedule }) {
  const { t } = useTranslation()
  const urls = exerciseMedia(id, state, getHttpsApiOrigin())
  const [playing, setPlaying] = useState(false)
  const [failed, setFailed] = useState(false)
  if (!urls) return null
  return <View style={styles.box}>
    <View style={styles.stage}>
      {playing ? <Clip uri={urls.clip} /> : failed ? <Text style={styles.muted}>{t('动作图暂时无法加载。')}</Text> :
        <Image accessibilityLabel={name + t('示意图')} style={styles.media} source={{ uri: urls.still }} resizeMode="contain"
          onError={() => setFailed(true)} />}
    </View>
    <View style={styles.row}>
      <Text style={styles.license}>© Aliaksandr Makatserchyk · Gym visual</Text>
      <Pressable style={styles.button} accessibilityRole="button" onPress={() => { setPlaying(!playing); setFailed(false) }}>
        {playing ? <Still size={17} color="#fb2637" /> : <Play size={16} color="#fb2637" fill="#fb2637" />}
        <Text style={styles.action}>{t(playing ? '返回静态图' : '播放动作演示')}</Text>
      </Pressable>
    </View>
  </View>
}

const styles = StyleSheet.create({
  box: { backgroundColor: '#fff', borderRadius: 14, overflow: 'hidden' },
  stage: { width: '100%', aspectRatio: 1.25, maxHeight: 310, alignItems: 'center', justifyContent: 'center' },
  media: { width: '100%', height: '100%' },
  row: { flexDirection: 'row', paddingHorizontal: 12, gap: 10, justifyContent: 'space-between', alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#eee', paddingVertical: 5 },
  button: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 44, maxWidth: '55%' },
  action: { color: '#f62537', fontSize: 14, fontWeight: '600', flexShrink: 1 },
  muted: { fontSize: 13, lineHeight: 21, color: '#737579', padding: 16 },
  license: { flex: 1, color: '#888', fontSize: 11, lineHeight: 15 },
})
