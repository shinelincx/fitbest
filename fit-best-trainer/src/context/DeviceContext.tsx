import {
  createContext,
  useContext,
  useState,
  useRef,
  useEffect,
  useCallback,
  type ReactNode,
} from 'react'
import i18n from '../i18n'
import BluetoothSearchDialog, { type BluetoothSearchRequest } from '../components/BluetoothSearchDialog'
import { identifyDevice } from '../ble/identify'
import { MACHINE_MAP } from '../mock/data'
import { fetchMachineNavigation, isResistanceDisabled, matchBleRule, readMachineNavigation, type MachineNavigation } from '../api/machineNavigation'
import { CARDIO_DATA_REQUEST, CARDIO_LIMIT_REQUEST, CARDIO_STATUS_REQUEST, parsePrivateCardioPacket, privateCardioControl, privateCardioResistance } from '../ble/privateCardio'
import { privateMachineSamples, type PrivateMachineSamples } from '../ble/privateMachineSamples'
import { recordBluetoothName } from '../utils/recordBluetoothName'
import {
  parsePrivateTreadmillCountdown, parsePrivateTreadmillData, parsePrivateTreadmillLimits, privateTreadmillControl, privateTreadmillSetTargets,
  selectPrivateTreadmillCharacteristics, TREADMILL_INCLINE_RANGE_REQUEST, TREADMILL_SPEED_RANGE_REQUEST,
  TREADMILL_TELEMETRY_REQUEST, type TreadmillLimits, type TreadmillRange,
} from '../ble/privateTreadmill'
import { parseFtmsTreadmillRange, sendFtmsControl } from '../ble/ftmsControl'
import { confirmTreadmillStart, type TreadmillStart } from '../ble/treadmillStart'
import { bleAdapter, type BleCharacteristic, type BleConnection, type BleDeviceRef } from '../platform/ble'
import { normalizeUuid } from '../platform/ble/uuid'
import { advertisesHeartRate, HEART_RATE_SERVICE, heartRateExpiry, subscribeHeartRate } from '../ble/heartRate'
import { hasFitBestDevicePicker, subscribeDeviceForeground } from '../platform/deviceRuntime'
import {
  parseClimberData,
  parseCrossTrainerData,
  parseIndoorBikeData,
  parseRowerData,
  parseTreadmillData,
  type DeviceMetrics,
} from '../ble/ftms'
export type { DeviceMetrics } from '../ble/ftms'
import {
  ThinkFitConsole,
  TF_SERVICE,
  TF_NOTIFY,
  TF_WRITE,
  type TfDeviceInfo,
  type TfProgramSegment,
} from '../ble/thinkfit'

// 器械类型
export type DeviceType =
  | 'treadmill'
  | 'rower'
  | 'ski'
  | 'bike'
  | 'spin'
  | 'elliptical'
  | 'upright'
  | 'stair'
  | 'sled'
  | 'rep'
  | 'heartRate'

export type ConnectStatus = 'idle' | 'scanning' | 'connecting' | 'connected' | 'failed'

function connectionHint(error: unknown) {
  if (error && typeof error === 'object' && 'androidErrorCode' in error && error.androidErrorCode === 133) {
    return i18n.t('蓝牙连接未建立（133），请靠近器械，断开其他连接后重试。')
  }
}

export interface DeviceState extends PrivateMachineSamples {
  type: DeviceType
  deviceId?: string
  bluetoothName?: string
  name: string
  status: ConnectStatus
  connected: boolean
  metrics: DeviceMetrics
  treadmillLimits?: TreadmillLimits
  treadmillProtocol?: 'private' | 'ftms'
  privateCardio?: boolean
  resistanceRange?: TreadmillRange
  resistanceSample?: { value: number; privateCardio: boolean }
  running: boolean // 器械是否已启动（开始训练）
}

export interface FoundDevice {
  id: string
  name: string
}

interface GattRef {
  starting?: TreadmillStart
  connection?: BleConnection
  controlPoint?: BleCharacteristic
  unsubscribeData?: () => void
  console?: ThinkFitConsole
  privateTreadmill?: ThinkFitConsole
  privateCardio?: ThinkFitConsole
  resistanceRange?: TreadmillRange
  treadmillLimits?: TreadmillLimits
}

/** ThinkFit 车表状态（FFF0 私有协议） */
export interface ConsoleState {
  ready: boolean
  busy: boolean
  info: TfDeviceInfo | null
  bleName: string | null
  cache: number[] | null
  error: string | null
}

interface DeviceContextValue {
  machineNavigation: MachineNavigation | null
  devices: Record<DeviceType, DeviceState>
  supported: boolean
  /** 打开系统蓝牙选择器并连接该类型设备 */
  scanDevices: (type: DeviceType) => void
  /** 全局搜索：不预选类型，选中后自动识别器械类型 */
  allFound: FoundDevice[]
  allScanning: boolean
  allError: string | null
  scanAllDevices: (acceptAll?: boolean, allowed?: readonly DeviceType[]) => Promise<DeviceType | null>
  connectForQuickStart: (type: DeviceType) => Promise<'connected' | 'cancelled' | { error: string }>
  connectDevice: (type: DeviceType, deviceId?: string, namePrefix?: string, exactName?: boolean | 'case-sensitive') => Promise<boolean>
  disconnectDevice: (type: DeviceType) => void
  startDevice: (type: DeviceType, reset?: boolean, onCountdown?: (seconds: number) => void, signal?: AbortSignal) => Promise<void>
  stopDevice: (type: DeviceType, pause?: boolean, expectedDeviceId?: string) => Promise<void>
  setTreadmillTargets: (speed: number, incline: number, canSend?: () => boolean) => Promise<void>
  setFtmsTreadmillTarget: (field: 'speed' | 'incline', value: number, canSend?: () => boolean) => Promise<void>
  setResistanceTarget: (type: DeviceType, value: number, canSend?: () => boolean) => Promise<void>
  resetAllDevices: () => void
  /** ThinkFit 车表（FFF0 协议）状态与操作 */
  consoles: Partial<Record<DeviceType, ConsoleState>>
  consoleRead: (type: DeviceType) => Promise<void>
  consoleRename: (type: DeviceType, name: string) => Promise<boolean>
  consoleSetConfig: (type: DeviceType, info: TfDeviceInfo) => Promise<void>
  consoleSetProgram: (type: DeviceType, programId: number, segments: TfProgramSegment[]) => Promise<void>
  consoleLcdTest: (type: DeviceType, mode: 'all' | 'leak') => Promise<void>
  consoleDisableSleep: (type: DeviceType) => Promise<void>
  consoleNudgeMotor: (type: DeviceType, direction: 'left' | 'right') => Promise<void>
  consoleReadCache: (type: DeviceType) => Promise<void>
}

