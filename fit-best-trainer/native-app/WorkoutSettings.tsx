import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Switch, Text, useWindowDimensions, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import ChevronDown from 'lucide-react-native/icons/chevron-down'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import Check from 'lucide-react-native/icons/check'
import { setTrainingAwakeEnabled } from './useTrainingAwake'

type Props = {
  awake: boolean
  imperial: boolean
  onAwake: (next: boolean) => void
  onUnits: (imperial: boolean) => void
  onMusic: () => void
  onClose: () => void
}

export default function WorkoutSettings({ awake, imperial, onAwake, onUnits, onMusic, onClose }: Props) {
  const { t } = useTranslation()
  const { height } = useWindowDimensions()
  const [units, showUnits] = useState(false)
  const row = [styles.row, { minHeight: Math.min(76, Math.max(50, height * .18)) }]
  return <View style={styles.sheet} accessibilityViewIsModal>
    <Pressable accessibilityLabel={t(units ? '返回' : '关闭')} accessibilityRole="button"
      style={styles.bar} onPress={() => units ? showUnits(false) : onClose()}>
      <Text style={styles.label}>{t(units ? '测量单位' : '设置')}</Text>
      <ChevronDown style={styles.fold} color="#c4c6cb" size={22}/>
    </Pressable>
    <ScrollView key={units ? 'units' : 'settings'} contentContainerStyle={styles.list}>
      {units ? [false, true].map(value => <Pressable key={String(value)} accessibilityRole="radio"
        accessibilityState={{ checked: imperial === value }} style={row} onPress={() => { onUnits(value); showUnits(false) }}>
        <Text style={styles.label}>{t(value ? '英制' : '公制')}</Text>
        {imperial === value && <Check size={22} color="#ff403c"/>}
      </Pressable>) : <>
        <View style={row}>
          <Text style={styles.label}>{t('屏幕常亮')}</Text>
          <Switch accessibilityLabel={t('屏幕常亮')} value={awake} trackColor={{ true: '#ff403c' }} thumbColor="white"
            onValueChange={next => { setTrainingAwakeEnabled(next); onAwake(next) }}/>
        </View>
        <Pressable style={row} accessibilityRole="button" onPress={() => showUnits(true)}>
          <Text style={[styles.label, styles.grow]}>{t('测量单位')}</Text>
          <Text style={styles.secondary}>{t(imperial ? '英制' : '公制')}</Text>
          <ChevronRight color="#c4c6cb" size={19}/>
        </Pressable>
        <Pressable style={row} accessibilityRole="button" onPress={onMusic}>
          <Text style={[styles.label, styles.grow]}>{t('背景音乐')}</Text>
          <ChevronRight color="#c4c6cb" size={19}/>
        </Pressable>
        {['极限心率预警', '显示对手'].map(label => <View key={label} style={row}>
          <Text style={[styles.label, styles.grow]}>{t(label)}</Text>
          <Switch disabled value={false} accessibilityLabel={t(label)}/>
        </View>)}
      </>}
    </ScrollView>
  </View>
}

const styles = StyleSheet.create({
  sheet: { width: '81%', height: '88%', backgroundColor: '#1a1a1a', borderTopLeftRadius: 12, borderTopRightRadius: 12, overflow: 'hidden' },
  bar: { height: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: '#31363d' },
  fold: { position: 'absolute', right: 15 },
  list: { paddingHorizontal: 18, paddingBottom: 12 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 },
  grow: { flex: 1 },
  label: { fontSize: 16, color: '#fff' },
  secondary: { fontSize: 15, color: '#b9bdc4' },
})
