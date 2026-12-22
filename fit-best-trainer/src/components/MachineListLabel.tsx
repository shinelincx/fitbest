import { StyleSheet, Text, View } from 'react-native'
import type { MachineType } from '../types'
import {
  AirBikeIcon, EllipticalIcon, RowerIcon, SkiIcon, SpinIcon, StairIcon, TreadmillIcon, UprightIcon,
} from './MachineIcons'

const icons = {
  treadmill: TreadmillIcon, rower: RowerIcon, ski: SkiIcon, bike: AirBikeIcon,
  spin: SpinIcon, elliptical: EllipticalIcon, upright: UprightIcon, stair: StairIcon,
}

export default function MachineListLabel({ machine, name, subtitle }: {
  machine: MachineType; name: string; subtitle: string
}) {
  const Icon = icons[machine]
  return <View style={styles.row}>
    <View style={styles.icon} aria-hidden><Icon size={19} color="#f8481f" /></View>
    <View style={styles.copy}>
      <Text style={styles.name}>{name}</Text>
      <Text style={styles.subtitle} numberOfLines={1}>{subtitle}</Text>
    </View>
  </View>
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', flex: 1, minWidth: 0, gap: 12 },
  icon: { width: 40, height: 40, borderRadius: 8, backgroundColor: '#eef0f3', alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, minWidth: 0 },
  name: { color: '#0e0f11', fontSize: 14, lineHeight: 20, fontWeight: '500' },
  subtitle: { color: '#6b7280', fontSize: 13, lineHeight: 19.5, marginTop: 2 },
})