const DeviceContext = createContext<DeviceContextValue | null>(null)

// FTMS BLE UUID
const FTMS_SERVICE = '1826'
const TREADMILL_DATA = '2acd'
const CROSS_TRAINER_DATA = '2ace'
const STAIR_CLIMBER_DATA = '2ad0'
const ROWER_DATA = '2ad1'
const INDOOR_BIKE_DATA = '2ad2'
const CONTROL_POINT = '2ad9' // Fitness Machine Control Point

// FTMS Control Point opcodes
const CP_REQUEST_CONTROL = 0x00
const CP_START = 0x07
const CP_STOP = 0x08

const DEFAULT_NAMES: Record<DeviceType, string> = {
  treadmill: '智能跑步机',
  rower: '智能划船机',
  ski: '智能滑雪机',
  bike: '智能风扇车',
  spin: '智能动感单车',
  elliptical: '智能椭圆机',
  upright: '智能健身车',
  stair: '智能楼梯机',
  sled: '智能雪橇',
  rep: '智能计数传感器',
  heartRate: '智能心率带',
}

function initialDevices(): Record<DeviceType, DeviceState> {
  const all = Object.keys(DEFAULT_NAMES) as DeviceType[]
  return all.reduce((acc, type) => {
    acc[type] = {
      type,
      name: i18n.t(DEFAULT_NAMES[type]),
      status: 'idle',
      connected: false,
      metrics: {},
      running: false,
    }
    return acc
  }, {} as Record<DeviceType, DeviceState>)
}

