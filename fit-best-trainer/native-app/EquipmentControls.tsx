import { useLayoutEffect, useRef } from 'react'
import { AppState, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import Minus from 'lucide-react-native/icons/minus'
import Plus from 'lucide-react-native/icons/plus'
import { useDevices } from '../src/context/DeviceContext'
import { controlRanges } from './equipmentRanges'
import { workoutColors as colors } from './workoutColors'
import WorkoutNumber from './WorkoutNumber'
import { resistancePresets, speedLabel } from './equipmentDisplay'
import type { useEquipmentAdjustment } from './useEquipmentAdjustment'
import type { TreadmillRange } from '../src/ble/privateTreadmill'
import { HOLD_DELAY, repeatEquipmentStep, type EquipmentHold } from './equipmentHold'
import type { DeviceMetrics } from '../src/ble/ftms'
import type { MachineType } from '../src/types'

type Adjustment = ReturnType<typeof useEquipmentAdjustment>

function Step({ label, direction, disabled, atLimit, step }: {
  label: string; direction: number; disabled: boolean; atLimit: boolean; step: (hold?: EquipmentHold) => void
}) {
  const press = useRef<EquipmentHold | undefined>(undefined)
  const interrupted = useRef(false)
  const origin = useRef({ x: 0, y: 0 })
  const latest = useRef(step)
  useLayoutEffect(() => { latest.current = step }, [step])
  useLayoutEffect(() => {
    if (disabled && !atLimit) {
      interrupted.current = true
      press.current?.stop()
    }
  }, [disabled, atLimit])
  useLayoutEffect(() => {
    const listener = AppState.addEventListener('change', state => {
      if (state !== 'active') {
        interrupted.current = true
        press.current?.stop()
      }
    })
    return () => {
      listener.remove()
      press.current?.stop()
    }
  }, [])

  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
    delayLongPress={HOLD_DELAY}
    onPressIn={({ nativeEvent }) => {
      press.current?.stop()
      press.current = undefined
      origin.current = { x: nativeEvent.pageX, y: nativeEvent.pageY }
      interrupted.current = AppState.currentState !== 'active'
    }}
    onPressMove={({ nativeEvent }) => {
      const { x, y } = origin.current
      if (Math.hypot(nativeEvent.pageX - x, nativeEvent.pageY - y) > 16) {
        interrupted.current = true
        press.current?.stop()
      }
    }}
    onLongPress={() => {
      if (!interrupted.current) press.current = repeatEquipmentStep(hold => latest.current(hold))
    }}
    onPressOut={() => press.current?.stop()}
    onPress={() => { if (!interrupted.current && !press.current) step() }}
    accessibilityState={{ disabled }}
    style={({ pressed }) => [styles.button, pressed && styles.pressed, atLimit && styles.disabled]}>
    {direction < 0 ? <Minus size={26} color="#fff" /> : <Plus size={26} color="#fff" />}
  </Pressable>
}

function Control({ label, current, range, defaultStep, adjustment, field, disabled = false, imperial = false }: {
  label: string
  current?: number
  range: TreadmillRange
  defaultStep: number
  disabled?: boolean
  imperial?: boolean
  adjustment: Adjustment
  field: Parameters<Adjustment['commit']>[0]
}) {
  const { t, i18n } = useTranslation()
  const { width, height } = useWindowDimensions()
  const scale = Math.max(.65, Math.min(width / 760, height / 407, 1.32))
  const pending = adjustment.pending?.field === field ? adjustment.pending.value : null
  const step = range.step || defaultStep

  const unit = field === 'speed' ? (imperial ? 'mph' : 'km/h')
    : field === 'incline' ? '%' : i18n.language.startsWith('zh') ? '级' : t('等级')
  const format = (value: number) => field === 'speed' ? speedLabel(value, imperial) : String(value)
  const base = pending ?? current
  const next = (value: number | undefined, direction: number) =>
    Number((range.min + (Math.round(((value ?? range.min) - range.min) / step) + direction) * step).toFixed(2))
  const blocked = disabled || adjustment.disabled || current === undefined || !Number.isFinite(current)
    || (adjustment.pending !== undefined && adjustment.pending.field !== field)
  const presets = field === 'resistance' ? resistancePresets(range) : [1, 4, 7, 10].filter(value =>
    value >= range.min && value <= range.max && Math.abs((value - range.min) / step - Math.round((value - range.min) / step)) < 1e-6)
  const numberStyle = { fontSize: 22 * scale }
  const valueSize = (field === 'resistance' ? 43 : 35) * scale
  return <View style={[styles.column, field === 'resistance' && styles.single]}>
    <Text style={[styles.label, { fontSize: 22 * scale }]} numberOfLines={1} adjustsFontSizeToFit>
      {t(label)} <Text style={[styles.unit, { fontSize: 18 * scale }]}>{field === 'speed' ? '(' + unit + ')' : unit}</Text>
    </Text>
    <View style={styles.grid}>
      <View style={styles.row}>
        {[-1, 0, 1].map(direction => {
          if (direction === 0) return <WorkoutNumber key={direction} style={[styles.digit, styles.value, { fontSize: valueSize }]}
            numberOfLines={1} adjustsFontSizeToFit>{base === undefined ? '—' : format(base)}</WorkoutNumber>
          const target = next(base, direction)
          return <Step key={direction} label={t(direction < 0 ? '降低' : '提高') + t(label)} direction={direction}
            atLimit={target < range.min || target > range.max}
            disabled={blocked || target < range.min || target > range.max}
            step={hold => {
              if (blocked) return hold?.stop()
              const value = next(adjustment.target() ?? current, direction)
              if (value < range.min || value > range.max) return hold?.stop()
              adjustment.commit(field, value, hold)
            }} />
        })}
      </View>
      {presets.length > 0 && <View style={styles.shortcuts}>
        {presets.map((target, index) => {
          const display = field === 'speed' && imperial ? format(target) : String(target)
          const selected = base === target
          const unavailable = blocked || selected
          return <Pressable key={target} accessibilityRole="button" accessibilityLabel={t(label) + ' ' + display + ' ' + unit}
            disabled={unavailable} accessibilityState={{ disabled: unavailable, selected }}
            onPress={() => adjustment.commit(field, target)}
            style={({ pressed }) => [styles.shortcut, index > 0 && styles.divider, pressed && styles.pressed]}>
            <Text style={[styles.digit, styles.level, numberStyle, selected && styles.selected]} numberOfLines={1}
              adjustsFontSizeToFit>{display}</Text>
          </Pressable>
        })}
      </View>}
    </View>
  </View>
}

export default function EquipmentControls({ machine, adjustment, imperial, pausedMetrics }: {
  machine: MachineType; adjustment: Adjustment; imperial?: boolean; pausedMetrics?: DeviceMetrics
}) {
  const context = useDevices()
  const device = context.devices[machine]
  const limits = controlRanges(machine, context)
  const { speed, incline, resistance } = pausedMetrics ?? device.metrics
  if (machine !== 'treadmill') {
    if (!limits.resistance) return null
    return <View style={styles.panel}>
      <Control label="阻力" range={limits.resistance} defaultStep={1} current={resistance}
        field="resistance" adjustment={adjustment} />
    </View>
  }

  if (!limits.speed && !limits.incline) return null
  const paired = device.treadmillProtocol === 'private'
  const validPair = Boolean(limits.speed && limits.incline && speed !== undefined && incline !== undefined)

  return <View style={styles.panel}>
    {limits.incline && <Control label="坡度" range={limits.incline} defaultStep={1} current={incline}
      disabled={!speed || (paired && !validPair)} field="incline" adjustment={adjustment} />}
    {limits.speed && <Control label="速度" range={limits.speed} defaultStep={0.1} current={speed} imperial={imperial}
      disabled={!speed || (paired && !validPair)} field="speed" adjustment={adjustment} />}
  </View>
}

const styles = StyleSheet.create({
  panel: { flex: 1, flexDirection: 'row', justifyContent: 'space-around' },
  column: { width: '39.75%', alignItems: 'center' },
  single: { width: '47%' },
  label: { color: '#fff', fontWeight: '500', textAlign: 'center', includeFontPadding: false, maxWidth: '100%' },
  unit: { color: colors.muted, fontWeight: '400' },
  grid: { position: 'absolute', bottom: 0, width: '100%', height: '71.7%',
    borderColor: colors.divider, borderWidth: 1, borderRadius: 13, overflow: 'hidden' },
  row: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  button: { flex: 1, height: '100%', justifyContent: 'center', alignItems: 'center', backgroundColor: colors.button },
  digit: { fontWeight: '700', textAlign: 'center', fontVariant: ['tabular-nums'], includeFontPadding: false },
  value: { flex: 1, color: colors.accent },
  shortcuts: { flex: 1, flexDirection: 'row', borderTopColor: colors.divider, borderTopWidth: 1 },
  shortcut: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  divider: { borderLeftWidth: 1, borderLeftColor: colors.divider },
  level: { color: colors.muted, maxWidth: '96%', fontWeight: '400' },
  selected: { color: colors.accent },
  pressed: { backgroundColor: colors.divider },
  disabled: { opacity: .42 },
})
