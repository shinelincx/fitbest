import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { bleAdapter, nativeBleTransport } from '../src/platform/ble/index.native'
import { NativeBleAdapter } from '../src/platform/ble/native'

const { platform, manager, capacitor } = vi.hoisted(() => ({
  platform: { OS: 'android', Version: 29 },
  manager: {
    state: async () => 'PoweredOn', startDeviceScan: vi.fn(), connectToDevice: vi.fn(), destroy: vi.fn(),
  },
  capacitor: {
    initialize: async () => {}, isEnabled: async () => true, connect: vi.fn(), getServices: async () => [],
  },
}))
vi.mock('react-native', () => ({
  Platform: platform,
  PermissionsAndroid: {
    PERMISSIONS: { ACCESS_FINE_LOCATION: 'location' }, RESULTS: { GRANTED: 'granted' },
    requestMultiple: async () => ({ location: 'granted' }),
  },
}))
vi.mock('react-native-ble-plx', () => ({
  BleManager: class { constructor() { return manager } },
  State: { PoweredOn: 'PoweredOn' }, ScanMode: { Balanced: 1 },
  BleErrorCode: { DeviceConnectionFailed: 200, DeviceDisconnected: 201 }, BleAndroidErrorCode: { Error: 0x85 },
}))
vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => platform.OS } }))
vi.mock('@capacitor-community/bluetooth-le', () => ({ BleClient: capacitor }))

const ref = { id: 'rower' }
const gatt133 = Object.assign(new Error('Device rower was disconnected'), { errorCode: 201, androidErrorCode: 133 })
const device = {
  monitorCharacteristicForService: vi.fn(),
  discoverAllServicesAndCharacteristics: vi.fn(), services: async () => [{ uuid: '1826' }],
  cancelConnection: vi.fn(async () => {}), onDisconnected: vi.fn(), isConnected: async () => true,
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.resetAllMocks()
  platform.OS = 'android'
  manager.connectToDevice.mockResolvedValue(device)
})
afterEach(async () => {
  await nativeBleTransport.dispose()
  vi.useRealTimers()
})

it('uses balanced Android scans and falls back to the advertised name for an empty system name', async () => {
  const report = vi.fn()
  await nativeBleTransport.startScan([], report, vi.fn(), true)
  const [filter, options, receive] = manager.startDeviceScan.mock.calls[0]
  expect(filter).toBeNull()
  expect(options).toEqual({ allowDuplicates: true, scanMode: 1 })
  receive(null, { ...ref, name: '', localName: 'FB-RW-1', serviceUUIDs: ['1826'] })
  expect(report).toHaveBeenCalledWith(expect.objectContaining({ name: 'FB-RW-1', localName: 'FB-RW-1' }), ['1826'])
})

it('retries a ble-plx 133 once after 750 ms, then only reports a subsequent disconnect', async () => {
  manager.connectToDevice.mockRejectedValueOnce(gatt133)
  const lost = vi.fn()
  const pending = bleAdapter.connect(ref, lost)
  await vi.advanceTimersByTimeAsync(749)
  expect(manager.connectToDevice).toHaveBeenCalledTimes(1)
  expect(device.discoverAllServicesAndCharacteristics).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect((await pending).hasService('1826')).toBe(true)
  expect(manager.connectToDevice).toHaveBeenLastCalledWith(ref.id, { timeout: 15_000 })
  expect(device.discoverAllServicesAndCharacteristics).toHaveBeenCalledOnce()
  device.onDisconnected.mock.calls[0][0](gatt133)
  await vi.advanceTimersByTimeAsync(1000)
  expect(lost).toHaveBeenCalledOnce()
  expect(manager.connectToDevice).toHaveBeenCalledTimes(2)
})

it('propagates the second connection failure without another attempt', async () => {
  const final = { errorCode: 200, androidErrorCode: 133 }
  manager.connectToDevice.mockRejectedValueOnce(gatt133).mockRejectedValueOnce(final)
  const failed = expect(bleAdapter.connect(ref, vi.fn())).rejects.toBe(final)
  await vi.advanceTimersByTimeAsync(2000)
  await failed
  expect(manager.connectToDevice).toHaveBeenCalledTimes(2)
})

it.each([
  ['ios', gatt133],
  ['android', { errorCode: 201, androidErrorCode: null, reason: 'status 133' }],
  ['android', { errorCode: 201, androidErrorCode: 137 }],
  ['android', { errorCode: 2, androidErrorCode: 133 }],
  ['android', new Error('Device rower was disconnected')],
] as const)('does not retry unrelated failures on %s (%o)', async (platformName, error) => {
  platform.OS = platformName
  manager.connectToDevice.mockRejectedValueOnce(error)
  await expect(bleAdapter.connect(ref, vi.fn())).rejects.toBe(error)
  expect(manager.connectToDevice).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
})

it('does not restart an attempt cancelled during the delay', async () => {
  let cancelled = false
  manager.connectToDevice.mockRejectedValueOnce(gatt133)
  const failed = expect(bleAdapter.connect(ref, vi.fn(), () => cancelled)).rejects.toBe(gatt133)
  await vi.advanceTimersByTimeAsync(400)
  cancelled = true
  await vi.advanceTimersByTimeAsync(350)
  await failed
  expect(manager.connectToDevice).toHaveBeenCalledOnce()
})

it('cleans up discovery failures without retrying the established link', async () => {
  device.discoverAllServicesAndCharacteristics.mockRejectedValueOnce(gatt133)
  await expect(bleAdapter.connect(ref, vi.fn())).rejects.toBe(gatt133)
  expect(manager.connectToDevice).toHaveBeenCalledOnce()
  expect(device.cancelConnection).toHaveBeenCalledOnce()
})

it('reports a monitor failure once without allowing late cancellation to stop a new subscription', async () => {
  const connection = await bleAdapter.connect(ref, vi.fn())
  const data = await connection.getCharacteristic('1826', '2acd')
  const publish = vi.fn()
  const failed = vi.fn()
  const remove = vi.fn()
  device.monitorCharacteristicForService.mockReturnValue({ remove })
  const first = await data.startNotifications(publish, failed)
  const second = await data.startNotifications(publish, failed)
  const [old, active] = device.monitorCharacteristicForService.mock.calls.map(call => call[2])
  first()
  old(new Error('cancelled'))
  old(null, { value: 'AQI=' })
  expect(failed).not.toHaveBeenCalled()
  expect(publish).not.toHaveBeenCalled()
  active(null, { value: 'AQI=' })
  expect(publish).toHaveBeenCalledWith(Uint8Array.of(1, 2))
  active(new Error('subscription failed'))
  active(new Error('late event'))
  second()
  expect(failed).toHaveBeenCalledOnce()
  expect(remove).toHaveBeenCalledTimes(2)
  expect(manager.connectToDevice).toHaveBeenCalledOnce()
})

it('keeps the Capacitor status 133 retry and ignores the first failed connection callback', async () => {
  const lost = vi.fn()
  capacitor.connect.mockRejectedValueOnce(new Error('Connection failed with status 133 (GATT_ERROR).'))
  const pending = new NativeBleAdapter().connect(ref, lost)
  await vi.advanceTimersByTimeAsync(749)
  expect(capacitor.connect).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(1)
  await pending
  expect(capacitor.connect).toHaveBeenCalledTimes(2)
  capacitor.connect.mock.calls[0][1]()
  expect(lost).not.toHaveBeenCalled()
  capacitor.connect.mock.calls[1][1]()
  expect(lost).toHaveBeenCalledOnce()
})
