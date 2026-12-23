import { useCallback, useEffect, useRef, useState } from 'react'
import type { PinBinding, PinMachine, StrengthSet } from '../types'
import { canClosePinSet, EMPTY_PIN, resetPinSet, trackPinPacket } from '../utils/pinSet'
import { getBindingByPinId, removePinBinding, savePinBinding } from '../api'
import { PIN_NAME_PREFIX, PIN_SERVICE, PIN_STATE_CHAR, parsePinPacket } from '../ble/pin'
import { bleAdapter, type BleConnection, type BleDeviceRef } from '../platform/ble'
import type { BluetoothSearchRequest } from '../components/BluetoothSearchDialog'
import { hasFitBestDevicePicker } from '../platform/deviceRuntime'
import { isCancellation } from '../platform/cancellation'

export type PinStatus = 'idle' | 'scanning' | 'connecting' | 'connected' | 'failed'

export interface PinDevice {
  id: string
  name: string
  rssi: number
}

export type { PinLive } from '../utils/pinSet'

interface PinEvents {
  onConnected: (binding: PinBinding | null) => void
  onFirstRep: () => void
  onInterrupted: (sets: StrengthSet[]) => void
}

export function useSmartPin(machine: PinMachine | null, ownerId: string | null, events?: PinEvents) {
  const [status, setStatus] = useState<PinStatus>('idle')
  const [device, setDevice] = useState<PinDevice | null>(null)
  const [live, setLive] = useState(EMPTY_PIN)
  const [binding, setBinding] = useState<PinBinding | null>(null)
  const [searchRequest, setSearchRequest] = useState<BluetoothSearchRequest | null>(null)
  const connecting = useRef(false)

  const currentMachine = useRef(machine)
  const callbacks = useRef(events)
  const reading = useRef(EMPTY_PIN)
  const generation = useRef(0)
  /** 实时位移波形缓冲（cm，20Hz，保留最近 30s），供 WaveChart 直接绘制 */
  const waveRef = useRef<number[]>([])
  const gattRef = useRef<{ connection?: BleConnection; unsubscribe?: () => void }>({})

  const supported = bleAdapter.isSupported()

  useEffect(() => {
    // 通用入口先连接，选器械后沿用同一次订阅。
    currentMachine.current = machine
  }, [machine])

  useEffect(() => { callbacks.current = events }, [events])

  // 打开系统蓝牙选择器并连接插销
  const connect = useCallback(
    async (_id?: string) => {
      if (connecting.current || gattRef.current.connection) return
      if (!supported) {
        setStatus('failed')
        return
      }
      connecting.current = true
      const attempt = ++generation.current
      const stale = () => generation.current !== attempt
      setStatus('scanning')
      let connection: BleConnection | undefined
      try {
        const dev = hasFitBestDevicePicker ? await new Promise<BleDeviceRef | null>((resolve, reject) => {
          setSearchRequest({
            matches: (device) => [device.name, device.localName].some(name => name?.toUpperCase().includes(PIN_NAME_PREFIX)),
            deviceTypeLabel: () => '智能插销',
            finish: (selected, error) => {
              if (!stale()) setSearchRequest(null)
              if (error) reject(error)
              else resolve(selected)
            },
          })
        }) : await bleAdapter.requestDevice({
          services: [],
          optionalServices: [PIN_SERVICE],
          namePrefix: PIN_NAME_PREFIX,
        })
        if (stale()) return
        if (!dev) {
          setStatus('idle')
          return
        }
        setStatus('connecting')
        connection = await bleAdapter.connect(dev, () => {
          if (stale()) return
          generation.current++
          connecting.current = false
          gattRef.current.unsubscribe?.()
          gattRef.current = {}
          callbacks.current?.onInterrupted(reading.current.sets)
          reading.current = EMPTY_PIN
          waveRef.current = []
          setDevice(null)
          setBinding(null)
          setLive(EMPTY_PIN)
          setStatus('idle')
        })
        if (stale()) { await connection.disconnect(); return }
        const char = await connection.getCharacteristic(PIN_SERVICE, PIN_STATE_CHAR)
        if (stale()) { await connection.disconnect(); return }
        const unsubscribe = await char.startNotifications((bytes) => {
          if (stale()) return
          const p = parsePinPacket(bytes)
          if (!p) return
          const next = trackPinPacket(reading.current, p, currentMachine.current, Date.now())
          if (!reading.current.reps && next.reps) callbacks.current?.onFirstRep()
          reading.current = next
          setLive(next)
          const { posCm } = next
          const wave = waveRef.current
          if (wave.length || posCm > 0) {
            if (wave.at(-1) !== 0 || posCm > 0) wave.push(Math.min(50, posCm))
            if (wave.length > 600) wave.shift()
          }
        })

        if (stale()) { unsubscribe(); await connection.disconnect(); return }
        gattRef.current = { connection, unsubscribe }
        const binding = getBindingByPinId(dev.id, ownerId) ?? null
        setDevice({ id: dev.id, name: dev.name || dev.localName || PIN_NAME_PREFIX, rssi: dev.rssi ?? 0 })
        setBinding(binding)
        setStatus('connected')
        callbacks.current?.onConnected(binding)
      } catch (e) {
        if (connection) void connection.disconnect().catch(() => undefined)
        if (stale()) return
        gattRef.current.unsubscribe?.()
        gattRef.current = {}
        reading.current = EMPTY_PIN
        setLive(EMPTY_PIN)
        setDevice(null)
        if (isCancellation(e)) {
          setStatus('idle')
          return
        }
        console.warn('插销连接失败：', e)
        setStatus('failed')
      } finally {
        if (!stale()) connecting.current = false
      }
    },
    [ownerId, supported],
  )

  const disconnect = useCallback(() => {
    generation.current++
    connecting.current = false
    const g = gattRef.current
    if (g?.unsubscribe) {
      try { g.unsubscribe() } catch { /* ignore */ }
    }
    gattRef.current = {}
    if (g?.connection) void g.connection.disconnect().catch(() => undefined)
    reading.current = EMPTY_PIN
    waveRef.current = []
    setSearchRequest(null)
    setDevice(null)
    setBinding(null)
    setLive(EMPTY_PIN)
    setStatus('idle')
  }, [])

  useEffect(() => () => disconnect(), [disconnect])

  /** 清空当前组计数（开始新组时调用） */
  const resetReps = useCallback(() => {
    reading.current = resetPinSet(reading.current)
    waveRef.current = []
    setLive(reading.current)
  }, [])

  /** 同步取走未结算的有效组，防止手动结束与自动记录重复入账。 */
  const takeSets = useCallback((automatic = false) => {
    const current = reading.current
    if (!current.sets.length || (automatic && !canClosePinSet(current, Date.now()))) return []
    resetReps()
    return current.sets
  }, [resetReps])

  /** 将当前插销绑定到指定器械（覆盖旧绑定） */
  const bindTo = useCallback(
    async (machineId: string) => {
      if (!device || !gattRef.current.connection) return false
      const b: PinBinding = {
        pinId: device.id,
        pinName: device.name,
        machineId,
        boundAt: Date.now(),
      }
      const attempt = generation.current
      await savePinBinding(b, ownerId)
      if (attempt !== generation.current) return false
      setBinding(b)
      return true
    },
    [device, ownerId],
  )

  /** 解除当前插销与器械的绑定 */
  const unbind = useCallback(async () => {
    if (!device || !gattRef.current.connection) return false
    const attempt = generation.current
    await removePinBinding(device.id, ownerId)
    if (attempt !== generation.current) return false
    setBinding(null)
    return true
  }, [device, ownerId])

  return {
    supported,
    status,
    device,
    live,
    binding,
    waveRef,
    searchRequest,
    scan: connect,
    connect,
    disconnect,
    resetReps,
    takeSets,
    bindTo,
    unbind,
  }
}
