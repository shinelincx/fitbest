import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import { AccessibilityInfo, AppState, Image, StyleSheet, View } from 'react-native'
import { VideoView, useVideoPlayer } from 'expo-video'

type MotionState = 'poster' | 'loading' | 'playing'

export default function LoginMotion({ width, height }: { width: number; height: number }) {
  const [state, setState] = useState<MotionState>('poster')
  useEffect(() => {
    let pending = true
    const preference = AccessibilityInfo.addEventListener('reduceMotionChanged', reduced => {
      pending = false
      setState(current => reduced ? 'poster' : current === 'poster' ? 'loading' : current)
    })
    void AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
      if (pending && !reduced) setState('loading')
    }).catch(() => undefined) // Keep the still image when the preference is unavailable.
    return () => { pending = false; preference.remove() }
  }, [])

  // Keep the portrait runner in frame on tablets and opposite the brand in landscape.
  const fit = width > height * .61 ? 'contain' : 'cover'
  return <View style={[StyleSheet.absoluteFill, width > height && { left: '48%' }]}
    pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    {state !== 'poster' && <MotionLoop fit={fit} onChange={setState}/>}
    <Image source={require('./art/login-motion.jpg')} fadeDuration={0} resizeMode={fit} accessible={false}
      style={{ width: '100%', height: '100%', opacity: state === 'playing' ? 0 : 1 }}/>
  </View>
}

function MotionLoop({ fit, onChange }: { fit: 'cover' | 'contain'; onChange: Dispatch<SetStateAction<MotionState>> }) {
  const player = useVideoPlayer(require('./art/login-motion.mp4'), video => {
    video.muted = true
    video.audioMixingMode = 'mixWithOthers'
    video.loop = true
    video.keepScreenOnWhilePlaying = false
  })
  useEffect(() => {
    const sync = (state = AppState.currentState) => {
      if (player.status === 'error') onChange('poster')
      else if (state === 'active') player.play()
      else player.pause()
    }
    const status = player.addListener('statusChange', event => {
      if (event.status === 'error') onChange('poster')
    })
    const app = AppState.addEventListener('change', sync)
    sync()
    return () => { status.remove(); app.remove() }
  }, [player, onChange])

  return <VideoView player={player} contentFit={fit} style={StyleSheet.absoluteFill}
    surfaceType="textureView" nativeControls={false} allowsVideoFrameAnalysis={false}
    onFirstFrameRender={() => onChange(current => current === 'loading' ? 'playing' : current)}/>
}
