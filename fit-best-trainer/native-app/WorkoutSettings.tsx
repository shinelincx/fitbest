import { useState } from 'react'
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, useWindowDimensions, View } from 'react-native'
import type { HeartRange } from './displayPrefs'
import { useTranslation } from 'react-i18next'
import { workoutColors } from './workoutColors'
import ChevronDown from 'lucide-react-native/icons/chevron-down'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import Check from 'lucide-react-native/icons/check'
import { setTrainingAwakeEnabled } from './useTrainingAwake'
import { saveCompact, saveImperial } from './workoutPreferences'

type Props = {
  awake: boolean
  range?: HeartRange
  alerts?: boolean
  onAlerts?: (next: boolean) => void
  imperial: boolean
  compact: boolean
  onAwake: (next: boolean) => void
  onUnits: (imperial: boolean) => void
  onCompact: (value: boolean) => void
  onMusic: () => void
  onClose: () => void
}

function ThemeChoices({ compact, onCompact }: Pick<Props, 'compact' | 'onCompact'>) {
  const { t } = useTranslation()
  const { height } = useWindowDimensions()
  const [draft, select] = useState(compact)
  return <View style={styles.themes}>
    <View style={styles.choices}>
      {[false, true].map(value => <Pressable key={String(value)} accessibilityRole="radio"
        accessibilityState={{ checked: draft === value }} style={styles.grow} onPress={() => select(value)}>
        <View style={[styles.preview, { height: Math.min(152, height * .33) }, draft === value && styles.selected]}>
          <View style={styles.previewRow}>
            {Array.from({ length: value ? 2 : 5 }, (_, index) => <View key={index} style={styles.sample}/>)}
          </View>
          {value ? <View style={styles.previewRow}>
            {[0, 1, 2].map(index => <View key={index} style={styles.sample}/>)}
          </View> : <View style={styles.track}><View style={styles.marker}/></View>}
        </View>
        <Text style={[styles.label, styles.center]} numberOfLines={1} adjustsFontSizeToFit>
          {t(value ? '简约主题' : '跑道主题')}
        </Text>
      </Pressable>)}
    </View>
    <Pressable accessibilityRole="button" disabled={draft === compact}
      style={[styles.confirm, draft === compact && styles.disabled]} onPress={() => onCompact(draft)}>
      <Text style={styles.label}>{t('确认')}</Text>
    </Pressable>
  </View>
}

