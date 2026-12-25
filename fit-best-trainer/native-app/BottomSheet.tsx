import { useState, type ReactNode } from 'react'
import { Animated, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import { useSheetMotion } from '../src/components/useSheetMotion.native'

type Props = {
  children: (close: (after?: () => void) => void) => ReactNode
  onClose: () => void
  style?: StyleProp<ViewStyle>
  disabled?: boolean
  avoidKeyboard?: boolean
}

const Sheet = Animated.createAnimatedComponent(SafeAreaView)

export function BottomSheet({ children, onClose, style, disabled, avoidKeyboard }: Props) {
  const { t } = useTranslation()
  const { height } = useWindowDimensions()
  const [size, setSize] = useState(0)
  const { shade, translateY, closing, setShown, onClosing } = useSheetMotion(true, size || height)
  function close(after?: () => void) {
    if (disabled || closing.current) return
    void onClosing().then(() => {
      onClose()
      after?.()
    })
  }
  return <Modal transparent visible animationType="none" onShow={() => setShown(true)}
    onRequestClose={() => close()} statusBarTranslucent navigationBarTranslucent>
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : avoidKeyboard ? 'height' : undefined}>
      <Animated.View pointerEvents="none" style={[styles.shade, { opacity: shade }]}/>
      <Pressable accessibilityRole="button" accessibilityLabel={t('关闭')} disabled={disabled}
        onPress={() => close()} style={StyleSheet.absoluteFill}/>
      <Sheet edges={['bottom']} accessibilityViewIsModal onAccessibilityEscape={() => close()}
        onLayout={event => setSize(event.nativeEvent.layout.height)}
        style={[styles.sheet, style, { transform: [{ translateY }] }]}>
        {children(close)}
      </Sheet>
    </KeyboardAvoidingView>
  </Modal>
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'flex-end' },
  shade: { ...StyleSheet.absoluteFill, backgroundColor: '#0008' },
  sheet: { maxHeight: '94%', backgroundColor: 'white', borderTopLeftRadius: 14, borderTopRightRadius: 14, overflow: 'hidden' },
})
