import { fromByteArray, toByteArray } from 'base64-js'
import { PermissionsAndroid, Platform } from 'react-native'
import { BleManager, State, type Device, type Subscription } from 'react-native-ble-plx'
import type { BleCharacteristic, BleConnection, BleDeviceRef } from './types'
import { normalizeUuid } from './uuid'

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
    await manager.startDeviceScan(services.length ? services.map(normalizeUuid) : null, { allowDuplicates }, (error, device) => {
      if (error) onError(error)
      if (device?.isConnectable !== false && device) {
        onDevice({
          id: device.id,
          name: device.name ?? device.localName ?? undefined,
          localName: device.localName ?? undefined,
          rssi: device.rssi ?? undefined,
        }, device.serviceUUIDs ?? [])
      }
    })
  }

  async stopScan() {
    await this.manager?.stopDeviceScan()
  }

  async connect(ref: BleDeviceRef, onDisconnect: () => void): Promise<BleConnection> {
    const manager = await this.ready()
    const device = await manager.connectToDevice(ref.id, { timeout: 15_000 })
    try {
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
  let subscription: Subscription | undefined
  function unsubscribe() {
    subscription?.remove()
    subscription = undefined
  }
  return {
    async read() {
      const { value } = await device.readCharacteristicForService(service, uuid)
      if (value === null) throw new Error('蓝牙特征值为空。')
      return toByteArray(value)
    },
    async startNotifications(callback) {
      unsubscribe()
      const current = device.monitorCharacteristicForService(service, uuid, (error, characteristic) => {
        if (error) {
          unsubscribe()
          return
        }
        if (characteristic?.value) callback(toByteArray(characteristic.value))
      })
      subscription = current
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
