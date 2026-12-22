import { Platform, StyleSheet, Text, View, useWindowDimensions } from 'react-native'

type Metric = { label: string; value: string | number; unit?: string }
const mono = Platform.select({ web: 'var(--font-mono)', ios: 'Menlo', default: 'monospace' })

export function WeekBars({ values, labels, todayIndex }: {
  values: number[]
  labels: string[]
  todayIndex: number
}) {
  const max = Math.max(...values, 1)
  return <View style={styles.bars}>
    {values.map((count, index) => {
      const today = index === todayIndex
      const height = count > 0 ? Math.max(10, Math.round(count / max * 100)) : 3
      return <View key={index} style={styles.day} accessibilityLabel={`${labels[index]} · ${count}`}>
        <View style={styles.track}>
          <View style={[styles.bar, {
            height: `${height}%`,
            backgroundColor: today ? '#f8481f' : count > 0 ? '#0e0f1133' : '#e3e6ea',
          }]} />
        </View>
        <Text style={[styles.dayText, today && styles.today]}>{labels[index]}</Text>
      </View>
    })}
  </View>
}

export function WeeklyTotals({ metrics }: { metrics: readonly Metric[] }) {
  return <View style={styles.totals}>
    {metrics.map(({ label, value, unit }, index) => <View key={label} style={[
      styles.cell, index > 0 && styles.cellSeparator, index === 0 && styles.first, index === metrics.length - 1 && styles.last,
    ]}>
      <Text style={styles.value}>{value}{unit ? <Text style={styles.unit}> {unit}</Text> : null}</Text>
      <Text style={styles.label}>{label}</Text>
    </View>)}
  </View>
}

export function LifetimeTotals({ metrics, allowWide = false }: { metrics: readonly Metric[]; allowWide?: boolean }) {
  const wide = useWindowDimensions().width >= 1024 && allowWide
  return <View style={[styles.lifetime, wide && styles.lifetimeWide]}>
    {metrics.map(({ label, value, unit }) => <View key={label} style={[styles.card, wide && styles.cardWide]}>
      <Text style={[styles.lifetimeValue, wide && styles.lifetimeValueWide]}>{value}
        {unit ? <Text style={styles.unit}> {unit}</Text> : null}</Text>
      <Text style={styles.lifetimeLabel}>{label}</Text>
    </View>)}
  </View>
}

const styles = StyleSheet.create({
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 4 },
  day: { flex: 1, alignItems: 'center', gap: 4 },
  track: { width: '100%', height: 36, justifyContent: 'flex-end' },
  bar: { width: '100%', borderRadius: 2 },
  dayText: { color: '#6b7280', fontSize: 11, lineHeight: 16.5 },
  today: { color: '#f8481f', fontWeight: '600' },
  totals: { flexDirection: 'row', marginTop: 16, paddingTop: 12, borderTopWidth: 1, borderColor: '#e3e6ea' },
  cell: { flex: 1, paddingHorizontal: 12, minWidth: 0 },
  cellSeparator: { borderLeftWidth: 1, borderColor: '#e3e6ea' },
  first: { paddingLeft: 0 },
  last: { paddingRight: 0 },
  value: { fontFamily: mono, fontSize: 24, lineHeight: 26, fontWeight: '700', fontVariant: ['tabular-nums'], color: '#0e0f11' },
  unit: { color: '#6b7280', fontSize: 11, fontWeight: '400', fontFamily: Platform.OS === 'web' ? 'var(--font-body)' : undefined },
  label: { marginTop: 6, color: '#6b7280', fontSize: 13, lineHeight: 19.5 },
  lifetime: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  lifetimeWide: { gap: 12 },
  card: { flexBasis: '47%', flexGrow: 1, padding: 12, borderWidth: 1, borderColor: '#e3e6ea', borderRadius: 12, backgroundColor: '#fff' },
  cardWide: { padding: 16 },
  lifetimeValue: { fontFamily: mono, fontSize: 18, lineHeight: 25, fontWeight: '700', fontVariant: ['tabular-nums'], color: '#0e0f11' },
  lifetimeValueWide: { fontSize: 20, lineHeight: 28 },
  lifetimeLabel: { marginTop: 2, color: '#6b7280', fontSize: 13, lineHeight: 19.5 },
})
