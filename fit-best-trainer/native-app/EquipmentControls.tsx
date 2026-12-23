import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import Minus from 'lucide-react-native/icons/minus'
import Plus from 'lucide-react-native/icons/plus'
import { detailStyles as ui } from './DetailUI'
import { useDevices } from '../src/context/DeviceContext'
import { isResistanceDisabled } from '../src/api/machineNavigation'
import type { TreadmillRange } from '../src/ble/privateTreadmill'
import { useTrainingStepHold } from '../src/hooks/useTrainingStepHold'
import type { MachineType } from '../src/types'

type HoldOptions = Parameters<typeof useTrainingStepHold>[0]

function Step({ label, ...options }: HoldOptions & { label: string }) {
  const { cancel, finish, start } = useTrainingStepHold(options)
  const release = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const cancelOnBlur = useEffectEvent(cancel)

  useEffect(() => {
    const listener = AppState.addEventListener('change', state => {
      if (state !== 'active') cancelOnBlur()
    })
    return () => {
      listener.remove()
      clearTimeout(release.current)
    }
  }, [])

  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={options.disabled}
    onPressIn={start}
    onPressOut={() => { release.current = setTimeout(cancel, 0) }}
    onPress={() => { clearTimeout(release.current); finish() }}
    accessibilityState={{ disabled: options.disabled }}
    style={({ pressed }) => [styles.button, options.direction > 0 && styles.more, pressed && styles.pressed, options.disabled && styles.disabled]}>
    {options.direction < 0 ? <Minus size={23} color="#17191b" /> : <Plus size={23} color="#fff" />}
  </Pressable>
}

function Control({ label, current, range, defaultStep, disabled, commit }: {
  label: string
  current?: number
  range: TreadmillRange
  defaultStep: number
  disabled: boolean
  commit: (value: number) => Promise<void>
}) {
  const { t } = useTranslation()
  const [preview, setPreview] = useState<number | null>(null)
  const [pending, setPending] = useState<number | null>(null)
  const [error, setError] = useState('')
  const locked = useRef(false)
  const step = range.step || defaultStep

  async function apply(value: number) {
    if (locked.current || disabled) return
    locked.current = true
    setError('')
    setPending(value)
    try {
      await commit(value)
    } catch {
      setError(t('调节失败，请重试。'))
    } finally {
      locked.current = false
      setPending(null)
    }
  }

  const unit = label === '速度' ? 'km/h' : label === '坡度' ? '%' : ''
  const percentage = current !== undefined && range.max > range.min
    ? Math.min(100, Math.max(0, 100 * (current - range.min) / (range.max - range.min))) : 0
  return <View style={ui.card}>
    <View style={ui.row}>
      <Text style={ui.section}>{t(label)}</Text>
      {!!unit && <Text style={ui.muted}>{unit}</Text>}
      <View style={styles.space} />
      {((preview ?? pending) !== null) && <Text style={styles.preview} accessibilityLiveRegion="polite">{t('调节中')} · {preview ?? pending}</Text>}
    </View>
    <View style={ui.row}>
      {[-1, 0, 1].map(direction => {
        if (direction === 0) return <View key={direction} style={styles.center}>
          <Text style={styles.value}>{current ?? '—'}</Text>
        </View>
        const target = Number((range.min + (Math.round(((current ?? range.min) - range.min) / step) + direction) * step).toFixed(2))
        return <Step key={direction} label={t(direction < 0 ? '降低' : '提高') + t(label)} direction={direction}
          target={target} step={step} min={range.min} max={range.max}
          disabled={disabled || pending !== null || current === undefined || target < range.min || target > range.max}
          onPreview={setPreview} onCommit={value => void apply(value)} />
      })}
    </View>
    <View style={ui.row}>
      <Text style={ui.muted}>{range.min}</Text>
      <View style={styles.track}><View style={[styles.fill, { width: `${percentage}%` }]} /></View>
      <Text style={ui.muted}>{range.max}</Text>
    </View>
    {!!error && <Text accessibilityLiveRegion="polite" style={ui.error}>{error}</Text>}
  </View>
}

export default function EquipmentControls({ machine, disabled }: { machine: MachineType; disabled: boolean }) {
  const { devices, machineNavigation, setResistanceTarget, setTreadmillTargets, setFtmsTreadmillTarget } = useDevices()
  const updatingTreadmill = useRef(false)
  const device = devices[machine]
  const { speed, incline, resistance } = device.metrics
  if (machine !== 'treadmill') {
    const range = device.resistanceRange
    return range && !isResistanceDisabled(machineNavigation, device.name)
      ? <Control label="阻力" range={range} defaultStep={1} current={resistance} disabled={disabled}
        commit={value => setResistanceTarget(machine, value)} />
      : null
  }

  const { treadmillLimits: limits, treadmillProtocol } = device
  const paired = treadmillProtocol === 'private'
  const validPair = Boolean(limits?.speed && limits.incline && speed !== undefined && incline !== undefined)
  async function commit(field: 'speed' | 'incline', value: number) {
    if (updatingTreadmill.current) throw new Error('Treadmill control is busy')
    updatingTreadmill.current = true
    try {
      if (paired) await setTreadmillTargets(field === 'speed' ? value : speed ?? 0, field === 'incline' ? value : incline ?? 0)
      else await setFtmsTreadmillTarget(field, value)
    } finally {
      updatingTreadmill.current = false
    }
  }

  return <>
    {limits?.speed && <Control label="速度" range={limits.speed} defaultStep={0.1} current={speed}
      disabled={disabled || !speed || (paired && !validPair)} commit={value => commit('speed', value)} />}
    {limits?.incline && <Control label="坡度" range={limits.incline} defaultStep={1} current={incline}
      disabled={disabled || !speed || (paired && !validPair)} commit={value => commit('incline', value)} />}
  </>
}

const styles = StyleSheet.create({
  space: { flex: 1 },
  center: { flex: 1, alignItems: 'center' },
  value: { fontSize: 34, fontWeight: '800', color: '#151719', fontVariant: ['tabular-nums'] },
  preview: { color: '#ed2637', fontWeight: '600', fontSize: 14 },
  track: { flex: 1, height: 5, borderRadius: 3, backgroundColor: '#eee' },
  fill: { height: 5, borderRadius: 3, backgroundColor: '#00c8b4' },
  button: { width: 52, height: 52, justifyContent: 'center', alignItems: 'center', backgroundColor: '#f4f5f6', borderRadius: 26 },
  more: { backgroundColor: '#fb2637' },
  pressed: { opacity: 0.68 },
  disabled: { opacity: 0.34 },
})
