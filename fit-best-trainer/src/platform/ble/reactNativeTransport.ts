import { fromByteArray, toByteArray } from 'base64-js'
import { PermissionsAndroid, Platform } from 'react-native'
import { BleAndroidErrorCode, BleErrorCode, BleManager, ScanMode, State, type Device, type Subscription } from 'react-native-ble-plx'
import { connectWithGattRetry } from './connectWithGattRetry'
import type { BleCharacteristic, BleConnection, BleDeviceRef } from './types'
import { normalizeUuid } from './uuid'

// ble-plx reports Android GATT status 133 (0x85) separately from its display message.
function isGatt133(error: unknown) {
  return typeof error === 'object' && error !== null &&
    'androidErrorCode' in error && error.androidErrorCode === BleAndroidErrorCode.Error &&
    'errorCode' in error && (error.errorCode === BleErrorCode.DeviceDisconnected || error.errorCode === BleErrorCode.DeviceConnectionFailed)
}

export class ReactNativeBleTransport {
  private manager?: BleManager

  private async ready() {
    if (Platform.OS === 'android') {
      const permissions = Platform.Version >= 31
        ? [PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN, PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT]
        : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION]
      const result = await PermissionsAndroid.requestMultiple(permissions)
      if (permissions.some(permission => result[permission] !== PermissionsAndroid.RESULTS.GRANTED)) {
        throw new Error('请允许蓝牙扫描和连接所需权限。')
      }
    }
    const manager = this.manager ??= new BleManager()
    if (await manager.state() !== State.PoweredOn) throw new Error('请开启手机蓝牙后重试。')
    return manager
  }

  async startScan(services: string[], onDevice: (device: BleDeviceRef, services: string[]) => void, onError: (error: Error) => void, allowDuplicates = false) {
    const manager = await this.ready()
    // Before API 26, ble-plx maps RxAndroidBle's LEGACY_UNKNOWN to false.
    const legacyScan = Platform.OS === 'android' && Platform.Version < 26
    const options = Platform.OS === 'android' ? { allowDuplicates, scanMode: ScanMode.Balanced } : { allowDuplicates }
    await manager.startDeviceScan(services.length ? services.map(normalizeUuid) : null, options, (error, device) => {
      if (error) onError(error)
      if (device && (legacyScan || device.isConnectable !== false)) {
        onDevice({
          id: device.id,
          name: device.name || device.localName || undefined,
          localName: device.localName ?? undefined,
          rssi: device.rssi ?? undefined,
        }, device.serviceUUIDs ?? [])
      }
    })
  }

  async stopScan() {
    await this.manager?.stopDeviceScan()
  }

  async connect(ref: BleDeviceRef, onDisconnect: () => void, isCancelled?: () => boolean): Promise<BleConnection> {
    const manager = await this.ready()
    const cancelled = () => this.manager !== manager || !!isCancelled?.()
    const device = await connectWithGattRetry(
      Platform.OS, () => manager.connectToDevice(ref.id, { timeout: 15_000 }), isGatt133, cancelled,
    )
    try {
      if (cancelled()) throw new Error('BLE connection cancelled')
      await device.discoverAllServicesAndCharacteristics()
      const services = new Set((await device.services()).map(service => normalizeUuid(service.uuid)))
      const listener = device.onDisconnected(() => onDisconnect())
      return {
        device: ref,
        hasService: uuid => services.has(normalizeUuid(uuid)),
        isConnected: () => device.isConnected(),
        getCharacteristic: async (service, uuid) => createCharacteristic(device, normalizeUuid(service), normalizeUuid(uuid)),
        listCharacteristics: async service => (await device.characteristicsForService(normalizeUuid(service))).map(characteristic => ({
          uuid: characteristic.uuid,
          properties: {
            notify: characteristic.isNotifiable,
            indicate: characteristic.isIndicatable,
            write: characteristic.isWritableWithResponse,
            writeWithoutResponse: characteristic.isWritableWithoutResponse,
          },
        })),
        disconnect: async () => {
          listener.remove()
          if (await device.isConnected()) await device.cancelConnection()
        },
      }
    } catch (error) {
      await device.cancelConnection().catch(() => undefined)
      throw error
    }
  }

  async dispose() {
    const manager = this.manager
    this.manager = undefined
    await manager?.destroy()
  }
}

function createCharacteristic(device: Device, service: string, uuid: string): BleCharacteristic {
  let subscription: { listener?: Subscription } | undefined
  function unsubscribe() {
    const old = subscription
    subscription = undefined
    old?.listener?.remove()
  }
  return {
    async read() {
      const { value } = await device.readCharacteristicForService(service, uuid)
      if (value === null) throw new Error('蓝牙特征值为空。')
      return toByteArray(value)
    },
    async startNotifications(callback, onError) {
      unsubscribe()
      const current: { listener?: Subscription } = {}
      subscription = current
      current.listener = device.monitorCharacteristicForService(service, uuid, (error, characteristic) => {
        // Cancelling a previous monitor can deliver a late error to its listener.
        if (subscription !== current) return
        if (error) {
          unsubscribe()
          onError?.(error)
          return
        }
        if (characteristic?.value) callback(toByteArray(characteristic.value))
      })
      if (subscription !== current) current.listener.remove()
      return () => {
        if (subscription === current) unsubscribe()
      }
    },
    async stopNotifications() {
      unsubscribe()
    },
    async writeWithResponse(bytes) {
      await device.writeCharacteristicWithResponseForService(service, uuid, fromByteArray(bytes))
    },
    async writeWithoutResponse(bytes) {
      await device.writeCharacteristicWithoutResponseForService(service, uuid, fromByteArray(bytes))
    },
  }
}
