import { useContext } from 'react'
import { Text, type TextProps } from 'react-native'
import { WorkoutFontReady } from './workoutFont'

// The face has tabular digits and its own weight. Keep the system font for labels and units.
const digits = { fontFamily: 'FitBestDigits', fontWeight: 'normal' } as const
export default function WorkoutNumber({ style, ...props }: TextProps) {
  const ready = useContext(WorkoutFontReady)
  return <Text {...props} style={[style, ready && digits]} />
}
