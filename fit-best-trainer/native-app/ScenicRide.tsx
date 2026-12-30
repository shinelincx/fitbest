import { useEffect, useState } from 'react'
import { ActivityIndicator, AppState, StyleSheet, Text, View } from 'react-native'
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import { useTranslation } from 'react-i18next'
import { VideoView, useVideoPlayer } from 'expo-video'

export default function ScenicRide({ uri, paused }: { uri: string; paused: boolean }) {
  const { t } = useTranslation()
  const player = useVideoPlayer(uri, video => {
    // WorkoutConsole owns the screen lock throughout the ride.
    video.keepScreenOnWhilePlaying = false
    video.audioMixingMode = 'mixWithOthers'
    video.loop = true
    video.muted = true
    video.timeUpdateEventInterval = .5
  })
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
    <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
      <Defs>
        <LinearGradient id="edges" x1="0%" y1="0%" x2="0%" y2="100%">
          <Stop offset="0%" stopColor="#07182c" stopOpacity={.55}/>
          <Stop offset="28%" stopColor="#07182c" stopOpacity={0}/>
          <Stop offset="81%" stopColor="#07182c" stopOpacity={0}/>
          <Stop offset="100%" stopColor="#07182c" stopOpacity={.38}/>
        </LinearGradient>
      </Defs>
      <Rect width="100%" height="100%" fill="url(#edges)"/>
    </Svg>
    {state === 'loading' && <ActivityIndicator style={StyleSheet.absoluteFill} color="white"/>}
    {state === 'readyToPlay' && Number.isFinite(duration) && duration > 0 && <View style={styles.track}>
      <View style={[styles.played, { width: `${Math.max(0, Math.min(100, time / duration * 100))}%` }]}>
        <View style={styles.marker}>
          <Svg width={16} height={16} viewBox="0 0 24 24">
            <Path d="M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2Z"
              fill="none" stroke="#ff932c" strokeWidth={2} strokeLinejoin="round"/>
          </Svg>
        </View>
      </View>
    </View>}
  </View>
}

const styles = StyleSheet.create({
  message: { color: 'white', textAlign: 'center', marginVertical: 'auto' },
  track: { position: 'absolute', bottom: '7%', left: '3%', right: '3%', height: 2, backgroundColor: '#ffffffa8' },
  played: { backgroundColor: '#57baff', height: 2, justifyContent: 'center' },
  marker: { position: 'absolute', right: -13, width: 26, height: 26, borderRadius: 13, alignItems: 'center',
    justifyContent: 'center', backgroundColor: '#fff', borderWidth: 2, borderColor: '#59aeff' },
})
