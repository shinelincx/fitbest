import { Text, View } from 'react-native-web'

import type { SessionMetric } from './sessionMetric'
export type { SessionMetric } from './sessionMetric'

export default function SessionMetricCards({ metrics }: { metrics: SessionMetric[] }) {
  return <div className="mt-4 grid grid-cols-3 gap-2 text-left">
    {metrics.map(({ label, value }) => <View key={label} style={{
      borderRadius: 'var(--radius-md)', backgroundColor: 'var(--color-surface-2)', paddingHorizontal: 12, paddingVertical: 10,
    }}>
      <Text style={{ fontFamily: 'var(--font-mono)', fontSize: 18, lineHeight: 27, fontWeight: '600', color: 'var(--color-text)' }}>{value}</Text>
      <Text style={{ marginTop: 2, fontSize: 15, lineHeight: 22.5, color: 'var(--color-text-sub)' }}>{label}</Text>
    </View>)}
  </div>
}
