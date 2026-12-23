import { StyleSheet, Text, View } from 'react-native'
import type { SessionMetric } from './sessionMetric'
export type { SessionMetric } from './sessionMetric'

export default function SessionMetricCards({ metrics }: { metrics: SessionMetric[] }) {
  return <View style={styles.metrics}>
    {metrics.map(({ label, value }) => <View key={label} style={styles.metric}>
      <Text style={styles.value}>{value}</Text>
      <Text style={styles.label}>{label}</Text>
    </View>)}
  </View>
}

const styles = StyleSheet.create({
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  metric: { flexBasis: '47%', flexGrow: 1, padding: 10, gap: 4, borderRadius: 8, backgroundColor: '#f4f5f6' },
  value: { color: '#101113', fontSize: 16, fontVariant: ['tabular-nums'], fontWeight: '600' },
  label: { color: '#606873', fontSize: 14 },
})
