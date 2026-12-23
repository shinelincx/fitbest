import { useEffect, useId } from 'react'
import { AppState } from 'react-native'
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake'

export function useTrainingAwake(active: boolean) {
  const tag = useId()
  useEffect(() => {
    if (!active) return
    // Serialize native calls so a late activation cannot outlive its workout.
    let pending = Promise.resolve()
    function update(awake: boolean) {
      pending = pending.then(() => awake ? activateKeepAwakeAsync(tag) : deactivateKeepAwake(tag))
        .catch(() => undefined)
    }
    update(AppState.currentState === 'active')
    const listener = AppState.addEventListener('change', state => update(state === 'active'))
    return () => { listener.remove(); update(false) }
  }, [active, tag])
}
