import { useEffect, useState } from 'react'
import { ActivityIndicator, AppState, StyleSheet, Text, View } from 'react-native'
import { formatTime } from '../src/utils/format'
import { useTranslation } from 'react-i18next'
import { VideoView, useVideoPlayer } from 'expo-video'

export default function ScenicRide({ uri, paused }: { uri: string; paused: boolean }) {
  const { t } = useTranslation()
  const player = useVideoPlayer(uri, video => { video.loop = true; video.muted = true; video.timeUpdateEventInterval = 1 })
  const [state, setState] = useState(player.status)
  const [time, setTime] = useState(0)
  useEffect(() => {
    const status = player.addListener('statusChange', event => setState(event.status))
    const tick = player.addListener('timeUpdate', event => setTime(event.currentTime))
    const update = () => {
      if (paused || AppState.currentState !== 'active') player.pause()
      else player.play()
    }
    update()
    const app = AppState.addEventListener('change', update)
    return () => { status.remove(); app.remove(); tick.remove() }
  }, [paused, player])
  const duration = player.duration
  return <View style={StyleSheet.absoluteFill} pointerEvents="none">
    {state === 'error' ? <Text style={styles.message}>{t('暂时无法播放视频。')}</Text>
      : <VideoView style={StyleSheet.absoluteFill} player={player} pointerEvents="none" surfaceType="textureView"
        nativeControls={false} contentFit="cover"/>}
    {state === 'loading' && <ActivityIndicator style={StyleSheet.absoluteFill} color="white"/>}
    {state === 'readyToPlay' && Number.isFinite(duration) && duration > 0 && <View style={styles.track}>
      <Text style={styles.time}>▶  {formatTime(time)}</Text>
      <View style={styles.line}>
        <View style={[styles.played, { width: `${Math.max(0, Math.min(100, time / duration * 100))}%` }]}>
          <View style={styles.dot}/>
        </View>
      </View>
      <Text style={styles.time}>{formatTime(duration)}</Text>
    </View>}
  </View>
}

const styles = StyleSheet.create({
  message: { color: 'white', textAlign: 'center', marginVertical: 'auto' },
  track: { position: 'absolute', bottom: 0, left: 0, right: 0, backgroundColor: '#06112375', flexDirection: 'row',
    paddingHorizontal: '7%', paddingTop: 10, paddingBottom: 15, gap: 16, alignItems: 'center' },
  time: { color: 'white', fontSize: 13, fontVariant: ['tabular-nums'] },
  line: { height: 3, flex: 1, backgroundColor: '#ffffff70' },
  played: { backgroundColor: '#58e4cd', height: 3, justifyContent: 'center' },
  dot: { position: 'absolute', right: -5, width: 10, height: 10, backgroundColor: 'white', borderRadius: 5 },
})
