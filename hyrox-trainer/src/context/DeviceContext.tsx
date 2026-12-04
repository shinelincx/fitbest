import { parseTreadmillData, parseIndoorBikeData, parseRowerData } from '../../../fit-best-trainer/src/ble/ftms'
import { parseFtmsTreadmillRange } from '../../../fit-best-trainer/src/ble/ftmsControl'
import type { TreadmillRange } from '../../../fit-best-trainer/src/ble/privateTreadmill'
import { connectPrivate } from './privateBle'
import { cacheKey, isResistanceDisabled, matchBleRule, readMachineNavigation, validate } from '../../../fit-best-trainer/src/api/machineNavigationRules'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  FTMS_SERVICE, CONTROL_POINT, HEART_RATE_SERVICE, HEART_RATE_MEASUREMENT,
  adjustFtms, ftmsMeasurement, parseHeartRateData, startFtms, stopFtms, type DeviceMetrics, type DeviceType,
} from '../../../race-trainer-shared/ftms'

export type { DeviceMetrics, DeviceType } from '../../../race-trainer-shared/ftms'

export type ConnectStatus = 'idle' | 'connecting' | 'connected' | 'failed'

export type ControlField = 'speed' | 'incline' | 'resistance'

export interface DeviceState {
  type: DeviceType
  name: string
  status: ConnectStatus
  connected: boolean
  metrics: DeviceMetrics
  ranges: Partial<Record<ControlField, TreadmillRange>>
  choosing?: boolean
  running: boolean
  error?: string
}

const names: Record<DeviceType, string> = {
  treadmill: '智能跑步机',
  rower: '智能划船机',
  ski: '智能滑雪机',
  bike: '智能风扇车',
  sled: '智能雪橇',
  rep: '智能计数传感器',
  heartRate: '智能心率带',
}

const types = Object.keys(names) as DeviceType[]

function idle(type: DeviceType): DeviceState {
  return { type, name: names[type], status: 'idle', connected: false, metrics: {}, ranges: {}, running: false }
}

interface Connection {
  deviceId?: string
  server?: BluetoothRemoteGATTServer
  privateBle?: Awaited<ReturnType<typeof connectPrivate>>
  control?: BluetoothRemoteGATTCharacteristic
  release?: () => void
  collect: boolean
  mayBeRunning?: boolean
  starting?: Promise<boolean>
  stopping?: Promise<boolean>
}

interface DeviceContextValue {
  devices: Record<DeviceType, DeviceState>
  supported: boolean
  connectDevice: (type: DeviceType) => Promise<void>
  disconnectDevice: (type: DeviceType) => void
  startDevice: (type: DeviceType, reset?: boolean) => Promise<boolean>
  stopDevice: (type: DeviceType, pause?: boolean) => Promise<boolean>
  adjust: (type: DeviceType, field: ControlField, value: number) => Promise<void>
  resetAllDevices: () => void
}

const DeviceContext = createContext<DeviceContextValue | null>(null)

