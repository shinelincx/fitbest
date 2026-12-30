import { createContext, useContext } from 'react'

const light = {
  dark: false,
  page: '#f8f8f8',
  card: '#ffffff',
  text: '#141719',
  muted: '#676c74',
  line: '#e8eaed',
  subtle: '#eef0f3',
  accent: '#cf2135',
  selected: '#ffedf0',
}

const night: typeof light = {
  dark: true,
  page: '#111317',
  card: '#1d2026',
  text: '#f5f5f7',
  muted: '#b4bbc7',
  line: '#393f49',
  subtle: '#2b3039',
  accent: '#ff818b',
  selected: '#47282f',
}

export type Palette = typeof light
export const paletteFor = (dark: boolean) => dark ? night : light
export const PaletteContext = createContext(light)
export const usePalette = () => useContext(PaletteContext)

// Keep StyleSheet objects stable even when live workout data causes frequent renders.
export function themedStyles<T>(build: (palette: Palette) => T) {
  const dayStyles = build(light)
  const nightStyles = build(night)
  return (palette: Palette) => palette.dark ? nightStyles : dayStyles
}
