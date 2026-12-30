import { useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { readDisplay, voiceCue } from './displayPrefs'
import { createCuePlayer, type Cue } from './workoutVoiceAudio'

function playCue(language: string, cue: Cue) {
  if (AppState.currentState !== 'active') return
  let release: (() => void) | undefined
  try {
    const player = createCuePlayer(language, cue)
    let released = false
    const stop = () => {
      if (released) return
      released = true
      clearTimeout(timer)
      try { player.remove() } catch { /* Native player was already released. */ }
    }
    const timer = setTimeout(stop, 5000)
    release = stop
    player.addListener('playbackStatusUpdate', status => {
      if (status.didJustFinish) stop()
    })
    player.play()
    return stop
  } catch {
    release?.()
  }
}

// Equipment remains mounted while the console is replaced by the report.
// START/RESUME countdown and STOP-in-progress must not generate spoken cues.
export function useWorkoutVoice(state: string, language: string) {
  const [enabled] = useState(() => readDisplay().voice)
  const previous = useRef('idle')
  useEffect(() => {
    if (!enabled || state === 'waiting') return
    const cue = voiceCue(previous.current, state)
    previous.current = state
    if (!cue) return
    const stop = playCue(language, cue)
    if (cue !== 'end') return stop
  }, [enabled, state, language])
}