export function DeviceProvider({ children }: { children: ReactNode }) {
  const [devices, setDevices] = useState(() =>
    Object.fromEntries(types.map((type) => [type, idle(type)])) as Record<DeviceType, DeviceState>,
  )
  const connections = useRef<Partial<Record<DeviceType, Connection>>>({})
  const rules = useRef(readMachineNavigation())
  useEffect(() => {
    const controller = new AbortController()
    const base = import.meta.env.VITE_API_BASE?.trim() || '/fit-best/api/v1'
    void fetch(base.replace(/\/$/, '') + '/machine-navigation', { signal: controller.signal })
      .then(async response => {
        if (!response.ok) return
        const config = validate(await response.json())
        if (controller.signal.aborted) return
        rules.current = config
        localStorage.setItem(cacheKey, JSON.stringify(config))
      }).catch(() => { /* Cached rules remain usable offline. */ })
    return () => {
      controller.abort()
      const current = connections.current
      connections.current = {}
      for (const connection of Object.values(current)) {
        connection.release?.()
        connection.server?.disconnect()
      }
    }
  }, [])
  const supported = typeof navigator !== 'undefined' && Boolean(navigator.bluetooth?.requestDevice)

  const update = useCallback((type: DeviceType, patch: Partial<DeviceState>) => {
    setDevices((prev) => ({ ...prev, [type]: { ...prev[type], ...patch } }))
  }, [])

  const disconnectDevice = useCallback((type: DeviceType) => {
    const connection = connections.current[type]
    delete connections.current[type]
    connection?.release?.()
    if (connection?.server?.connected) connection.server.disconnect()
    update(type, idle(type))
  }, [update])

  const connectDevice = useCallback(async (type: DeviceType) => {
    if (connections.current[type]) return
    if (!supported) {
      update(type, { ...idle(type), status: 'failed', error: '当前浏览器不支持蓝牙连接' })
      return
    }

    const connection: Connection = { collect: type === 'heartRate' }
    connections.current[type] = connection
    update(type, { ...idle(type), status: 'connecting', choosing: true })
    try {
      const measurement = type === 'heartRate'
        ? { uuid: HEART_RATE_MEASUREMENT, parse: parseHeartRateData }
        : ftmsMeasurement(type)
      const serviceId = type === 'heartRate' ? HEART_RATE_SERVICE : FTMS_SERVICE
      const cardio = ['treadmill', 'bike', 'rower', 'ski'].includes(type)
      const patterns = rules.current?.bleRules.filter(rule => rule.machineType === type) ?? []
      const filters: BluetoothLEScanFilter[] = [{ services: [FTMS_SERVICE] }, { services: [0xfff0] }]
      for (const rule of patterns) {
        for (const pattern of rule.patterns.filter(Boolean)) {
          if (rule.match === 'prefix') filters.push({ namePrefix: pattern })
          if (rule.match === 'exact') filters.push({ name: pattern })
        }
      }
      const scan = type === 'treadmill' || patterns.some(rule => rule.match === 'contains') ? { acceptAllDevices: true } : { filters }
      const device = await navigator.bluetooth.requestDevice(cardio
        ? { ...scan, optionalServices: [FTMS_SERVICE, 0xfff0] }
        : { filters: [{ services: [serviceId] }] })
      if (connections.current[type] !== connection) return
      if (Object.values(connections.current).some(other => other !== connection && other.deviceId === device.id)) {
        throw new Error('这台器械已连接到其他训练项目')
      }
      update(type, { choosing: false })
      connection.deviceId = device.id
      const rule = matchBleRule(rules.current, device.name ?? '')
      if (cardio && rule && rule.machineType !== type) throw new Error('所选器械与当前训练项目不匹配')
      if (!device.gatt) throw new Error('GATT 不可用')
      const server = await device.gatt.connect()
      connection.server = server
      if (connections.current[type] !== connection) { server.disconnect(); return }
      function receive(patch: DeviceMetrics) {
        if (connections.current[type] !== connection || !connection.collect) return
        setDevices(prev => ({ ...prev, [type]: { ...prev[type], metrics: { ...prev[type].metrics, ...patch } } }))
      }
      let releaseData: (() => void) | undefined
      const disconnected = () => {
        if (connections.current[type] !== connection) return
        delete connections.current[type]
        connection.release?.()
        update(type, { status: 'failed', connected: false, running: false, error: '器械已断开，请重新连接' })
      }
      device.addEventListener('gattserverdisconnected', disconnected)
      connection.release = () => {
        device.removeEventListener('gattserverdisconnected', disconnected)
        releaseData?.()
        connection.privateBle?.dispose()
      }
      const reportRange = (field: ControlField, range: TreadmillRange) => {
        if (connections.current[type] !== connection || !cardio) return
        if (field === 'resistance' && isResistanceDisabled(rules.current, device.name ?? '')) return
        setDevices(prev => ({ ...prev, [type]: { ...prev[type], ranges: { ...prev[type].ranges, [field]: range } } }))
      }
      async function standard() {
        const service = await server.getPrimaryService(serviceId)
        const characteristic = await service.getCharacteristic(measurement.uuid)
        await characteristic.startNotifications()
        const notify = () => {
          if (!characteristic.value) return
          try {
            const parse = cardio ? ({ 0x2acd: parseTreadmillData, 0x2ad2: parseIndoorBikeData, 0x2ad1: parseRowerData } as const)[measurement.uuid as 0x2acd | 0x2ad2 | 0x2ad1] : undefined
            const metrics = parse ? parse(characteristic.value) : measurement.parse(characteristic.value)
            receive(metrics)
          }
          catch (error) { if (!(error instanceof RangeError)) console.warn('读取器械数据失败', error) }
        }
        characteristic.addEventListener('characteristicvaluechanged', notify)
        releaseData = () => characteristic.removeEventListener('characteristicvaluechanged', notify)
        if (type !== 'heartRate') {
          try {
            const control = await service.getCharacteristic(CONTROL_POINT)
            await control.startNotifications()
            connection.control = control
            if (cardio) {
              const fields: ControlField[] = type === 'treadmill' ? ['speed', 'incline'] : ['resistance']
              for (const field of fields) {
                try {
                  const characteristic = await service.getCharacteristic({ speed: 0x2ad4, incline: 0x2ad5, resistance: 0x2ad6 }[field])
                  const raw = await characteristic.readValue()
                  const range = parseFtmsTreadmillRange(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength), field)
                  if (range) reportRange(field, range)
                } catch { /* Each range is optional. */ }
              }
            }
          } catch { /* Some machines only broadcast measurements. */ }
        }
      }
      const proprietary = async () => {
        connection.privateBle = await connectPrivate(server, type === 'treadmill', receive, reportRange)
      }
      if (!cardio) await standard()
      else {
        const privateFirst = rule?.preferredProtocol === 'PRIVATE'
        try { await (privateFirst ? proprietary() : standard()) }
        catch (error) {
          if (!server.connected || connections.current[type] !== connection) throw error
          await (privateFirst ? standard() : proprietary())
        }
      }
      if (connections.current[type] !== connection) { connection.release(); return }
      update(type, { status: 'connected', connected: true, name: device.name || names[type] })
    } catch (error) {
      if (connections.current[type] !== connection) { connection.release?.(); return }
      disconnectDevice(type)
      if (error instanceof DOMException && error.name === 'NotFoundError' && !connection.deviceId) {
        update(type, { status: 'idle', error: '尚未选中器械。请重新搜索，在浏览器弹窗中选中设备并点击配对。' })
        return
      }
      update(type, { status: 'failed', error: error instanceof Error ? error.message : '器械连接失败，请重试' })
    }
  }, [disconnectDevice, supported, update])

  const startDevice = useCallback((type: DeviceType, reset = false): Promise<boolean> => {
    const connection = connections.current[type]
    if (!connection?.server?.connected || type === 'heartRate' || connection.stopping) return Promise.resolve(false)
    if (connection.starting) return connection.starting
    if (connection.collect) return Promise.resolve(true)
    update(type, { error: undefined, ...(reset ? { metrics: {} } : {}) })
    const job = Promise.resolve().then(async () => {
      try {
        if (connection.privateBle) {
          connection.mayBeRunning = true
          await connection.privateBle.control(reset ? 'start' : 'resume')
        } else if (connection.control) {
          connection.mayBeRunning = true
          await startFtms(connection.control, reset)
        }
      } catch {
        if (connections.current[type] === connection) {
          update(type, { error: '未能启动器械，请检查连接后重试' })
        }
        return false
      }
      if (connections.current[type] !== connection) return false
      connection.collect = true
      update(type, { running: true })
      return true
    }).finally(() => { connection.starting = undefined })
    connection.starting = job
    return job
  }, [update])

  const stopDevice = useCallback(async (type: DeviceType, pause = false): Promise<boolean> => {
    const connection = connections.current[type]
    if (!connection || type === 'heartRate') return true
    if (connection.starting) await connection.starting
    if (connection.stopping) return connection.stopping
    if (connections.current[type] !== connection) return false
    if (!connection.collect && !connection.mayBeRunning) return true
    const wasCollecting = connection.collect
    connection.collect = false
    const job = Promise.resolve().then(async () => {
      try {
        if (connection.privateBle) await connection.privateBle.control(pause ? 'pause' : 'stop')
        else if (connection.control) await stopFtms(connection.control, pause)
        connection.mayBeRunning = pause
        if (connections.current[type] !== connection) return false
        update(type, { running: false, error: undefined })
        return true
      } catch {
        if (connections.current[type] === connection) {
          connection.collect = wasCollecting
          update(type, { error: '未能确认器械停止，请在器械上停止' })
        }
        return false
      }
    }).finally(() => { connection.stopping = undefined })
    connection.stopping = job
    return job
  }, [update])

  async function adjust(type: DeviceType, field: ControlField, value: number) {
    const link = connections.current[type]
    const range = devices[type].ranges[field]
    if (!link?.server?.connected || !link.collect || link.stopping || !range) throw new Error('请在器械训练中调节')
    const steps = (value - range.min) / (range.step || 1)
    if (!Number.isFinite(value) || value < range.min || value > range.max || Math.abs(steps - Math.round(steps)) > 0.00001) throw new Error('请输入范围内的有效档位')
    if (link.privateBle) await link.privateBle.adjust(field, value)
    else if (link.control) await adjustFtms(link.control, field, value)
    else throw new Error('当前器械不支持远程调节')
  }

  const resetAllDevices = useCallback(() => {
    for (const type of types) {
      if (type === 'heartRate') continue
      if (connections.current[type]) void stopDevice(type)
      update(type, { metrics: {}, running: false })
    }
  }, [stopDevice, update])

  return (
    <DeviceContext.Provider value={{ devices, adjust, supported, connectDevice, disconnectDevice, startDevice, stopDevice, resetAllDevices }}>
      {children}
    </DeviceContext.Provider>
  )
}

export function useDevices() {
  const context = useContext(DeviceContext)
  if (!context) throw new Error('useDevices 必须位于 DeviceProvider 中')
  return context
}
