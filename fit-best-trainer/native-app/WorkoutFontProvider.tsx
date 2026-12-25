import type { ReactNode } from 'react'
import { useFonts } from 'expo-font'
import { WorkoutFontReady } from './workoutFont'

const fonts = { FitBestDigits: require('../native-assets/FitBestDigits.ttf') }

export default function WorkoutFontProvider({ children }: { children: ReactNode }) {
  const [ready] = useFonts(fonts)
  return <WorkoutFontReady.Provider value={ready}>{children}</WorkoutFontReady.Provider>
}
