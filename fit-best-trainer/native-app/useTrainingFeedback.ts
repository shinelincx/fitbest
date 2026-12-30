import { useEffect, useRef } from 'react'
import { AppState, Vibration } from 'react-native'
import { useAudioPlayer } from 'expo-audio'
import { getPrefs } from '../src/utils/prefs'
import { readDisplay } from './displayPrefs'
import work from './sounds/work.wav'
import rest from './sounds/rest.wav'
import complete from './sounds/complete.wav'

const tones = { work, rest, complete }
export function useTrainingFeedback(cue: keyof typeof tones | undefined) {
  const player = useAudioPlayer(null)
  const last = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (last.current === cue) return
    last.current = cue
    if (!cue || AppState.currentState !== 'active') return
    const prefs = getPrefs()
    if (prefs.vibration) Vibration.vibrate(cue === 'rest' ? 60 : cue === 'work' ? 120 : [0, 120, 80, 120])
    // The spoken finish cue replaces the completion tone, but not vibration.
    if (prefs.sound && !(cue === 'complete' && readDisplay().voice)) {
      player.replace(tones[cue])
      player.play()
    }
  }, [cue, player])
}