export default function WorkoutSettings({ awake, range, alerts, onAlerts, imperial, compact, onAwake, onUnits, onCompact, onMusic, onClose }: Props) {
  const { t } = useTranslation()
  const { height } = useWindowDimensions()
  const [section, setSection] = useState<'units' | 'theme'>()
  const row = [styles.row, { minHeight: Math.min(76, Math.max(50, height * .18)) }]
  return <View style={styles.sheet} accessibilityViewIsModal>
    <Pressable accessibilityLabel={t(section ? '返回' : '关闭')} accessibilityRole="button"
      style={styles.bar} onPress={() => section ? setSection(undefined) : onClose()}>
      <Text style={styles.label}>{t(section === 'units' ? '测量单位' : section === 'theme' ? '主题切换' : '设置')}</Text>
      <ChevronDown style={styles.fold} color="#c4c6cb" size={22}/>
    </Pressable>
    <ScrollView key={section ?? 'settings'} contentContainerStyle={styles.list}>
      {section === 'theme' ? <ThemeChoices compact={compact} onCompact={value => {
        if (!saveCompact(value)) return Alert.alert(t('保存失败，请重试。'))
        onCompact(value)
        setSection(undefined)
      }}/> : section === 'units' ? [false, true].map(value => <Pressable key={String(value)} accessibilityRole="radio"
        accessibilityState={{ checked: imperial === value }} style={row} onPress={() => {
          if (!saveImperial(value)) return Alert.alert(t('保存失败，请重试。'))
          onUnits(value)
          setSection(undefined)
        }}>
        <Text style={styles.label}>{t(value ? '英制' : '公制')}</Text>
        {imperial === value && <Check size={22} color={workoutColors.accent}/>}
      </Pressable>) : <>
        <View style={row}>
          <Text style={styles.label}>{t('屏幕常亮')}</Text>
          <Switch accessibilityLabel={t('屏幕常亮')} value={awake} trackColor={{ true: workoutColors.accent }} thumbColor="white"
            onValueChange={next => {
              try { setTrainingAwakeEnabled(next); onAwake(next) }
              catch { Alert.alert(t('保存失败，请重试。')) }
            }}/>
        </View>
        <View style={row}>
          <Text style={[styles.label, styles.grow]}>{t('心率区间提醒')}</Text>
          <Text style={styles.secondary}>{range ? `${range.low}–${range.high} bpm` : t('设置') + ' › ' + t('心率设置')}</Text>
          <Switch accessibilityLabel={t('心率区间提醒')} disabled={!range || !onAlerts} value={!!range && !!alerts}
            trackColor={{ true: workoutColors.accent }} thumbColor="white" onValueChange={next => {
              try { onAlerts?.(next) } catch { Alert.alert(t('保存失败，请重试。')) }
            }}/>
        </View>
        <Pressable style={row} accessibilityRole="button" onPress={() => setSection('theme')}>
          <Text style={[styles.label, styles.grow]}>{t('主题切换')}</Text>
          <Text style={styles.secondary}>{t(compact ? '简约主题' : '跑道主题')}</Text>
          <ChevronRight color="#c4c6cb" size={19}/>
        </Pressable>
        <Pressable style={row} accessibilityRole="button" onPress={() => setSection('units')}>
          <Text style={[styles.label, styles.grow]}>{t('测量单位')}</Text>
          <Text style={styles.secondary}>{t(imperial ? '英制' : '公制')}</Text>
          <ChevronRight color="#c4c6cb" size={19}/>
        </Pressable>
        <Pressable style={row} accessibilityRole="button" onPress={onMusic}>
          <Text style={[styles.label, styles.grow]}>{t('背景音乐')}</Text>
          <ChevronRight color="#c4c6cb" size={19}/>
        </Pressable>
        <View style={row}>
          <Text style={[styles.label, styles.grow]}>{t('显示对手')}</Text>
          <Switch disabled value={false} accessibilityLabel={t('显示对手')}/>
        </View>
      </>}
    </ScrollView>
  </View>
}

const styles = StyleSheet.create({
  sheet: { width: '81%', height: '88%', backgroundColor: workoutColors.panel, borderTopLeftRadius: 12, borderTopRightRadius: 12, overflow: 'hidden' },
  bar: { height: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: workoutColors.button },
  fold: { position: 'absolute', right: 15 },
  list: { paddingHorizontal: 18, paddingBottom: 12 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 },
  grow: { flex: 1 },
  label: { fontSize: 16, color: '#fff' },
  secondary: { fontSize: 15, color: '#b9bdc4' },
  themes: { alignItems: 'center', paddingTop: 14, gap: 14 },
  choices: { width: '94%', flexDirection: 'row', gap: 18 },
  center: { textAlign: 'center', marginTop: 6 },
  preview: { alignItems: 'center', justifyContent: 'space-evenly', backgroundColor: '#101010',
    borderWidth: 2, borderColor: '#484848', borderRadius: 10 },
  selected: { borderColor: workoutColors.accent },
  previewRow: { flexDirection: 'row', justifyContent: 'center', gap: '6%', width: '100%' },
  sample: { width: '10%', height: 6, borderRadius: 2, backgroundColor: '#f5f5f5' },
  track: { width: '57%', height: '45%', borderWidth: 5, borderRadius: 99, borderColor: '#393939' },
  marker: { position: 'absolute', left: '36%', top: -6, width: 8, height: 8, borderRadius: 4, backgroundColor: '#ffb848' },
  confirm: { width: '45%', height: 44, backgroundColor: workoutColors.accent, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: .4 },
})
