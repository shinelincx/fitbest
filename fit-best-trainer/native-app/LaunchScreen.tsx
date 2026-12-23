import { useEffect, useState } from 'react'
import { AccessibilityInfo, Animated, Easing, Image, StatusBar, StyleSheet, Text, View } from 'react-native'

const FADE_MS = 150
const HOLD_MS = 2000

export default function LaunchScreen({ onFinish }: { onFinish: () => void }) {
  const [opacity] = useState(() => new Animated.Value(0))

  useEffect(() => {
    let mounted = true
    const animation = Animated.sequence([
      Animated.timing(opacity, { toValue: 1, duration: FADE_MS, easing: Easing.linear, useNativeDriver: true }),
      Animated.delay(HOLD_MS),
    ])
    void AccessibilityInfo.isReduceMotionEnabled().catch(() => false).then(reduced => {
      if (!mounted) return
      if (reduced) return onFinish()
      animation.start(() => { if (mounted) onFinish() })
    })
    return () => {
      mounted = false
      animation.stop()
    }
  }, [opacity, onFinish])

  return <View style={styles.screen} accessibilityViewIsModal accessible accessibilityLabel="FitBest">
    <StatusBar barStyle="dark-content" />
    <Animated.View style={[styles.brand, { opacity }]}>
      <View style={styles.mark}>
        {/* The adaptive foreground has a transparent safe zone around the F. */}
        <Image source={require('../native-assets/icon-foreground.png')} style={styles.icon} fadeDuration={0} />
      </View>
      <Text allowFontScaling={false} style={styles.wordmark}>FITBEST</Text>
    </Animated.View>
  </View>
}

const styles = StyleSheet.create({
  screen: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  brand: { alignItems: 'center', gap: 9 },
  mark: { width: 54, height: 54, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  icon: { width: 152, height: 152, flexShrink: 0 },
  wordmark: { fontSize: 20, lineHeight: 23, fontWeight: '800', letterSpacing: 1, includeFontPadding: false, color: '#080808' },
})
