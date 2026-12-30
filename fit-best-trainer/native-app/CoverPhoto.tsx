import type { ReactNode } from 'react'
import { Image, StyleSheet, View, type ImageSourcePropType, type StyleProp, type ViewStyle } from 'react-native'

export function CoverPhoto({ source, style, children }: {
  source: ImageSourcePropType; style: StyleProp<ViewStyle>; children: ReactNode
}) {
  return <View style={style}>
    <Image accessible={false} source={source} resizeMode="cover" style={styles.image}/>
    {children}
  </View>
}

const styles = StyleSheet.create({
  image: { ...StyleSheet.absoluteFill, width: '100%', height: '100%' },
})