export function DeviceProvider({ children, disconnectOnUnmount = false }: {
  children: ReactNode
  disconnectOnUnmount?: boolean
}) {
  const [machineNavigation, setMachineNavigation] = useState(readMachineNavigation)
  const navigationRef = useRef(machineNavigation)
  const refreshNavigation = useCallback(async () => {
    try {
      const config = await fetchMachineNavigation()
      navigationRef.current = config
      setMachineNavigation(config)
      return config
    } catch (error) {
      console.warn('器械导航配置读取失败：', error)
      return navigationRef.current
    }
  }, [])
  useEffect(() => { void refreshNavigation() }, [refreshNavigation])
  const [devices, setDevices] = useState<Record<DeviceType, DeviceState>>(initialDevices)
  const gattRefs = useRef<Record<string, GattRef>>({})
  const connectingIds = useRef(new Set<string>())
  const isInUse = useCallback(({ id }: BleDeviceRef) =>
    connectingIds.current.has(id) || Object.values(gattRefs.current).some(gatt => gatt.connection?.device.id === id), [])
  const disconnecting = useRef<Partial<Record<DeviceType, Promise<void>>>>({})
  const treadmillSteps = useRef<{ time: number; count: number } | null>(null)

  const supported = bleAdapter.isSupported()

  const updateMetrics = useCallback((type: DeviceType, patch: Partial<DeviceMetrics>, privateCardio = false, samples?: PrivateMachineSamples) => {
    if (type === 'treadmill' && patch.elapsedTime !== undefined && patch.strokeCount !== undefined) {
      const next = { time: patch.elapsedTime, count: patch.strokeCount }
      const previous = treadmillSteps.current
      if (!previous || next.time < previous.time || next.count < previous.count) {
        treadmillSteps.current = next
        patch = { ...patch, cadence: undefined }
      } else if (next.time - previous.time >= 2) {
        treadmillSteps.current = next
        patch = { ...patch, cadence: Math.round((next.count - previous.count) * 60 / (next.time - previous.time)) }
      }
    }
    // Cumulative metrics retain the last resistance even on unrelated packets.
    // A fresh object distinguishes a new reading, including a repeated level.
    const sample = patch.resistance !== undefined && Number.isFinite(patch.resistance)
      ? { value: patch.resistance, privateCardio } : undefined
    setDevices((prev) => ({
      ...prev,
      [type]: {
        ...prev[type], ...samples, metrics: { ...prev[type].metrics, ...patch },
        running: samples?.statusSample?.state === 'stopped' ? false : prev[type].running,
        resistanceSample: sample ?? prev[type].resistanceSample,
      },
    }))
  }, [])

  const setStatus = useCallback((type: DeviceType, status: ConnectStatus) => {
    setDevices((prev) => ({
      ...prev,
      [type]: {
        ...prev[type], status, connected: status === 'connected',
        metrics: type === 'heartRate' && status === 'failed' ? {} : prev[type].metrics,
      },
    }))
  }, [])

  const disconnectDevice = useCallback((type: DeviceType) => {
    if (type === 'treadmill') treadmillSteps.current = null
    const id = String(type)
    const gatt = gattRefs.current[id]
    gatt?.starting?.cancel()
    if (gatt?.console) {
      try { gatt.console.dispose() } catch { /* ignore */ }
    }
    if (gatt?.unsubscribeData) {
      try { gatt.unsubscribeData() } catch { /* ignore */ }
    }
    delete gattRefs.current[id]
    if (gatt?.connection) {
      const pending = gatt.connection.disconnect().catch(() => undefined).finally(() => {
        if (disconnecting.current[type] === pending) delete disconnecting.current[type]
      })
      disconnecting.current[type] = pending
    }
    setConsoles((prev) => {
      if (!prev[type]) return prev
      const next = { ...prev }
      delete next[type]
      return next
    })
    setDevices((prev) => ({
      ...prev,
      [type]: { ...prev[type], deviceId: undefined, bluetoothName: undefined, status: 'idle', connected: false, metrics: {}, treadmillLimits: undefined,
        treadmillProtocol: undefined, privateCardio: undefined, statusSample: undefined, counterSample: undefined,
        resistanceRange: undefined, resistanceSample: undefined, running: false, name: i18n.t(DEFAULT_NAMES[type]) },
    }))
  }, [])

  useEffect(() => {
    const checkConnections = () => {
      Object.entries(gattRefs.current).forEach(([id, gatt]) => {
        if (!gatt.connection) return
        void gatt.connection.isConnected().then((connected) => {
          if (!connected && gattRefs.current[id] === gatt) disconnectDevice(id as DeviceType)
        })
      })
    }
    return subscribeDeviceForeground(checkConnections)
  }, [disconnectDevice])

  // ===== 全局搜索（真实蓝牙设备选择器）=====
  const [allFound, setAllFound] = useState<FoundDevice[]>([])
  const [allScanning, setAllScanning] = useState(false)
  const [allError, setAllError] = useState<string | null>(null)

  // ===== ThinkFit 车表（FFF0 私有协议）=====
  const [consoles, setConsoles] = useState<Partial<Record<DeviceType, ConsoleState>>>({})

  const patchConsole = useCallback((type: DeviceType, patch: Partial<ConsoleState>) => {
    setConsoles((prev) => ({
      ...prev,
      [type]: {
        ready: true,
        busy: false,
        info: null,
        bleName: null,
        cache: null,
        error: null,
        ...prev[type],
        ...patch,
      },
    }))
  }, [])

  const refreshConsoleInfo = useCallback(
    async (type: DeviceType) => {
      const client = gattRefs.current[String(type)]?.console
      if (!client) return
      patchConsole(type, { busy: true, error: null })
      try {
        const [info, bleName] = await Promise.all([client.getDeviceInfo(), client.getBleName()])
        patchConsole(type, { info, bleName, error: null })
      } catch (e) {
        patchConsole(type, { error: e instanceof Error ? e.message : i18n.t('读取车表信息失败') })
      } finally {
        patchConsole(type, { busy: false })
      }
    },
    [patchConsole],
  )

  /** 统一的车表指令执行：处理忙碌态与错误提示 */
  const runConsole = useCallback(
    async <T,>(type: DeviceType, task: (client: ThinkFitConsole) => Promise<T>): Promise<T | undefined> => {
      const client = gattRefs.current[String(type)]?.console
      if (!client) {
        patchConsole(type, { error: i18n.t('未连接 ThinkFit 车表') })
        return undefined
      }
      patchConsole(type, { busy: true, error: null })
      try {
        return await task(client)
      } catch (e) {
        patchConsole(type, { error: e instanceof Error ? e.message : i18n.t('车表指令执行失败') })
        return undefined
      } finally {
        patchConsole(type, { busy: false })
      }
    },
    [patchConsole],
  )

  const consoleRead = useCallback(
    async (type: DeviceType) => {
      await refreshConsoleInfo(type)
    },
    [refreshConsoleInfo],
  )

  const consoleRename = useCallback(
    async (type: DeviceType, name: string) => {
      const ok = await runConsole(type, (c) => c.setBleName(name))
      if (ok) patchConsole(type, { bleName: name })
      return ok ?? false
    },
    [runConsole, patchConsole],
  )

  const consoleSetConfig = useCallback(
    async (type: DeviceType, info: TfDeviceInfo) => {
      await runConsole(type, async (c) => {
        await c.setDeviceInfo(info)
        patchConsole(type, { info })
      })
    },
    [runConsole, patchConsole],
  )

  const consoleSetProgram = useCallback(
    async (type: DeviceType, programId: number, segments: TfProgramSegment[]) => {
      await runConsole(type, (c) => c.setProgram(programId, segments))
    },
    [runConsole],
  )

  const consoleLcdTest = useCallback(
    async (type: DeviceType, mode: 'all' | 'leak') => {
      await runConsole(type, (c) => c.lcdTest(mode))
    },
    [runConsole],
  )

  const consoleDisableSleep = useCallback(
    async (type: DeviceType) => {
      await runConsole(type, (c) => c.disableSleep())
    },
    [runConsole],
  )

  const consoleNudgeMotor = useCallback(
    async (type: DeviceType, direction: 'left' | 'right') => {
      await runConsole(type, (c) => c.nudgeMotor(direction))
    },
    [runConsole],
  )

  const consoleReadCache = useCallback(
    async (type: DeviceType) => {
      const cache = await runConsole(type, (c) => c.readHistoryCache())
      if (cache) patchConsole(type, { cache })
    },
    [runConsole, patchConsole],
  )

  const [searchRequest, setSearchRequest] = useState<BluetoothSearchRequest | null>(null)
  const pendingSearch = useRef<BluetoothSearchRequest['finish'] | null>(null)
  const pendingConnections = useRef(new Set<() => void>())
  const closed = useRef(false)
  useEffect(() => {
    closed.current = false
    if (!disconnectOnUnmount) return
    const connecting = pendingConnections.current
    const connected = gattRefs.current
    return () => {
      closed.current = true
      // The dialog stops its own scan on unmount. Settle the waiting caller too.
      pendingSearch.current?.(null)
      for (const cancel of connecting) cancel()
      for (const type of Object.keys(connected)) disconnectDevice(type as DeviceType)
    }
  }, [disconnectOnUnmount, disconnectDevice])

  // Web Bluetooth 需要用户手势；原生端用应用内列表展示扫描结果。
  const pickDevice = useCallback(
    async (type: DeviceType | 'all', { namePrefix, acceptAll = false, exactName = false, quickStart = false, allowed, connectHeart }: {
      connectHeart?: BluetoothSearchRequest['connectHeart']
      allowed?: readonly DeviceType[]
      namePrefix?: string; acceptAll?: boolean; exactName?: boolean | 'case-sensitive'; quickStart?: boolean
    } = {}): Promise<BleDeviceRef | null> => {
      if (closed.current) return null
      void refreshNavigation()
      if (!supported) {
        if (type !== 'all') setStatus(type, 'failed')
        return null
      }
      if (hasFitBestDevicePicker) {
        if (pendingSearch.current) return null
        const identify = (name: string) => matchBleRule(navigationRef.current, name)?.machineType ?? identifyDevice(name)
        return new Promise<BleDeviceRef | null>((resolve, reject) => {
          const finish: BluetoothSearchRequest['finish'] = (device, error) => {
            if (pendingSearch.current !== finish) return
            pendingSearch.current = null
            if (!closed.current) setSearchRequest(null)
            if (error) reject(error)
            else resolve(device)
          }
          pendingSearch.current = finish
          setSearchRequest({
            quickStart,
            heartRate: type === 'heartRate',
            connectHeart,
            isInUse: exactName ? undefined : isInUse,
            allowUnfiltered: type === 'treadmill' && !exactName,
            autoSelect: exactName && Boolean(namePrefix),
            deviceTypeLabel: (device) => {
              if (type === 'heartRate') return '心率带'
              const kind = identify(device.name ?? '')
              if (kind === 'pin') return '智能插销'
              return kind ? MACHINE_MAP[kind].name : undefined
            },
            matches: (device, services) => {
              const name = device.name ?? ''
              if (exactName === 'case-sensitive' && namePrefix) return name === namePrefix || device.localName === namePrefix
              if (exactName && namePrefix) return name.trim().toLowerCase() === namePrefix.toLowerCase()
              if (type === 'heartRate') return advertisesHeartRate(services)
              const advertised = services.map(normalizeUuid)
              const kind = identify(name)
              if (type === 'all') return kind !== null && kind !== 'pin' && (!allowed || allowed.includes(kind))
              return kind === type || Boolean(namePrefix && name.startsWith(namePrefix)) ||
                (!kind && (advertised.includes(normalizeUuid(FTMS_SERVICE)) ||
                  advertised.includes(normalizeUuid(TF_SERVICE))))
            },
            finish,
          })
        })
      }
      if (type === 'heartRate') {
        return bleAdapter.requestDevice({
          services: [HEART_RATE_SERVICE],
          optionalServices: [HEART_RATE_SERVICE],
          namePrefix,
        })
      }
      if (acceptAll || (type === 'treadmill' && !namePrefix)) {
        // 兜底：不按广播过滤，列出附近全部 BLE 设备（部分固件不广播服务 UUID）
        return bleAdapter.requestDevice({
          services: [],
          optionalServices: [FTMS_SERVICE, TF_SERVICE, HEART_RATE_SERVICE],
          acceptAll: true,
        })
      }
      return bleAdapter.requestDevice({
        services: [FTMS_SERVICE, TF_SERVICE],
        optionalServices: [FTMS_SERVICE, TF_SERVICE, HEART_RATE_SERVICE],
        namePrefix,
      })
    },
    [supported, setStatus, refreshNavigation, isInUse],
  )

  // 绑定已选中的设备：订阅真实通知、建立连接引用
  const attachDevice = useCallback(
    async (type: DeviceType, device: BleDeviceRef) => {
      if (closed.current) throw new Error('BLE session closed')
      if (gattRefs.current[type]?.connection?.device.id === device.id) return
      if (isInUse(device)) throw new Error('BLE device already in use')
      connectingIds.current.add(device.id)
      setStatus(type, 'connecting')
      let connection: BleConnection | undefined
      let consoleClient: ThinkFitConsole | undefined
      let unsubscribeData: (() => void) | undefined
      let readsPrivateTelemetry = false
      let resistanceRange: TreadmillRange | undefined
      let confirmCardioProtocol: (() => void) | undefined
      const treadmillLimits: TreadmillLimits = {}
      let useWriteResponse = false
      let supportsConsoleConfiguration = true
      let connectionLost = false
      let privateNotificationsFailed = false
      let ftmsNotificationsFailed = false
      function notificationFailed(channel: 'private' | 'ftms') {
        if (channel === 'private') privateNotificationsFailed = true
        else ftmsNotificationsFailed = true
        // A secondary configuration channel can fail while the active data channel still works.
        if (connectionLost || readsPrivateTelemetry !== (channel === 'private')) return
        if (connection && gattRefs.current[type]?.connection === connection) {
          disconnectDevice(type)
          setStatus(type, 'failed')
        }
      }
      const expiry = heartRateExpiry(() => {
        if (!connectionLost && (!gattRefs.current[type] || gattRefs.current[type].connection === connection)) {
          updateMetrics(type, { heartRate: undefined })
        }
      })
      function reportMachine(patch: Partial<DeviceMetrics>, privateCardio = false, samples?: PrivateMachineSamples) {
        if (connectionLost) return
        expiry.update(patch.heartRate)
        updateMetrics(type, patch, privateCardio, samples)
      }
      // Native connect and notification setup can finish after the account has left.
      // Release what is already available, then any late handles in the catch path.
      let disconnected = false
      function cancelSetup() {
        connectionLost = true
        expiry.stop()
        try { consoleClient?.dispose() } catch { /* already closed */ }
        consoleClient = undefined
        try { unsubscribeData?.() } catch { /* already closed */ }
        unsubscribeData = undefined
        if (connection && !disconnected) {
          disconnected = true
          void connection.disconnect().catch(() => undefined)
        }
      }
      function ensureOpen() {
        if (closed.current) throw new Error('BLE session closed')
      }
      pendingConnections.current.add(cancelSetup)
      try {
        await disconnecting.current[type]
        ensureOpen()
        connection = await bleAdapter.connect(device, () => {
          connectionLost = true
          if (connection && gattRefs.current[type]?.connection === connection) disconnectDevice(type)
        }, () => closed.current || connectionLost)
        ensureOpen()

        // 心率带走 Heart Rate Service
        if (type === 'heartRate') {
          unsubscribeData = await subscribeHeartRate(connection, heartRate => {
            if (!connectionLost) updateMetrics('heartRate', { heartRate })
          }, () => {
            connectionLost = true
            if (gattRefs.current.heartRate?.connection === connection) {
              disconnectDevice('heartRate')
              setStatus('heartRate', 'failed')
            }
          })
          if (connectionLost) throw new Error('BLE connection ended during setup')
          gattRefs.current[String(type)] = { connection, unsubscribeData }
          setDevices((prev) => ({
            ...prev,
            [type]: { ...prev[type], deviceId: device.id, status: 'connected', connected: true, name: device.name || prev[type].name },
          }))
          return
        }

        // 旧版跑步机按特征属性发现私有协议通道。
        try {
          const pair = selectPrivateTreadmillCharacteristics(await connection.listCharacteristics(TF_SERVICE))
          if (!pair) throw new Error('Private characteristics unavailable')
          if (pair) {
            supportsConsoleConfiguration = normalizeUuid(pair.notify.uuid) === normalizeUuid(TF_NOTIFY) &&
              normalizeUuid(pair.write.uuid) === normalizeUuid(TF_WRITE)
          }
          const notifyChar = await connection.getCharacteristic(TF_SERVICE, pair?.notify.uuid ?? TF_NOTIFY)
          const writeChar = await connection.getCharacteristic(TF_SERVICE, pair?.write.uuid ?? TF_WRITE)
          ensureOpen()
          useWriteResponse = Boolean(pair?.write.properties.write && !pair.write.properties.writeWithoutResponse)
          consoleClient = new ThinkFitConsole({
            subscribe: (listener) => notifyChar.startNotifications((bytes) => {
              if (readsPrivateTelemetry && type === 'treadmill') {
                const metrics = parsePrivateTreadmillData(bytes)
                if (bytes[0] === 0x02 && bytes[1] === 0x51) {
                  const frame = {
                    ...metrics,
                    privateTreadmillActive: Boolean(metrics && bytes[2] === 0x03),
                    privateTreadmillCountdown: parsePrivateTreadmillCountdown(bytes),
                  }
                  reportMachine(frame, false, privateMachineSamples(bytes, true, metrics))
                  const current = gattRefs.current.treadmill
                  if (!connectionLost && current && current.connection === connection) current.starting?.report(frame)
                }
                const limits = parsePrivateTreadmillLimits(bytes)
                if (limits) {
                  Object.assign(treadmillLimits, limits)
                  setDevices((previous) => ({
                    ...previous,
                    treadmill: { ...previous.treadmill, treadmillLimits: { ...treadmillLimits } },
                  }))
                }
              } else if (readsPrivateTelemetry) {
                const packet = parsePrivateCardioPacket(bytes)
                if (packet) {
                  confirmCardioProtocol?.()
                  const samples = privateMachineSamples(bytes, false, packet.metrics)
                  if (packet.metrics) reportMachine(packet.metrics, bytes[1] === 0x42, samples)
                  else if (!connectionLost && samples?.statusSample) {
                    // A stop-only notification has no telemetry. Keep the last metrics intact.
                    setDevices(prev => ({ ...prev, [type]: { ...prev[type], ...samples, running: false } }))
                  }
                  if (packet.maxResistance !== undefined && packet.maxResistance > 0) {
                    resistanceRange = { min: 0, max: packet.maxResistance, step: 1 }
                    const active = gattRefs.current[type]
                    if (active && active.connection === connection) active.resistanceRange = resistanceRange
                    setDevices((previous) => ({ ...previous, [type]: { ...previous[type], resistanceRange } }))
                  }
                }
              }
              listener(bytes)
            }, () => notificationFailed('private')),
            writeWithoutResponse: async (bytes) => {
              ensureOpen()
              if (connectionLost || privateNotificationsFailed) throw new Error('Private channel unavailable')
              if (bytes !== TREADMILL_TELEMETRY_REQUEST || !writeChar.writeWithResponse) {
                if (readsPrivateTelemetry && useWriteResponse && writeChar.writeWithResponse) {
                  return writeChar.writeWithResponse(bytes)
                }
                return writeChar.writeWithoutResponse(bytes)
              }
              if (!useWriteResponse) {
                try {
                  return await writeChar.writeWithoutResponse(bytes)
                } catch {
                  useWriteResponse = true
                }
              }
              return writeChar.writeWithResponse(bytes)
            },
          })
        } catch {
          // 非 ThinkFit 车表，继续走标准 FTMS
        }

        const config = navigationRef.current ?? await refreshNavigation()
        ensureOpen()
        const preference = matchBleRule(config, device.name ?? '', type)?.preferredProtocol
        const usePrivateFirst = preference === 'PRIVATE'
        const probePrivate = async (client: ThinkFitConsole) => {
          if (privateNotificationsFailed) throw new Error('Private notifications unavailable')
          readsPrivateTelemetry = true
          let timer: ReturnType<typeof setTimeout> | undefined
          try {
            if (type === 'treadmill') await client.send(TREADMILL_TELEMETRY_REQUEST)
            else {
              const response = new Promise<void>((resolve, reject) => {
                confirmCardioProtocol = resolve
                timer = setTimeout(() => reject(new Error('Private cardio reply unavailable')), 2000)
              })
              await Promise.all([response, client.send(CARDIO_STATUS_REQUEST)])
            }
            if (privateNotificationsFailed) throw new Error('Private notifications unavailable')
          } catch (error) {
            readsPrivateTelemetry = false
            throw error
          } finally {
            clearTimeout(timer)
            confirmCardioProtocol = undefined
          }
        }
        if (usePrivateFirst && consoleClient) {
          try { await probePrivate(consoleClient) } catch (error) { console.warn('首选私有通道不可用，尝试 FTMS：', error) }
          ensureOpen()
        }
        // 2) 标准 FTMS 实时数据
        let controlPoint: BleCharacteristic | undefined
        try {
          const charMap: Record<DeviceType, string> = {
            treadmill: TREADMILL_DATA,
            rower: ROWER_DATA,
            ski: ROWER_DATA,
            bike: INDOOR_BIKE_DATA,
            spin: INDOOR_BIKE_DATA,
            upright: INDOOR_BIKE_DATA,
            elliptical: CROSS_TRAINER_DATA,
            stair: STAIR_CLIMBER_DATA,
            sled: ROWER_DATA,
            rep: ROWER_DATA,
            heartRate: ROWER_DATA, // 不会走到这里
          }
          if (!readsPrivateTelemetry && connection.hasService(FTMS_SERVICE)) {
            const characteristics = await connection.listCharacteristics(FTMS_SERVICE)
            const stepClimber = type === 'stair' && !characteristics.some(({ uuid }) => normalizeUuid(uuid) === normalizeUuid(STAIR_CLIMBER_DATA))
            const dataUuid = stepClimber ? '2acf' : charMap[type]
            const data = characteristics.find(({ uuid }) => normalizeUuid(uuid) === normalizeUuid(dataUuid))
            if (!data?.properties.notify && !data?.properties.indicate) throw new Error('FTMS notifications unavailable')
            const dataChar = await connection.getCharacteristic(FTMS_SERVICE, dataUuid)
            ensureOpen()
            unsubscribeData = await dataChar.startNotifications((bytes) => {
              const parsed = type === 'treadmill'
                ? parseTreadmillData(bytes)
                : type === 'bike' || type === 'spin' || type === 'upright'
                  ? parseIndoorBikeData(bytes)
                : type === 'elliptical' ? parseCrossTrainerData(bytes)
                  : type === 'stair' ? parseClimberData(bytes, stepClimber) : parseRowerData(bytes)
              reportMachine(parsed)
            }, () => notificationFailed('ftms'))
            ensureOpen()
            try {
              if (characteristics.some(({ uuid, properties }) => normalizeUuid(uuid) === normalizeUuid(CONTROL_POINT) &&
                properties.write && (properties.indicate || properties.notify))) {
                controlPoint = await connection.getCharacteristic(FTMS_SERVICE, CONTROL_POINT)
              }
            } catch {
              // 部分器械不暴露 Control Point，降级为仅读取数据
            }
          }
        } catch {
          // 没有可订阅的 FTMS 数据特征时，检查私有通道。
        }
        ensureOpen()
        if (ftmsNotificationsFailed && unsubscribeData) {
          unsubscribeData()
          unsubscribeData = undefined
          controlPoint = undefined
        }
        if (!unsubscribeData) {
          // 无 FTMS：ThinkFit 车表仅提供配置能力时也能保持连接
          if (!consoleClient) {
            throw new Error('未找到可用的器械服务')
          }
          {
            const client = consoleClient
            if (!readsPrivateTelemetry) {
              if (usePrivateFirst) throw new Error('未找到可用的器械数据通道')
              await probePrivate(client)
              ensureOpen()
            }
            let pending = false
            let tick = 0
            const timer = setInterval(() => {
              if (pending) return
              pending = true
              tick += 1
              const request = type !== 'treadmill'
                ? tick % 8 === 1 && !resistanceRange ? CARDIO_LIMIT_REQUEST : tick % 2 === 0 ? CARDIO_STATUS_REQUEST : CARDIO_DATA_REQUEST
                : tick % 8 === 1 && !treadmillLimits.speed ? TREADMILL_SPEED_RANGE_REQUEST
                : tick % 8 === 3 && !treadmillLimits.incline ? TREADMILL_INCLINE_RANGE_REQUEST
                  : TREADMILL_TELEMETRY_REQUEST
              void client.send(request).catch((error) => {
                console.warn('跑步机数据读取失败：', error)
              }).finally(() => { pending = false })
            }, 250)
            unsubscribeData = () => {
              readsPrivateTelemetry = false
              clearInterval(timer)
            }
          }
        }

        if (type !== 'treadmill' && controlPoint) {
          try {
            const characteristic = await connection.getCharacteristic(FTMS_SERVICE, '2ad6')
            resistanceRange = parseFtmsTreadmillRange(await characteristic.read?.(), 'resistance')
          } catch { /* 部分器械只上报当前阻力 */ }
        }

        if (type === 'treadmill' && controlPoint && connection.hasService(FTMS_SERVICE)) {
          for (const [field, uuid] of [['speed', '2ad4'], ['incline', '2ad5']] as const) {
            try {
              const characteristic = await connection.getCharacteristic(FTMS_SERVICE, uuid)
              const range = parseFtmsTreadmillRange(await characteristic.read?.(), field)
              if (range) treadmillLimits[field] = range
            } catch {
              // 缺少范围时不发送该项调节指令。
            }
          }
        }
        if (connectionLost || (readsPrivateTelemetry ? privateNotificationsFailed : ftmsNotificationsFailed)) {
          throw new Error('BLE connection ended during setup')
        }
        gattRefs.current[String(type)] = {
          connection, controlPoint, console: consoleClient,
          unsubscribeData: () => {
            connectionLost = true
            expiry.stop()
            unsubscribeData?.()
          },
          privateTreadmill: readsPrivateTelemetry && type === 'treadmill' ? consoleClient : undefined,
          privateCardio: readsPrivateTelemetry && type !== 'treadmill' ? consoleClient : undefined,
          resistanceRange,
          treadmillLimits: type === 'treadmill' ? treadmillLimits : undefined,
        }
        setDevices((prev) => ({
          ...prev,
          [type]: { ...prev[type], deviceId: device.id, status: 'connected', connected: true, name: device.name || prev[type].name,
            bluetoothName: recordBluetoothName(device.name, device.id) ?? recordBluetoothName(device.localName, device.id),
            treadmillLimits: type === 'treadmill' ? { ...treadmillLimits } : undefined, resistanceRange,
            privateCardio: readsPrivateTelemetry && type !== 'treadmill',
            statusSample: undefined, counterSample: undefined,
            treadmillProtocol: type === 'treadmill' ? (readsPrivateTelemetry ? 'private' : 'ftms') : undefined },
        }))

        if (consoleClient && supportsConsoleConfiguration) {
          setConsoles((prev) => ({ ...prev, [type]: { ready: true, busy: true, info: null, bleName: null, cache: null, error: null } }))
          void refreshConsoleInfo(type)
        }
      } catch (err) {
        cancelSetup()
        console.warn('设备连接失败：', err)
        setStatus(type, 'failed')
        throw err
      } finally {
        pendingConnections.current.delete(cancelSetup)
        connectingIds.current.delete(device.id)
      }
    },
    [updateMetrics, setStatus, disconnectDevice, refreshConsoleInfo, refreshNavigation, isInUse],
  )

  // 连接设备：弹出系统选择器 → 绑定所选设备
  const connectDevice = useCallback(
    async (type: DeviceType, deviceId?: string, namePrefix?: string, exactName: boolean | 'case-sensitive' = false) => {
      try {
        // A native heart picker can complete setup before dismissing its results.
        let attached = false
        const connectHeart = type === 'heartRate' && !deviceId && !namePrefix && !exactName
          ? async (selected: BleDeviceRef) => {
            await attachDevice(type, selected)
            attached = true
          } : undefined
        const device = await pickDevice(type, { namePrefix, exactName, connectHeart })
        if (attached) return true
        if (!device) return false
        if (deviceId && device.id !== deviceId) {
          setStatus(type, 'failed')
          return false
        }
        const matchesName = exactName === 'case-sensitive'
          ? device.name === namePrefix || device.localName === namePrefix
          : device.name?.trim().toLowerCase() === namePrefix?.toLowerCase()
        if (exactName && namePrefix && !matchesName) {
          throw new Error('Selected device does not match the equipment label')
        }
        await attachDevice(type, device)
        return true
      } catch (error) {
        if (!(error instanceof Error && error.name === 'NotFoundError')) {
          setStatus(type, 'failed')
          if (exactName) throw error
        }
        return false
      }
    },
    [pickDevice, attachDevice, setStatus],
  )

  const connectForQuickStart = useCallback(async (type: DeviceType) => {
    if (!supported) return { error: i18n.t('当前浏览器不支持蓝牙') }
    try {
      const device = await pickDevice(type, { quickStart: true })
      if (!device) return 'cancelled'
      await attachDevice(type, device)
      return 'connected'
    } catch (error) {
      setStatus(type, 'failed')
      return { error: connectionHint(error) ?? i18n.t('连接失败，请重试') }
    }
  }, [supported, pickDevice, attachDevice, setStatus])

  // 搜索即连接：系统设备选择器本身就是搜索结果
  const scanDevices = useCallback(
    (type: DeviceType) => {
      void connectDevice(type)
    },
    [connectDevice],
  )

  // 全局搜索：不预选类型，按广播名自动识别器械类型
  const scanAllDevices = useCallback(async (acceptAll = false, allowed?: readonly DeviceType[]): Promise<DeviceType | null> => {
    setAllScanning(true)
    setAllError(null)
    setAllFound([])
    let device: BleDeviceRef | null = null
    try {
      device = await pickDevice('all', { acceptAll, quickStart: true, allowed })
    } catch (e) {
      setAllScanning(false)
      if (e instanceof Error && e.name === 'NotFoundError') {
        setAllError(i18n.t('未选择设备或已取消'))
      } else {
        const msg = e instanceof Error ? `${e.name} ${e.message}` : String(e)
        setAllError(i18n.t('搜索失败：{{msg}}', { msg }))
        console.warn('BLE 搜索失败：', e)
      }
      return null
    }
    if (!device) {
      setAllScanning(false)
      if (!supported) setAllError(i18n.t('当前浏览器不支持蓝牙'))
      return null
    }
    const name = device.name || ''
    const config = navigationRef.current ?? await refreshNavigation()
    const kind = matchBleRule(config, name)?.machineType ?? identifyDevice(name)
    if (!kind || kind === 'pin' || (allowed && !allowed.includes(kind))) {
      setAllError(i18n.t('无法识别的设备，请到智能器械页选择类型后连接'))
      setAllScanning(false)
      return null
    }
    try {
      await attachDevice(kind, device)
      setAllFound([{ id: device.id, name }])
      return kind
    } catch (e) {
      const msg = e instanceof Error ? `${e.name} ${e.message}` : String(e)
      setAllError(connectionHint(e) ?? i18n.t('连接失败：{{msg}}', { msg }))
      console.warn('器械连接失败：', e)
      return null
    } finally {
      setAllScanning(false)
    }
  }, [pickDevice, attachDevice, supported, refreshNavigation])

  // 启动器械（reset=true 归零后启动；reset=false 暂停恢复）。心率带无需启停，连接后持续推送
  const startDevice = useCallback(
    async (type: DeviceType, reset = false, onCountdown?: (seconds: number) => void, signal?: AbortSignal) => {
      if (type === 'heartRate') return
      const gatt = gattRefs.current[String(type)]
      if (!gatt?.connection || signal?.aborted) throw new Error('Device disconnected')
      if (type === 'treadmill') {
        const treadmill = gatt.privateTreadmill
        if (treadmill) {
          await confirmTreadmillStart(gatt, () => treadmill.send(privateTreadmillControl(reset ? 'start' : 'resume')), onCountdown, signal)
        } else if (gatt?.controlPoint) {
          await sendFtmsControl(gatt.controlPoint, [[CP_REQUEST_CONTROL], [CP_START]])
        } else {
          throw new Error('Treadmill control unavailable')
        }
      } else if (gatt?.privateCardio) {
        await gatt.privateCardio.send(privateCardioControl(reset ? 'start' : 'resume'))
      } else if (gatt?.controlPoint) {
        await sendFtmsControl(gatt.controlPoint, [[CP_REQUEST_CONTROL], [CP_START]])
      }
      if (gattRefs.current[type] !== gatt) throw new Error('Device disconnected')
      setDevices((prev) => ({
        ...prev,
        [type]: {
          ...prev[type],
          running: true,
          metrics: reset && !gatt.privateTreadmill ? {} : prev[type].metrics,
          resistanceSample: reset ? undefined : prev[type].resistanceSample,
        },
      }))
    },
    [],
  )

  // 停止器械
  const setTreadmillTargets = useCallback(async (speed: number, incline: number, canSend?: () => boolean) => {
    const gatt = gattRefs.current.treadmill
    const speedRange = gatt?.treadmillLimits?.speed
    const inclineRange = gatt?.treadmillLimits?.incline
    if (!gatt?.privateTreadmill || !speedRange || !inclineRange || !Number.isFinite(speed) ||
      !Number.isInteger(incline) || speed < speedRange.min || speed > speedRange.max ||
      incline < inclineRange.min || incline > inclineRange.max) {
      throw new Error('Treadmill targets unavailable or outside device limits')
    }
    await gatt.privateTreadmill.send(privateTreadmillSetTargets(speed, incline),
      () => !closed.current && gattRefs.current.treadmill === gatt && canSend?.() !== false)
  }, [])

  const setFtmsTreadmillTarget = useCallback(async (field: 'speed' | 'incline', value: number, canSend?: () => boolean) => {
    const gatt = gattRefs.current.treadmill
    const range = gatt?.treadmillLimits?.[field]
    if (!gatt?.controlPoint || !range || !Number.isFinite(value) || value < range.min - 1e-6 || value > range.max + 1e-6) {
      throw new Error('FTMS target unavailable or outside device limits')
    }
    const target = Math.round(value * (field === 'speed' ? 100 : 10))
    await sendFtmsControl(gatt.controlPoint, [[field === 'speed' ? 0x02 : 0x03, target & 0xff, (target >> 8) & 0xff]],
      () => !closed.current && gattRefs.current.treadmill === gatt && canSend?.() !== false)
  }, [])

  const setResistanceTarget = useCallback(async (type: DeviceType, value: number, canSend?: () => boolean) => {
    const gatt = gattRefs.current[type]
    if (!gatt?.connection) throw new Error('Device disconnected')
    const allowed = () => {
      const range = gatt.resistanceRange
      return !closed.current && gattRefs.current[type] === gatt && !!range && Number.isFinite(value) &&
        value >= range.min - 1e-6 && value <= range.max + 1e-6 &&
        !isResistanceDisabled(navigationRef.current, gatt.connection?.device.name ?? '') && canSend?.() !== false
    }
    if (!allowed()) throw new Error('Resistance control unavailable or outside device limits')
    if (gatt.privateCardio) await gatt.privateCardio.send(privateCardioResistance(Math.round(value)), allowed)
    else if (gatt.controlPoint) {
      const target = Math.round(value * 10)
      await sendFtmsControl(gatt.controlPoint, [[0x04, target & 0xff, (target >> 8) & 0xff]], allowed)
    } else throw new Error('Resistance control unavailable')
    if (gattRefs.current[type] !== gatt) throw new Error('Device disconnected')
  }, [])

  const stopDevice = useCallback(
    async (type: DeviceType, pause = false, expectedDeviceId?: string) => {
      if (type === 'heartRate') return
      const gatt = gattRefs.current[String(type)]
      if (expectedDeviceId && gatt?.connection?.device.id !== expectedDeviceId) throw new Error('Device disconnected')
      gatt?.starting?.cancel()
      if (type === 'treadmill') {
        if (gatt?.privateTreadmill) {
          await gatt.privateTreadmill.send(privateTreadmillControl(pause ? 'pause' : 'stop'))
        } else if (gatt?.controlPoint) {
          await sendFtmsControl(gatt.controlPoint, [[CP_STOP, pause ? 0x02 : 0x01]])
        } else {
          throw new Error('Treadmill control unavailable')
        }
      } else if (gatt?.privateCardio) {
        await gatt.privateCardio.send(privateCardioControl(pause ? 'pause' : 'stop'))
      } else if (gatt?.controlPoint) {
        await sendFtmsControl(gatt.controlPoint, [[CP_STOP, pause ? 0x02 : 0x01]])
      }
      if (gattRefs.current[type] === gatt) setDevices((prev) => ({ ...prev, [type]: { ...prev[type], running: false } }))
    },
    [],
  )

  // 重置所有器械：停止运行 + 清空累计数据（保留连接状态，不影响心率带）
  const resetAllDevices = useCallback(() => {
    const allTypes = (Object.keys(DEFAULT_NAMES) as DeviceType[]).filter((t) => t !== 'heartRate')
    allTypes.forEach((type) => {
      const id = String(type)
      // 向真实器械发送 STOP
      const gatt = gattRefs.current[id]
      if (gatt) void stopDevice(type).catch(() => undefined)
    })
    // 清空所有器械的 metrics 与 running 状态（心率带数据保留）
    setDevices((prev) => {
      const next = { ...prev }
      allTypes.forEach((type) => {
        next[type] = { ...next[type], metrics: {}, resistanceSample: undefined, running: false,
          statusSample: undefined, counterSample: undefined }
      })
      return next
    })
  }, [stopDevice])

  return (
    <DeviceContext.Provider
      value={{
        devices,
        machineNavigation,
        supported,
        scanDevices,
        allFound,
        allScanning,
        allError,
        scanAllDevices,
        connectDevice,
        connectForQuickStart,
        disconnectDevice,
        startDevice,
        stopDevice,
        setTreadmillTargets,
        setFtmsTreadmillTarget,
        setResistanceTarget,
        resetAllDevices,
        consoles,
        consoleRead,
        consoleRename,
        consoleSetConfig,
        consoleSetProgram,
        consoleLcdTest,
        consoleDisableSleep,
        consoleNudgeMotor,
        consoleReadCache,
      }}
    >
      {children}
      {searchRequest && <BluetoothSearchDialog request={searchRequest} />}
    </DeviceContext.Provider>
  )
}

export function useDevices() {
  const ctx = useContext(DeviceContext)
  if (!ctx) throw new Error('useDevices must be used within DeviceProvider')
  return ctx
}
