import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AccessibilityInfo, Animated, AppState, Easing } from 'react-native'

const FADE_MS = 200
const SLIDE_MS = 300

export function useSheetMotion(enabled: boolean, sheetHeight: number) {
  const [shade] = useState(() => new Animated.Value(enabled ? 0 : 1))
  const [position] = useState(() => new Animated.Value(enabled ? 0 : 1))
  const translateY = useMemo(() => position.interpolate({
    inputRange: [0, 1], outputRange: [sheetHeight, 0], extrapolate: 'clamp',
  }), [position, sheetHeight])
  const motion = useRef<Animated.CompositeAnimation | null>(null)
  const closing = useRef(false)
  const [shown, setShown] = useState(false)
  const [reduced, setReduced] = useState(false)
  const skipMotion = useRef(false)

  const transition = useCallback((open: boolean) => {
    motion.current?.stop()
    const toValue = open ? 1 : 0
    // On dismissal the backdrop must stay visible until the sheet clears the screen.
    const easing = open ? Easing.out(Easing.cubic) : Easing.inOut(Easing.quad)
    const animation = Animated.parallel([
      Animated.timing(shade, { toValue, duration: FADE_MS, easing: open ? Easing.linear : easing, useNativeDriver: true }),
      Animated.timing(position, { toValue, duration: open ? SLIDE_MS : FADE_MS, easing, useNativeDriver: true }),
    ])
    motion.current = animation
    return new Promise<void>(resolve => animation.start(() => resolve()))
  }, [position, shade])

  useEffect(() => {
    if (!shown) return
    let mounted = true
    void AccessibilityInfo.isReduceMotionEnabled().catch(() => false).then(reduce => {
      if (!mounted || closing.current) return
      skipMotion.current = reduce
      if (reduce) {
        setReduced(true)
        shade.setValue(1)
        position.setValue(1)
      } else if (enabled) void transition(true)
    })
    return () => {
      mounted = false
      motion.current?.stop()
    }
  }, [shown, enabled, transition, position, shade])

  const onClosing = useCallback(async () => {
    closing.current = true
    if (!skipMotion.current && AppState.currentState === 'active') await transition(false)
  }, [transition])

  const stopMotion = useCallback(() => motion.current?.stop(), [])
  return { shade, position, translateY, closing, stopMotion, setShown, reduced, onClosing, transition }
}
