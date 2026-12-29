import { useState } from 'react'
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { MachineType } from '../src/types'
import { currentUserId } from '../src/utils/auth'
import { loadJSON, saveJSON } from '../src/utils/storage'
import { DetailHeader } from './DetailUI'
import { fixedPace } from './powerTarget'
import { goalOptions, goalSettings } from './goalTarget'
import type { TrainingSettings } from './useMachineWorkout'

type Props = {
  machine: MachineType; onClose: () => void; onStart: (settings: TrainingSettings) => void
}

export default function PowerSetup(props: Props) {
  const storageKey = 'fitbest:power-target:' + (currentUserId() ?? 'guest') + ':' + props.machine
  return <PowerForm key={storageKey} storageKey={storageKey} {...props}/>
}

function PowerForm({ machine, onClose, onStart, storageKey }: Props & { storageKey: string }) {
  const { t } = useTranslation()
  const cycling = ['spin', 'bike', 'upright'].includes(machine)
  const [saved] = useState(() => loadJSON<{ watts: number; minutes: number } | null>(storageKey, null))
  const [watts, setWatts] = useState(saved && Number.isInteger(saved.watts) && saved.watts >= 5 &&
    saved.watts <= 1000 && saved.watts % 5 === 0 ? saved.watts : cycling ? 60 : 150)
  const [minutes, setMinutes] = useState(saved && Number.isInteger(saved.minutes) &&
    saved.minutes >= 1 && saved.minutes <= 180 ? saved.minutes : 20)
  function start() {
    const enter = () => {
      saveJSON(storageKey, { watts, minutes })
      onStart({ ...goalSettings('time', { ...goalOptions(machine).defaults, time: minutes }), powerWatts: watts })
    }
    if (!fixedPace(machine)) return enter()
    Alert.alert(t('功率训练'), t('这类器械节奏固定，不太适合功率训练。请按器械节奏运动，部分设备可能不显示功率。'), [
      { text: t('取消'), style: 'cancel' },
      { text: t('仍要运动'), onPress: enter },
    ])
  }
  function picker(label: string, unit: string, value: number, set: (n: number) => void, step: number, max: number) {
    function button(direction: number) {
      const next = value + step * direction
      const disabled = next < step || next > max
      const sign = direction > 0 ? '+' : '−'
      return <Pressable accessibilityRole="button" accessibilityLabel={label + ' ' + sign + step + ' ' + unit}
        disabled={disabled} onPress={() => set(next)}
        style={({ pressed }) => [s.adjust, { opacity: disabled ? .25 : pressed ? .6 : 1 }]}>
        <Text style={s.sign}>{sign}</Text>
      </Pressable>
    }
    return <View style={s.card}>
      <Text style={s.label}>{label}</Text>
      <View style={s.row}>{button(-1)}
        <Text accessibilityLiveRegion="polite" numberOfLines={1} adjustsFontSizeToFit style={s.value}>
          {value} <Text style={s.unit}>{unit}</Text>
        </Text>
        {button(1)}
      </View>
    </View>
  }
  return <View style={s.page}>
    <DetailHeader title={t('功率训练')} onBack={onClose}/>
    <ScrollView contentContainerStyle={s.body}>
      {picker(t('目标功率'), 'W', watts, setWatts, 5, 1000)}
      {picker(t('训练时长'), t('分钟').trim(), minutes, setMinutes, 1, 180)}
      <Text style={s.note}>{t('目标区间')}　{Math.max(0, watts - 10)}–{watts + 10} W</Text>
      <Text style={s.note}>{t(cycling ? '根据实时功率调整踩踏速度。' : '功率以器械上报为准。')}</Text>
      <Pressable accessibilityRole="button" style={s.start} onPress={start}><Text style={s.startText}>{t('开始运动')}</Text></Pressable>
    </ScrollView>
  </View>
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#f8f8f8' },
  body: { padding: 16, gap: 14 },
  card: { backgroundColor: 'white', borderRadius: 16, padding: 22, gap: 22 },
  label: { fontSize: 16, fontWeight: '600', color: '#19191b' },
  row: { flexDirection: 'row', alignItems: 'center' },
  adjust: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#f3f4f6', alignItems: 'center', justifyContent: 'center' },
  sign: { fontSize: 26, color: '#28282c' },
  value: { flex: 1, fontSize: 46, fontWeight: '700', color: '#141416', textAlign: 'center', fontVariant: ['tabular-nums'] },
  unit: { fontSize: 16, fontWeight: '400', color: '#70737a' },
  note: { textAlign: 'center', color: '#666970', fontSize: 14, lineHeight: 21 },
  start: { marginTop: 20, backgroundColor: '#ff2635', borderRadius: 27, minHeight: 54, alignItems: 'center', justifyContent: 'center' },
  startText: { color: 'white', fontWeight: '600', fontSize: 17 },
})
