import { usePalette } from './appTheme'
import { StyleSheet, View } from 'react-native'
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import type { MachineType } from '../src/types'

export type SportTab = 'home' | 'plan' | 'challenge' | 'health'
export function TabIcon({ name, active }: { name: SportTab; active: boolean }) {
  const palette = usePalette()
  const ink = active ? palette.text : palette.muted
  const fill = active ? ink : 'none'
  return <Svg width={22} height={22} viewBox="0 0 24 24" stroke={ink} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" fill={fill}>
    {name === 'home' && <Path d="M2.3 7.2 12 2.1l9.7 5.1V21.5H15V15H9v6.5H2.3zM9 21.5h6" />}
    {name === 'plan' && <>
      <Rect x={2.6} y={4.3} width={18.8} height={17.3} rx={1.6} />
      <Path d="M7.4 2v3M16.6 2v3" />
      <Path d="M3.5 9h17" stroke={active ? palette.card : ink} strokeWidth={1.3}/>
    </>}
    {name === 'challenge' && <>
      <Path d="M6.6 2h10.8v8a5.4 5.4 0 0 1-10.8 0Z"/>
      <Path fill="none" d="M6.6 5H1.8v2q0 6 5.6 6M17.4 5h4.8v2q0 6-5.6 6M12 16v5M6.6 22h10.8"/>
    </>}
    {name === 'health' && [10, 4, 8].map((y, i) =>
      <Rect key={y} x={2.2 + i * 7.5} y={y} width={4.4} height={20 - y} rx={1.2}/>)}
  </Svg>
}

const gradients = {
  quick: ['#00c784', '#45e3a9'],
  target: ['#00d0c3', '#21dec6'],
  power: ['#ff873d', '#ffbd59'],
  custom: ['#5684fe', '#9caeff'],
}
export type QuickMode = keyof typeof gradients

export function ModeIcon({ mode }: { mode: QuickMode }) {
  const [from, to] = gradients[mode]
  return <View style={[styles.icon, { boxShadow: '0 5px 6px ' + from + '50' }]}>
    <Svg width={50} height={50} viewBox="0 0 50 50">
      <Defs><LinearGradient id="color" x1={0} y1={0} x2="60%" y2="100%">
        <Stop offset={0} stopColor={from}/><Stop offset={1} stopColor={to}/>
      </LinearGradient></Defs>
      <Rect width={50} height={50} rx={20} fill="url(#color)"/>
      {mode === 'quick' && <Path fill="white" d="M19 18q0-3 2.8-1.3l12 7q2.4 1.5 0 3l-12 7.4q-2.8 1.5-2.8-1.5Z"/>}
      {mode === 'target' && [11.6, 6, 1.5].map(r => <Circle key={r} cx={25} cy={25} r={r}
        stroke="white" strokeWidth={r === 1.5 ? 0 : 2.6} fill={r === 1.5 ? 'white' : 'none'}/>)}
      {mode === 'power' && <Path fill="white" d="M27 10 13 28h10l-2 12 16-20H27l3-10Z"/>}
      {mode === 'custom' && [11, 6, 13, 6].map((h, i) => <ViewBar key={i} x={12 + 7 * i} h={h}/>)}
    </Svg>
  </View>
}

function ViewBar({ x, h }: { x: number; h: number }) {
  return <>
    <Rect x={x} y={15} width={6} height={20} fill="#fff" opacity={.42} rx={1}/>
    <Rect x={x} y={35 - h} width={6} height={h} fill="#fff" rx={.5}/>
  </>
}

const glyphs: Record<MachineType, string> = {
  treadmill: 'M2 21h20l-3-11h3M6 10l3-3 4 2 2 4h3M13 9l-3 5H5M10 14l5 4',
  spin: 'M6 20a4.5 4.5 0 1 1 0-9h11a4.5 4.5 0 1 1 0 9ZM8 9l3-3 3 1 1 3 3-2M9 9l3 4 1 4',
  bike: 'M10 18a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM22 18a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM7 12l4-5 4 3h4M7 12l5 2v5',
  upright: 'M2 21h20M6 11h4l2-5 4 3h3M10 11l5 2-2 5M8 12l-2 9M19 9l-2 4a4 4 0 1 0 2 7',
  rower: 'M2 20h19M4 17l2-5 4-4 4 3 4 1M10 8l-1 7 6-1 5 4M2 14l2 3h5',
  elliptical: 'M2 22h20L18 9M9 8l4 3h4M9 8l-1 6 6 1-2 4M8 14l-3 7',
  ski: 'M3 22h18M11 7l4 4 3-3M11 7l-2 6 5 3-1 5M9 13l-4 7M18 8l3 12M6 8 3 19',
  stair: 'M1 22h6v-3h6v-3h6M10 7l3 3h4M10 7l-2 6 6-1-1 4M8 13l-4 7M18 7l3 14',
}
export function MachineIcon({ machine, color }: { machine: MachineType; color: string }) {
  return <Svg width={26} height={26} viewBox="0 0 24 24">
    <Path d={glyphs[machine]} fill="none" stroke={color} strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round" />
    <Circle cx={machine === 'spin' || machine === 'bike' ? 15 : 11} cy={3.3} r={2.1} fill={color}/>
  </Svg>
}
const styles = StyleSheet.create({ icon: { borderRadius: 20, width: 50, height: 50 } })
