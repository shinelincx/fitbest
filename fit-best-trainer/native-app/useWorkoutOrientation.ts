import { useLayoutEffect, useState } from 'react'
import { AppState, Dimensions, Platform, useWindowDimensions } from 'react-native'
import { lockAsync, OrientationLock } from 'expo-screen-orientation'
import { createOrientationController, isPhoneScreen, shouldWaitForPortrait } from './workoutOrientation'

const locks = {
  portrait: OrientationLock.PORTRAIT_UP,
  landscape: OrientationLock.LANDSCAPE,
  default: OrientationLock.DEFAULT,
}
const orientation = createOrientationController(direction => lockAsync(locks[direction]))
const phoneScreen = () => isPhoneScreen(Dimensions.get('screen'), Platform.OS === 'ios' && Platform.isPad)

export function useRootOrientation() {
  useLayoutEffect(() => {
    let phone = phoneScreen()
    orientation.refresh(phone)
    const foreground = AppState.addEventListener('change', state => {
      if (state !== 'active') return
      phone = phoneScreen()
      orientation.refresh(phone)
    })
    const dimensions = Dimensions.addEventListener('change', () => {
      const next = phoneScreen()
      if (next === phone) return
      phone = next
      orientation.refresh(phone)
    })
    return () => { dimensions.remove(); foreground.remove() }
  }, [])
}

export function useWorkoutOrientation(visible: boolean) {
  useLayoutEffect(() => {
    if (visible) return orientation.enterWorkout()
  }, [visible])

  // Applying a native lock can complete before the new window bounds arrive.
  const window = useWindowDimensions()
  const [wasVisible, setWasVisible] = useState(visible)
  const returning = shouldWaitForPortrait(wasVisible, visible, phoneScreen(), window)
  if (!returning && wasVisible !== visible) setWasVisible(visible)
  useLayoutEffect(() => {
    if (!returning) return
    const timer = setTimeout(() => setWasVisible(false), 500)
    return () => clearTimeout(timer)
  }, [returning])
  return returning
}
