import { useEffect, useRef, useState } from 'react'
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useDevices } from '../src/context/DeviceContext'
import { isResistanceDisabled } from '../src/api/machineNavigation'
import type { TreadmillRange } from '../src/ble/privateTreadmill'
import { useTrainingStepHold } from '../src/hooks/useTrainingStepHold'
import type { MachineType } from '../src/types'

type HoldOptions = Parameters<typeof useTrainingStepHold>[0]

function Step({ label, ...options }: HoldOptions & { label: string }) {
  const { cancel, finish, start } = useTrainingStepHold(options)
  const release = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    const listener = AppState.addEventListener('change', state => {
      if (state !== 'active') cancel()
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
    style={[styles.button, options.disabled && styles.disabled]}>
    <Text style={styles.buttonLabel}>{options.direction < 0 ? '−' : '+'}</Text>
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

  return <View style={styles.card}>
    <Text style={styles.label}>{t(label)}</Text>
    <View style={styles.controls}>
      {[-1, 0, 1].map(direction => {
        if (direction === 0) return <View key={direction} style={styles.center}>
          <Text style={styles.value}>{current ?? '—'}</Text>
          {((preview ?? pending) !== null) && <Text accessibilityLiveRegion="polite">{t('调节中')} · {preview ?? pending}</Text>}
        </View>
        const target = Number((range.min + (Math.round(((current ?? range.min) - range.min) / step) + direction) * step).toFixed(2))
        return <Step key={direction} label={t(direction < 0 ? '降低' : '提高') + t(label)} direction={direction}
          target={target} step={step} min={range.min} max={range.max}
          disabled={disabled || pending !== null || current === undefined || target < range.min || target > range.max}
          onPreview={setPreview} onCommit={value => void apply(value)} />
      })}
    </View>
    {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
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
  card: { backgroundColor: '#fff', padding: 12, borderRadius: 12, gap: 8 },
  controls: { flexDirection: 'row', alignItems: 'center' },
  label: { fontSize: 16, fontWeight: '600', color: '#0e0f11' },
  center: { flex: 1, alignItems: 'center' },
  value: { fontSize: 22, fontWeight: '700', color: '#0e0f11' },
  button: { minWidth: 44, minHeight: 44, justifyContent: 'center', alignItems: 'center', backgroundColor: '#0e0f11', borderRadius: 8 },
  buttonLabel: { color: '#fff', fontWeight: '700', fontSize: 23 },
  disabled: { opacity: 0.35 },
  error: { color: '#b42318' },
})
