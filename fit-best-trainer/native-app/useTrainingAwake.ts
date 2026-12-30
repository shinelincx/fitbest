import { useEffect, useId, useRef } from 'react'
import { AppState } from 'react-native'
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake'
import { localData } from '../src/platform/localData'

const AWAKE_KEY = 'fitbest:training-awake'

export function trainingAwakeEnabled() {
  try { return localData.getItem(AWAKE_KEY) !== 'off' }
  catch { return true }
}

export function setTrainingAwakeEnabled(enabled: boolean) {
  localData.setItem(AWAKE_KEY, enabled ? 'on' : 'off')
  if (localData.getItem(AWAKE_KEY) !== (enabled ? 'on' : 'off')) throw Error('storage')
}

export function useTrainingAwake(active: boolean) {
  const tag = useId()
  // Keep the queue across effect restarts. A slow release from a previous
  // switch position must finish before the next activation of this tag.
  const pending = useRef(Promise.resolve())
  useEffect(() => {
    if (!active || !trainingAwakeEnabled()) return
    function update(awake: boolean) {
      pending.current = pending.current.then(() => awake ? activateKeepAwakeAsync(tag) : deactivateKeepAwake(tag))
        .catch(() => undefined)
    }
    update(AppState.currentState === 'active')
    const listener = AppState.addEventListener('change', state => update(state === 'active'))
    return () => { listener.remove(); update(false) }
  }, [active, tag])
}
